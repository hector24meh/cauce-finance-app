import "server-only";
import PostalMime from "postal-mime";
import { Prisma } from "@prisma/client";
import { gmailCandidateQuery } from "@/config/bank-emails";
import { gmailConfigured, outlookConfigured } from "@/config/env";
import { db } from "@/lib/db";
import { parseISODate, toISODate } from "@/lib/dates";
import { merchantKey } from "@/lib/finance/analytics";
import { accessTokenFromRefresh, exchangeCode, GmailError, listMessageIds, profile, rawMessage, revoke } from "@/lib/email/gmail";
import { nominaDescription, nominaSummary, type NominaCfdi, PAYROLL_SUBJECT, parseNominaCfdi } from "@/lib/email/cfdi-nomina";
import { detectBank, htmlToText, isSamePerson, parseNotification } from "@/lib/email/parse-notification";
import { formatMoney } from "@/lib/format";
import { exchangeOutlookCode, listOutlookHeaders, OutlookError, outlookProfile, outlookRawMessage, refreshOutlookToken } from "@/lib/email/outlook";
import { suggestCategory } from "@/lib/import";
import { logger } from "@/lib/logger";
import { open, seal } from "@/lib/secret-box";
import { audit } from "@/services/audit-service";
import { createNotification } from "@/services/notification-service";
import { createTransaction, findPossibleDuplicates } from "@/services/transaction-service";
import { DomainError } from "@/types/action";

const FIRST_SYNC_DAYS = 30;

/** Message-ID sin < > ni espacios, en minúsculas (los clientes de correo lo escriben distinto). */
export function normalizeMessageId(id: string | undefined | null): string | null {
  const v = id?.trim().replace(/^<|>$/g, "").toLowerCase();
  return v ? v.slice(0, 298) : null;
}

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

const STATEMENT_READY = "Estado de cuenta disponible";
const MONTHS_ES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/**
 * Los bancos avisan por correo que el estado de cuenta está listo, pero no lo adjuntan (Nu, BBVA):
 * se deja un recordatorio para subir el PDF, con la fecha límite de pago si el correo la menciona.
 */
async function remindStatementUpload(userId: string, bank: string | null, text: string, receivedAt: Date) {
  if (!bank || Date.now() - receivedAt.getTime() > 20 * 86_400_000) return; // sólo avisos recientes
  const due = /fecha l[ií]mite de pago (?:es )?(?:el )?(\d{1,2}) de ([a-záéíóú]+)/i.exec(text);
  const dueText = due && MONTHS_ES.includes(due[2].toLowerCase()) ? ` Tu fecha límite de pago es el ${due[1]} de ${due[2].toLowerCase()}.` : "";
  await createNotification(userId, {
    type: "CARD_DUE",
    severity: "INFO",
    title: `Tu estado de cuenta de ${bank} ya está disponible`,
    body: `Descárgalo en PDF desde la app de ${bank} y súbelo en Importar: Cauce registrará compras, pagos y meses sin intereses.${dueText}`.slice(0, 500),
    href: "/transacciones/importar",
    dedupeKey: `statement-ready:${bank}:${toISODate(receivedAt).slice(0, 7)}`,
  });
}

/** Origen que se muestra en la bandeja para los recibos de nómina (en lugar del banco). */
export const PAYROLL_SOURCE = "Nómina";

/** CFDI de nómina adjunto al correo (XML timbrado), si lo hay. */
function payrollAttachment(attachments: { filename?: string | null; mimeType?: string; content: ArrayBuffer | Uint8Array | string }[]): NominaCfdi | null {
  for (const a of attachments) {
    const isXml = /\.xml$/i.test(a.filename ?? "") || /xml/i.test(a.mimeType ?? "");
    if (!isXml) continue;
    const content = typeof a.content === "string" ? a.content : new TextDecoder().decode(a.content);
    const parsed = parseNominaCfdi(content);
    if (parsed) return parsed;
  }
  return null;
}

/** Cuenta donde se depositó la nómina: por terminación de la cuenta del recibo o, si no, la cuenta "Nómina". */
async function payrollAccount(userId: string, lastFour: string | null): Promise<string | null> {
  if (lastFour) {
    const byNumber = await db.account.findFirst({ where: { userId, status: "ACTIVE", debitLastFour: lastFour, type: { not: "CREDIT_CARD" } }, select: { id: true } });
    if (byNumber) return byNumber.id;
  }
  const named = await db.account.findMany({ where: { userId, status: "ACTIVE", type: { not: "CREDIT_CARD" }, name: { contains: "mina", mode: "insensitive" } }, select: { id: true, name: true } });
  const nomina = named.filter((a) => /n[oó]mina/i.test(a.name));
  return nomina.length === 1 ? nomina[0].id : null;
}

/**
 * Procesa un correo en formato RFC 822. Guarda notificaciones de remitentes bancarios conocidos que
 * describan un movimiento y recibos de nómina (CFDI) de cualquier remitente; el resto se descarta
 * sin almacenarse.
 */
export async function ingestRawEmail(
  userId: string,
  raw: ArrayBuffer | Buffer | string,
  source: "GMAIL" | "OUTLOOK" | "UPLOAD",
  options: { connectionId?: string; externalId?: string; timeZone: string },
): Promise<IngestResult> {
  const email = await PostalMime.parse(raw as ArrayBuffer);
  const from = email.from?.address ?? "";
  const payroll = payrollAttachment(email.attachments);
  if (!payroll && !detectBank(from)) return { status: "not_bank", reason: "El remitente no es un banco reconocido" };
  const parsedDate = email.date ? new Date(email.date) : new Date();
  const receivedAt = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
  const owner = await db.user.findUnique({ where: { id: userId }, select: { name: true } });

  const externalId = (options.externalId ?? email.messageId ?? `${from}|${email.date}|${email.subject}`).slice(0, 300);
  // El mismo correo puede llegar por Outlook, Gmail o subido a mano: se reconoce por su Message-ID.
  const header = normalizeMessageId(email.messageId);
  const exists = await db.emailMessage.findFirst({
    where: {
      userId,
      OR: [
        { externalId },
        ...(header ? [{ messageIdHeader: { equals: header, mode: "insensitive" as const } }, { messageIdHeader: { equals: `<${header}>`, mode: "insensitive" as const } }] : []),
      ],
    },
    select: { id: true },
  });
  if (exists) return { status: "duplicate", reason: "Este correo ya se había procesado" };

  const common = {
    userId,
    connectionId: options.connectionId ?? null,
    source,
    externalId,
    messageIdHeader: header,
    receivedAt,
    fromAddress: from.slice(0, 254),
    subject: (email.subject ?? "(sin asunto)").slice(0, 300),
  };

  if (payroll) {
    // El mismo recibo (folio fiscal) puede reenviarse o llegar en varios correos.
    if (await db.emailMessage.findFirst({ where: { userId, fiscalUuid: payroll.uuid }, select: { id: true } })) {
      return { status: "duplicate", reason: "Este recibo de nómina ya se había procesado" };
    }
    // Recibo a nombre de otra persona (p. ej. si el usuario administra la nómina): se deja para revisión manual.
    const mine = !payroll.employeeName || !owner?.name || isSamePerson(payroll.employeeName, null, owner.name);
    await db.emailMessage.create({
      data: {
        ...common,
        bank: PAYROLL_SOURCE,
        direction: "INCOME",
        amount: new Prisma.Decimal(payroll.net),
        date: parseISODate(payroll.paymentDate),
        merchant: nominaDescription(payroll).slice(0, 120),
        flow: "in",
        fiscalUuid: payroll.uuid,
        lastFour: payroll.accountLastFour,
        snippet: (mine ? "" : "⚠ El recibo está a nombre de otra persona. ").concat(nominaSummary(payroll, (v) => formatMoney(v))).slice(0, 500),
        confidence: mine ? 99 : 50,
        suggestedAccountId: await payrollAccount(userId, payroll.accountLastFour),
        status: "PENDING_REVIEW",
      },
    });
    return { status: "created" };
  }

  const text = email.text?.trim() ? email.text : htmlToText(email.html ?? "");
  const parsed = parseNotification({ from, subject: email.subject ?? "", text, receivedAt, ownerName: owner?.name }, options.timeZone);
  if (parsed.kind === "ignore") {
    if (parsed.ignoreReason === STATEMENT_READY) await remindStatementUpload(userId, parsed.bank, text, receivedAt);
    return { status: "ignored", reason: parsed.ignoreReason };
  }

  await db.emailMessage.create({
    data: {
      ...common,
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

// ───────────── Proveedores de correo (Gmail y Outlook) ─────────────

export type EmailProviderId = "GMAIL" | "OUTLOOK";

interface ProviderTokens {
  accessToken: string;
  refreshToken?: string;
}

/** Adaptador por proveedor: la sincronización, deduplicación y manejo de errores son comunes. */
interface ProviderClient {
  label: string;
  configured: boolean;
  exchange(code: string, verifier: string): Promise<ProviderTokens>;
  refresh(refreshToken: string): Promise<ProviderTokens>;
  profile(accessToken: string): Promise<{ emailAddress: string }>;
  /** Ids de mensajes recibidos desde `since` que pueden ser avisos bancarios o recibos de nómina. */
  candidateMessageIds(accessToken: string, since: Date, limit: number): Promise<string[]>;
  raw(accessToken: string, id: string): Promise<Buffer>;
  revoke(refreshToken: string): Promise<void>;
}

const PROVIDERS: Record<EmailProviderId, ProviderClient> = {
  GMAIL: {
    label: "Gmail",
    configured: gmailConfigured,
    exchange: async (code, verifier) => {
      const t = await exchangeCode(code, verifier);
      return { accessToken: t.access_token!, refreshToken: t.refresh_token };
    },
    refresh: async (rt) => ({ accessToken: await accessTokenFromRefresh(rt) }),
    profile,
    // Gmail filtra en el servidor: remitentes bancarios o correos con XML adjunto y asunto de nómina/CFDI.
    candidateMessageIds: (at, since, limit) => listMessageIds(at, `${gmailCandidateQuery()} after:${Math.floor(since.getTime() / 1000)}`, limit),
    raw: rawMessage,
    revoke,
  },
  OUTLOOK: {
    label: "Outlook",
    configured: outlookConfigured,
    exchange: exchangeOutlookCode,
    refresh: refreshOutlookToken,
    profile: outlookProfile,
    // Graph no filtra por dominio del remitente: se leen sólo id, remitente, asunto y si trae adjuntos,
    // y se descargan únicamente avisos bancarios y recibos de nómina.
    candidateMessageIds: async (at, since, limit) =>
      (await listOutlookHeaders(at, since, limit)).filter((m) => detectBank(m.from) || (m.hasAttachments && PAYROLL_SUBJECT.test(m.subject))).map((m) => m.id),
    raw: outlookRawMessage,
    // Microsoft no permite revocar por API en cuentas personales; el usuario lo hace en su cuenta.
    revoke: async () => undefined,
  },
};

export const providerConfigured = (p: EmailProviderId) => PROVIDERS[p].configured;

export async function connectEmailProvider(userId: string, provider: EmailProviderId, code: string, verifier: string) {
  const client = PROVIDERS[provider];
  if (!client.configured) throw new DomainError(`La integración con ${client.label} no está configurada en el servidor`);
  const tokens = await client.exchange(code, verifier);
  if (!tokens.refreshToken) throw new DomainError(`${client.label} no entregó acceso permanente; vuelve a intentarlo.`);
  const { emailAddress } = await client.profile(tokens.accessToken);
  const connection = await db.emailConnection.upsert({
    where: { userId_provider_emailAddress: { userId, provider, emailAddress } },
    create: { userId, provider, emailAddress, encryptedRefreshToken: seal(tokens.refreshToken) },
    update: { encryptedRefreshToken: seal(tokens.refreshToken), status: "ACTIVE", lastError: null },
  });
  await audit({ userId, action: "create", entity: "EmailConnection", entityId: connection.id, metadata: { provider } });
  return connection;
}

/** Días hacia atrás que se pueden volver a revisar a petición del usuario. */
export const RESCAN_DAYS = [90, 365] as const;

/**
 * Descarga notificaciones bancarias y recibos de nómina nuevos desde la última sincronización (con un
 * día de traslape). Con `lookbackDays` vuelve a revisar ese periodo completo; lo ya registrado se
 * reconoce y no se duplica.
 */
export async function syncEmailConnection(userId: string, connectionId: string, timeZone: string, options: { lookbackDays?: number } = {}) {
  const conn = await db.emailConnection.findFirst({ where: { id: connectionId, userId } });
  if (!conn) throw new DomainError("Conexión no encontrada");
  const client = PROVIDERS[conn.provider];
  const prefix = conn.provider.toLowerCase();
  const since = options.lookbackDays
    ? new Date(Date.now() - options.lookbackDays * 86_400_000)
    : conn.lastSyncAt ? new Date(conn.lastSyncAt.getTime() - 86_400_000) : new Date(Date.now() - FIRST_SYNC_DAYS * 86_400_000);
  const limit = options.lookbackDays ? 20_000 : 500;
  const startedAt = new Date();
  const counts = { created: 0, ignored: 0, duplicate: 0, scanned: 0 };
  try {
    const tokens = await client.refresh(open(conn.encryptedRefreshToken));
    // Microsoft rota el refresh token: si llega uno nuevo, se guarda (cifrado) de inmediato.
    if (tokens.refreshToken) await db.emailConnection.update({ where: { id: conn.id }, data: { encryptedRefreshToken: seal(tokens.refreshToken) } });
    const ids = await client.candidateMessageIds(tokens.accessToken, since, limit);
    const known = new Set((await db.emailMessage.findMany({ where: { userId, externalId: { in: ids.map((id) => `${prefix}:${id}`) } }, select: { externalId: true } })).map((m) => m.externalId));
    for (const id of ids) {
      counts.scanned++;
      if (known.has(`${prefix}:${id}`)) { counts.duplicate++; continue; }
      const r = await ingestRawEmail(userId, await client.raw(tokens.accessToken, id), conn.provider, { connectionId: conn.id, externalId: `${prefix}:${id}`, timeZone });
      if (r.status === "created") counts.created++;
      else if (r.status === "duplicate") counts.duplicate++;
      else counts.ignored++;
    }
    // Una revisión hacia atrás no adelanta la marca de la sincronización periódica.
    await db.emailConnection.update({ where: { id: conn.id }, data: { ...(options.lookbackDays && conn.lastSyncAt ? {} : { lastSyncAt: startedAt }), status: "ACTIVE", lastError: null } });
    return counts;
  } catch (error) {
    const message = error instanceof GmailError || error instanceof OutlookError || error instanceof DomainError ? error.message : "Error al sincronizar";
    logger.warn("email.sync_failed", { connectionId: conn.id, provider: conn.provider, error });
    await db.emailConnection.update({ where: { id: conn.id }, data: { status: "ERROR", lastError: message.slice(0, 300) } });
    throw new DomainError(message);
  }
}

/** Pausa o reanuda la sincronización automática de una cuenta sin desconectarla. */
export async function setConnectionSyncEnabled(userId: string, connectionId: string, enabled: boolean) {
  const res = await db.emailConnection.updateMany({ where: { id: connectionId, userId }, data: { syncEnabled: enabled } });
  if (!res.count) throw new DomainError("Conexión no encontrada");
}

/**
 * Desconecta la cuenta (revoca el acceso cuando el proveedor lo permite y borra el token). Con
 * `deleteData` también borra los avisos descargados de esa cuenta; los movimientos que ya registraste
 * se conservan porque son parte de tu historial.
 */
export async function disconnectEmail(userId: string, connectionId: string, options: { deleteData?: boolean } = {}) {
  const conn = await db.emailConnection.findFirst({ where: { id: connectionId, userId } });
  if (!conn) throw new DomainError("Conexión no encontrada");
  const deleted = options.deleteData ? (await db.emailMessage.deleteMany({ where: { userId, connectionId: conn.id } })).count : 0;
  try {
    await PROVIDERS[conn.provider].revoke(open(conn.encryptedRefreshToken));
  } catch (error) {
    logger.warn("email.revoke_failed", { error });
  }
  await db.emailConnection.delete({ where: { id: conn.id } });
  await audit({ userId, action: "delete", entity: "EmailConnection", entityId: conn.id, metadata: { provider: conn.provider, deletedMessages: deleted } });
  return { provider: conn.provider, deleted };
}

/** Sincronización periódica (desde el mantenimiento), como máximo cada 30 minutos por conexión. */
export async function syncDueConnections(userId: string, timeZone: string) {
  const providers = (Object.keys(PROVIDERS) as EmailProviderId[]).filter((p) => PROVIDERS[p].configured);
  if (!providers.length) return;
  const due = await db.emailConnection.findMany({
    where: { userId, status: "ACTIVE", syncEnabled: true, provider: { in: providers }, OR: [{ lastSyncAt: null }, { lastSyncAt: { lt: new Date(Date.now() - 30 * 60_000) } }] },
  });
  for (const c of due) await syncEmailConnection(userId, c.id, timeZone).catch(() => undefined);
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
  const salary = categories.find((c) => c.kind === "INCOME" && /salario|n[oó]mina|sueldo/i.test(c.name));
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
      const suggestion = m.fiscalUuid && salary
        ? { categoryId: salary.id }
        : m.amount && (kind === "INCOME" || kind === "EXPENSE")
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

/** Subcategoría de nómina (o aguinaldo) dentro de la categoría elegida, si existe. */
async function payrollSubcategory(userId: string, categoryId: string | null, extraordinary: boolean): Promise<string | null> {
  if (!categoryId) return null;
  const subs = await db.subcategory.findMany({ where: { categoryId, category: { userId } }, select: { id: true, name: true } });
  const wanted = extraordinary ? /aguinaldo|extraordinari|bono/i : /n[oó]mina|sueldo/i;
  return subs.find((s) => wanted.test(s.name))?.id ?? null;
}

/**
 * Registra la notificación como movimiento PENDIENTE (se confirma al conciliar con el banco). Los
 * recibos de nómina (CFDI timbrado) se registran CONFIRMADOS: son el comprobante fiscal del pago.
 * Pasa por el mismo motor de transacciones: un pago de tarjeta o una transferencia entre
 * cuentas propias nunca se cuenta como gasto ni como ingreso.
 */
export async function registerFromEmail(userId: string, input: RegisterInput) {
  const msg = await db.emailMessage.findFirst({ where: { id: input.messageId, userId } });
  if (!msg) throw new DomainError("Notificación no encontrada");
  if (msg.status === "IMPORTED") throw new DomainError("Esta notificación ya se registró");
  const isTransfer = input.type === "TRANSFER" || input.type === "CARD_PAYMENT";
  const isPayroll = !!msg.fiscalUuid && input.type === "INCOME";
  const extraordinary = isPayroll && !!msg.merchant?.startsWith("Nómina extraordinaria");
  const categoryId = isTransfer ? null : input.categoryId;
  const result = await createTransaction(userId, {
    date: input.date, description: input.description, amount: input.amount, type: input.type, status: isPayroll ? "CLEARED" : "PENDING", accountId: input.accountId,
    destinationAccountId: isTransfer ? input.destinationAccountId : null, categoryId,
    subcategoryId: isPayroll ? await payrollSubcategory(userId, categoryId, extraordinary) : null,
    paymentMethod: isTransfer || isPayroll ? "TRANSFER" : "OTHER",
    notes: isPayroll ? msg.snippet.replace(/^⚠[^.]*\.\s*/, "").slice(0, 500) : `Desde notificación por correo (${msg.bank ?? msg.fromAddress}, ${toISODate(msg.receivedAt)})`,
    isExtraordinary: extraordinary, goalId: null, installmentMonths: null, force: true,
  });
  if (result.status !== "created") throw new DomainError("No se pudo registrar");
  await db.emailMessage.update({ where: { id: msg.id }, data: { status: "IMPORTED", transactionId: result.id } });
  await audit({ userId, action: "create", entity: "EmailMessage", entityId: msg.id, metadata: { transactionId: result.id, type: input.type } });
  return result.id;
}

/**
 * El aviso corresponde a un movimiento que ya existe (registrado a mano, por estado de cuenta o por
 * otro correo): se vincula a él en lugar de crear otro. Si ese movimiento ya tiene un aviso, se descarta.
 */
export async function markEmailAsDuplicate(userId: string, messageId: string, transactionId: string) {
  const [msg, tx] = await Promise.all([
    db.emailMessage.findFirst({ where: { id: messageId, userId } }),
    db.transaction.findFirst({ where: { id: transactionId, userId }, select: { id: true, emailMessage: { select: { id: true } } } }),
  ]);
  if (!msg || !tx) throw new DomainError("Notificación o movimiento no encontrado");
  if (msg.status === "IMPORTED") throw new DomainError("Esta notificación ya se registró");
  const linked = !tx.emailMessage;
  await db.emailMessage.update({ where: { id: msg.id }, data: linked ? { status: "IMPORTED", transactionId: tx.id } : { status: "IGNORED" } });
  await audit({ userId, action: "update", entity: "EmailMessage", entityId: msg.id, metadata: { duplicateOf: tx.id } });
  return linked;
}

export async function setMessagesStatus(userId: string, ids: string[], status: "IGNORED" | "PENDING_REVIEW") {
  const res = await db.emailMessage.updateMany({ where: { userId, id: { in: ids }, status: { not: "IMPORTED" } }, data: { status } });
  return res.count;
}

export async function listConnections(userId: string) {
  return db.emailConnection.findMany({ where: { userId }, select: { id: true, provider: true, emailAddress: true, status: true, lastError: true, lastSyncAt: true, syncEnabled: true, createdAt: true }, orderBy: { createdAt: "asc" } });
}
