import "server-only";
import PostalMime from "postal-mime";
import { Prisma } from "@prisma/client";
import { gmailSenderQuery } from "@/config/bank-emails";
import { gmailConfigured } from "@/config/env";
import { db } from "@/lib/db";
import { parseISODate, toISODate } from "@/lib/dates";
import { merchantKey } from "@/lib/finance/analytics";
import { accessTokenFromRefresh, exchangeCode, GmailError, listMessageIds, profile, rawMessage, revoke } from "@/lib/email/gmail";
import { detectBank, htmlToText, parseNotification } from "@/lib/email/parse-notification";
import { suggestCategory } from "@/lib/import";
import { logger } from "@/lib/logger";
import { open, seal } from "@/lib/secret-box";
import { audit } from "@/services/audit-service";
import { createTransaction, findPossibleDuplicates } from "@/services/transaction-service";
import { DomainError } from "@/types/action";

const FIRST_SYNC_DAYS = 30;

export interface IngestResult {
  status: "created" | "ignored" | "duplicate" | "not_bank";
  reason?: string;
}

type AccountKind = "card" | "cash";

/**
 * Busca la cuenta del banco que notifica: primero por terminación de tarjeta (crédito o débito) y,
 * si no, por institución, prefiriendo tarjetas para pagos de tarjeta y cuentas de débito para el resto.
 */
async function suggestAccount(userId: string, lastFour: string | null, bank: string | null, kind: AccountKind | null): Promise<string | null> {
  if (lastFour) {
    const byCard = await db.account.findFirst({ where: { userId, status: "ACTIVE", OR: [{ debitLastFour: lastFour }, { creditCard: { lastFour } }] }, select: { id: true } });
    if (byCard) return byCard.id;
  }
  return accountByInstitution(userId, bank, kind);
}

async function accountByInstitution(userId: string, institution: string | null, kind: AccountKind | null): Promise<string | null> {
  if (!institution) return null;
  const word = institution.split(/\s+/)[0];
  const candidates = await db.account.findMany({
    where: { userId, status: "ACTIVE", OR: [{ institution: { contains: word, mode: "insensitive" } }, { name: { contains: word, mode: "insensitive" } }] },
    select: { id: true, type: true },
  });
  const typed = kind ? candidates.filter((c) => (kind === "card" ? c.type === "CREDIT_CARD" : c.type !== "CREDIT_CARD")) : candidates;
  return typed.length === 1 ? typed[0].id : null;
}

/**
 * Procesa un correo en formato RFC 822. Sólo guarda notificaciones de remitentes bancarios
 * conocidos que describan un movimiento; el resto se descarta sin almacenarse.
 */
export async function ingestRawEmail(
  userId: string,
  raw: ArrayBuffer | Buffer | string,
  source: "GMAIL" | "UPLOAD",
  options: { connectionId?: string; externalId?: string; timeZone: string },
): Promise<IngestResult> {
  const email = await PostalMime.parse(raw as ArrayBuffer);
  const from = email.from?.address ?? "";
  if (!detectBank(from)) return { status: "not_bank", reason: "El remitente no es un banco reconocido" };
  const receivedAt = email.date ? new Date(email.date) : new Date();
  const text = email.text?.trim() ? email.text : htmlToText(email.html ?? "");
  const owner = await db.user.findUnique({ where: { id: userId }, select: { name: true } });
  const parsed = parseNotification({ from, subject: email.subject ?? "", text, receivedAt: Number.isNaN(receivedAt.getTime()) ? new Date() : receivedAt, ownerName: owner?.name }, options.timeZone);
  if (parsed.kind === "ignore") return { status: "ignored", reason: parsed.ignoreReason };

  const externalId = (options.externalId ?? email.messageId ?? `${from}|${email.date}|${email.subject}`).slice(0, 300);
  const exists = await db.emailMessage.findUnique({ where: { userId_externalId: { userId, externalId } }, select: { id: true } });
  if (exists) return { status: "duplicate", reason: "Este correo ya se había procesado" };

  await db.emailMessage.create({
    data: {
      userId,
      connectionId: options.connectionId ?? null,
      source,
      externalId,
      receivedAt: Number.isNaN(receivedAt.getTime()) ? new Date() : receivedAt,
      fromAddress: from.slice(0, 254),
      subject: (email.subject ?? "(sin asunto)").slice(0, 300),
      bank: parsed.bank,
      direction: parsed.direction,
      amount: parsed.amount ? new Prisma.Decimal(parsed.amount) : null,
      date: parsed.date ? parseISODate(parsed.date) : null,
      merchant: parsed.merchant,
      flow: parsed.flow,
      counterpartyBank: parsed.counterpartyBank,
      lastFour: parsed.lastFour,
      snippet: parsed.snippet,
      confidence: parsed.confidence,
      // La cuenta sugerida es la del banco que notifica (origen si sale dinero, destino si entra).
      suggestedAccountId: await suggestAccount(userId, parsed.lastFour, parsed.bank, parsed.direction === "CARD_PAYMENT" ? "card" : parsed.direction === "TRANSFER" || parsed.flow === "in" ? "cash" : null),
      status: parsed.amount && parsed.direction ? "PENDING_REVIEW" : "UNPARSED",
    },
  });
  return { status: "created" };
}

// ───────────── Gmail ─────────────

export async function connectGmail(userId: string, code: string, verifier: string) {
  if (!gmailConfigured) throw new DomainError("La integración con Gmail no está configurada en el servidor");
  const tokens = await exchangeCode(code, verifier);
  if (!tokens.refresh_token) throw new DomainError("Google no entregó acceso permanente; vuelve a intentarlo.");
  const { emailAddress } = await profile(tokens.access_token!);
  const connection = await db.emailConnection.upsert({
    where: { userId_provider_emailAddress: { userId, provider: "GMAIL", emailAddress } },
    create: { userId, provider: "GMAIL", emailAddress, encryptedRefreshToken: seal(tokens.refresh_token) },
    update: { encryptedRefreshToken: seal(tokens.refresh_token), status: "ACTIVE", lastError: null },
  });
  await audit({ userId, action: "create", entity: "EmailConnection", entityId: connection.id, metadata: { provider: "GMAIL" } });
  return connection;
}

/** Descarga notificaciones bancarias nuevas desde la última sincronización. */
export async function syncGmail(userId: string, connectionId: string, timeZone: string) {
  const conn = await db.emailConnection.findFirst({ where: { id: connectionId, userId } });
  if (!conn) throw new DomainError("Conexión no encontrada");
  const since = conn.lastSyncAt ? new Date(conn.lastSyncAt.getTime() - 86_400_000) : new Date(Date.now() - FIRST_SYNC_DAYS * 86_400_000);
  const startedAt = new Date();
  const counts = { created: 0, ignored: 0, duplicate: 0, scanned: 0 };
  try {
    const token = await accessTokenFromRefresh(open(conn.encryptedRefreshToken));
    const ids = await listMessageIds(token, `${gmailSenderQuery()} after:${Math.floor(since.getTime() / 1000)}`);
    const known = new Set((await db.emailMessage.findMany({ where: { userId, externalId: { in: ids.map((id) => `gmail:${id}`) } }, select: { externalId: true } })).map((m) => m.externalId));
    for (const id of ids) {
      counts.scanned++;
      if (known.has(`gmail:${id}`)) { counts.duplicate++; continue; }
      const r = await ingestRawEmail(userId, await rawMessage(token, id), "GMAIL", { connectionId: conn.id, externalId: `gmail:${id}`, timeZone });
      if (r.status === "created") counts.created++;
      else if (r.status === "duplicate") counts.duplicate++;
      else counts.ignored++;
    }
    await db.emailConnection.update({ where: { id: conn.id }, data: { lastSyncAt: startedAt, status: "ACTIVE", lastError: null } });
    return counts;
  } catch (error) {
    const message = error instanceof GmailError || error instanceof DomainError ? error.message : "Error al sincronizar";
    logger.warn("email.sync_failed", { connectionId: conn.id, error });
    await db.emailConnection.update({ where: { id: conn.id }, data: { status: "ERROR", lastError: message.slice(0, 300) } });
    throw new DomainError(message);
  }
}

export async function disconnectEmail(userId: string, connectionId: string) {
  const conn = await db.emailConnection.findFirst({ where: { id: connectionId, userId } });
  if (!conn) throw new DomainError("Conexión no encontrada");
  try {
    await revoke(open(conn.encryptedRefreshToken));
  } catch (error) {
    logger.warn("email.revoke_failed", { error });
  }
  await db.emailConnection.delete({ where: { id: conn.id } });
  await audit({ userId, action: "delete", entity: "EmailConnection", entityId: conn.id });
}

/** Sincronización periódica (desde el mantenimiento), como máximo cada 30 minutos por conexión. */
export async function syncDueConnections(userId: string, timeZone: string) {
  if (!gmailConfigured) return;
  const due = await db.emailConnection.findMany({ where: { userId, status: "ACTIVE", OR: [{ lastSyncAt: null }, { lastSyncAt: { lt: new Date(Date.now() - 30 * 60_000) } }] } });
  for (const c of due) await syncGmail(userId, c.id, timeZone).catch(() => undefined);
}

// ───────────── Bandeja de revisión ─────────────

export async function listInbox(userId: string, status: "PENDING_REVIEW" | "IMPORTED" | "IGNORED" | "UNPARSED" | "ALL" = "PENDING_REVIEW") {
  const messages = await db.emailMessage.findMany({
    where: { userId, ...(status === "ALL" ? {} : { status }) },
    orderBy: { receivedAt: "desc" },
    take: 200,
    include: { transaction: { select: { id: true, status: true } } },
  });
  if (!messages.length) return [];
  const [categories, history] = await Promise.all([
    db.category.findMany({ where: { userId, archived: false }, select: { id: true, name: true, kind: true } }),
    db.transaction.findMany({ where: { userId, categoryId: { not: null }, type: { in: ["INCOME", "EXPENSE"] } }, select: { description: true, categoryId: true, type: true }, orderBy: { date: "desc" }, take: 3000 }),
  ]);
  const historyMap = new Map<string, string>();
  for (const h of history) {
    const k = `${h.type}:${merchantKey(h.description)}`;
    if (!historyMap.has(k)) historyMap.set(k, h.categoryId!);
  }
  return Promise.all(
    messages.map(async (m) => {
      const description = m.merchant ?? m.subject;
      const kind: "EXPENSE" | "INCOME" | "TRANSFER" | "CARD_PAYMENT" =
        m.direction === "TRANSFER" || m.direction === "CARD_PAYMENT" || m.direction === "INCOME" ? m.direction : "EXPENSE";
      const suggestion = m.amount && (kind === "INCOME" || kind === "EXPENSE")
        ? suggestCategory({ description, type: kind, categoryHint: null }, categories, historyMap)
        : { categoryId: null, source: null };
      // Origen y destino: la cuenta del aviso ocupa el lado de su "flow"; la contraparte se intenta por banco.
      const other = kind === "TRANSFER" ? await accountByInstitution(userId, m.counterpartyBank, "cash") : null;
      const isIn = m.flow === "in";
      const originId = kind === "CARD_PAYMENT" ? null : kind === "TRANSFER" ? (isIn ? other : m.suggestedAccountId) : m.suggestedAccountId;
      const destinationId = kind === "CARD_PAYMENT" ? m.suggestedAccountId : kind === "TRANSFER" ? (isIn ? m.suggestedAccountId : other) : null;
      const dupAccount = originId ?? destinationId;
      const duplicates = m.status === "PENDING_REVIEW" && dupAccount && m.amount && m.date
        ? await findPossibleDuplicates(userId, { date: m.date, amount: m.amount, accountId: dupAccount, description })
        : [];
      return { ...m, description, kind, originId, destinationId, suggestedCategoryId: suggestion.categoryId, duplicates };
    }),
  );
}

export interface RegisterInput {
  messageId: string;
  type: "EXPENSE" | "INCOME" | "TRANSFER" | "CARD_PAYMENT";
  /** Cuenta de origen (o la única cuenta, en ingresos y egresos). */
  accountId: string;
  /** Sólo transferencias y pagos de tarjeta. */
  destinationAccountId: string | null;
  /** Sólo ingresos y egresos. */
  categoryId: string | null;
  description: string;
  amount: string;
  date: string;
}

/**
 * Registra la notificación como movimiento PENDIENTE (se confirma al conciliar con el banco).
 * Pasa por el mismo motor de transacciones: un pago de tarjeta o una transferencia entre
 * cuentas propias nunca se cuenta como gasto ni como ingreso.
 */
export async function registerFromEmail(userId: string, input: RegisterInput) {
  const msg = await db.emailMessage.findFirst({ where: { id: input.messageId, userId } });
  if (!msg) throw new DomainError("Notificación no encontrada");
  if (msg.status === "IMPORTED") throw new DomainError("Esta notificación ya se registró");
  const isTransfer = input.type === "TRANSFER" || input.type === "CARD_PAYMENT";
  const result = await createTransaction(userId, {
    date: input.date, description: input.description, amount: input.amount, type: input.type, status: "PENDING", accountId: input.accountId,
    destinationAccountId: isTransfer ? input.destinationAccountId : null, categoryId: isTransfer ? null : input.categoryId, subcategoryId: null,
    paymentMethod: isTransfer ? "TRANSFER" : "OTHER",
    notes: `Desde notificación por correo (${msg.bank ?? msg.fromAddress}, ${toISODate(msg.receivedAt)})`, isExtraordinary: false, goalId: null, installmentMonths: null, force: true,
  });
  if (result.status !== "created") throw new DomainError("No se pudo registrar");
  await db.emailMessage.update({ where: { id: msg.id }, data: { status: "IMPORTED", transactionId: result.id } });
  await audit({ userId, action: "create", entity: "EmailMessage", entityId: msg.id, metadata: { transactionId: result.id, type: input.type } });
  return result.id;
}

export async function setMessagesStatus(userId: string, ids: string[], status: "IGNORED" | "PENDING_REVIEW") {
  const res = await db.emailMessage.updateMany({ where: { userId, id: { in: ids }, status: { not: "IMPORTED" } }, data: { status } });
  return res.count;
}

export async function listConnections(userId: string) {
  return db.emailConnection.findMany({ where: { userId }, select: { id: true, provider: true, emailAddress: true, status: true, lastError: true, lastSyncAt: true, createdAt: true }, orderBy: { createdAt: "asc" } });
}
