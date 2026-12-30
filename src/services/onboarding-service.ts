import "server-only";
import { z } from "zod";
import { type OnboardingStep, stepsFor } from "@/config/onboarding";
import { db } from "@/lib/db";
import { toISODate } from "@/lib/dates";
import { sumBy } from "@/lib/money";
import { audit } from "@/services/audit-service";
import { listConnections } from "@/services/email-service";
import { detectRecurring } from "@/services/recurring-detection-service";
import { monthlyEquivalent } from "@/services/recurring-service";
import { getSpendingPower } from "@/services/spending-service";

export { ONBOARDING_STEPS, type OnboardingStep } from "@/config/onboarding";

export const onboardingDataSchema = z
  .object({
    /** Cómo quiere empezar: importar estados de cuenta o desde hoy. */
    start: z.enum(["import", "scratch"]).optional(),
    /** Consentimiento explícito para procesar estados de cuenta (sólo si eligió importar). */
    statementConsent: z.boolean().optional(),
    noFixedPayments: z.boolean().optional(),
    emailSkipped: z.boolean().optional(),
  })
  .strict();
export type OnboardingData = z.infer<typeof onboardingDataSchema>;

function parseData(raw: unknown): OnboardingData {
  const r = onboardingDataSchema.safeParse(raw ?? {});
  return r.success ? r.data : {};
}

/** Guarda el paso actual y las respuestas (guardado automático al avanzar o retroceder). */
export async function saveOnboardingProgress(userId: string, step: OnboardingStep, patch: OnboardingData = {}) {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { onboardingData: true } });
  const data = { ...parseData(user.onboardingData), ...onboardingDataSchema.parse(patch) };
  await db.user.update({ where: { id: userId }, data: { onboardingStep: step, onboardingData: data } });
  return data;
}

export async function finishOnboarding(userId: string) {
  await db.user.update({ where: { id: userId }, data: { onboardingCompletedAt: new Date(), onboardingStep: "resumen" } });
  await audit({ userId, action: "update", entity: "User", entityId: userId, metadata: { onboarding: "completed" } });
}

/** Vuelve a abrir el asistente (desde Configuración o Ayuda) sin borrar nada de lo ya configurado. */
export async function reopenOnboarding(userId: string) {
  await db.user.update({ where: { id: userId }, data: { onboardingStep: "inicio" } });
}

export async function setTourStatus(userId: string, status: "completed" | "dismissed" | "reset") {
  const now = new Date();
  await db.user.update({
    where: { id: userId },
    data: status === "completed" ? { tourCompletedAt: now } : status === "dismissed" ? { tourDismissedAt: now } : { tourCompletedAt: null, tourDismissedAt: null },
  });
}

/** Todo lo que necesita el asistente, en una sola carga. */
export async function getOnboarding(userId: string, today: Date) {
  const [user, accounts, rules, connections, batches, categories] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: userId }, select: { onboardingStep: true, onboardingData: true, onboardingCompletedAt: true, wantsEmailSync: true, email: true } }),
    db.account.findMany({ where: { userId, status: "ACTIVE" }, select: { id: true, name: true, type: true, institution: true, color: true, status: true }, orderBy: { createdAt: "asc" } }),
    db.recurringTransaction.findMany({ where: { userId, isActive: true }, include: { category: { select: { name: true, color: true } }, account: { select: { name: true } } }, orderBy: { createdAt: "asc" } }),
    listConnections(userId),
    db.importBatch.findMany({ where: { userId, kind: "STATEMENT" }, select: { id: true, bank: true, periodStart: true, periodEnd: true, importedCount: true, account: { select: { name: true } } }, orderBy: { createdAt: "asc" } }),
    db.category.findMany({ where: { userId, archived: false }, select: { id: true, name: true, kind: true, color: true, subcategories: { where: { archived: false }, select: { id: true, name: true } } }, orderBy: { name: "asc" } }),
  ]);
  const data = parseData(user.onboardingData);
  const steps = stepsFor(data);
  const stored = user.onboardingStep as OnboardingStep | null;
  const step: OnboardingStep = stored && steps.includes(stored) ? stored : "inicio";
  const suggestions = batches.length ? await detectRecurring(userId, today) : [];
  return {
    step,
    steps,
    data,
    completed: !!user.onboardingCompletedAt,
    wantsEmailSync: user.wantsEmailSync,
    userEmail: user.email,
    accounts,
    categories,
    incomes: rules.filter((r) => r.type === "INCOME").map(serializeRule),
    payments: rules.filter((r) => r.type === "EXPENSE" || r.type === "CARD_PAYMENT").map(serializeRule),
    connections: connections.map((c) => ({ ...c, lastSyncAt: c.lastSyncAt?.toISOString() ?? null, createdAt: c.createdAt.toISOString() })),
    statements: batches.map((b) => ({ id: b.id, bank: b.bank, account: b.account.name, periodStart: b.periodStart ? toISODate(b.periodStart) : null, periodEnd: b.periodEnd ? toISODate(b.periodEnd) : null, imported: b.importedCount })),
    suggestions,
  };
}

function serializeRule(r: Awaited<ReturnType<typeof db.recurringTransaction.findMany>>[number] & { category: { name: string; color: string } | null; account: { name: string } }) {
  return {
    id: r.id,
    description: r.description,
    notes: r.notes,
    amount: r.amount.toFixed(2),
    type: r.type,
    frequency: r.frequency,
    startDate: toISODate(r.startDate),
    endDate: r.endDate ? toISODate(r.endDate) : null,
    monthDays: r.monthDays,
    accountId: r.accountId,
    destinationAccountId: r.destinationAccountId,
    categoryId: r.categoryId,
    subcategoryId: r.subcategoryId,
    paymentMethod: r.paymentMethod,
    autoCreate: r.autoCreate,
    isVariable: r.isVariable,
    incomeKind: r.incomeKind,
    reminderDaysBefore: r.reminderDaysBefore,
    category: r.category,
    account: r.account.name,
    monthly: monthlyEquivalent(r).toFixed(2),
  };
}

export type OnboardingState = Awaited<ReturnType<typeof getOnboarding>>;
export type OnboardingRule = OnboardingState["incomes"][number];

/**
 * Resumen final. Cada indicador es null cuando no hay datos para calcularlo: la pantalla muestra
 * entonces un estado vacío en lugar de un valor inventado.
 */
export async function onboardingSummary(userId: string, today: Date) {
  const state = await getOnboarding(userId, today);
  const power = state.accounts.length ? await getSpendingPower(userId, today) : null;
  const salary = state.incomes.find((r) => r.incomeKind === "SALARY") ?? state.incomes[0] ?? null;
  const monthlyIncome = state.incomes.length ? sumBy(state.incomes, (r) => r.monthly) : null;
  const fixed = state.payments.length ? sumBy(state.payments, (r) => r.monthly) : state.data.noFixedPayments ? sumBy([], (v) => v) : null;
  return {
    salary: salary ? { description: salary.description, frequency: salary.frequency, monthDays: salary.monthDays } : null,
    nextPayday: power && power.cycle.source !== "month_end" ? power.cycle.nextPayday : null,
    monthlyIncome: monthlyIncome?.toFixed(2) ?? null,
    incomeSources: state.incomes.length,
    fixedMonthly: fixed?.toFixed(2) ?? null,
    fixedCount: state.payments.length,
    committed: power ? power.committed : null,
    free: power ? power.free : null,
    savingsCapacity: monthlyIncome && fixed ? monthlyIncome.minus(fixed).toFixed(2) : null,
    connections: state.connections.map((c) => ({ email: c.emailAddress, provider: c.provider, status: c.status })),
    statements: state.statements.length,
    importedTransactions: state.statements.reduce((a, s) => a + s.imported, 0),
    accounts: state.accounts.length,
  };
}
