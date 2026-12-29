import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Variables de entorno antes de cargar los módulos (la configuración se lee al importar).
vi.hoisted(() => {
  process.env.GOOGLE_CLIENT_ID = "test-client";
  process.env.GOOGLE_CLIENT_SECRET = "test-secret";
  process.env.EMAIL_TOKEN_KEY = Buffer.alloc(32, 3).toString("base64");
});

import { db } from "@/lib/db";
import { connectGmail, disconnectEmail, ingestRawEmail, listInbox, registerFromEmail, syncGmail } from "@/services/email-service";
import { category, createAccount, createUser, resetDb } from "./helpers";

/** Correos SINTÉTICOS en formato RFC 822 (no son plantillas reales de ningún banco). */
function eml(opts: { from: string; subject: string; body: string; id: string; date?: string }) {
  return [
    `From: Avisos <${opts.from}>`,
    `To: ana@example.com`,
    `Subject: ${opts.subject}`,
    `Date: ${opts.date ?? "Thu, 05 Mar 2026 21:14:00 +0000"}`,
    `Message-ID: <${opts.id}@example.com>`,
    "Content-Type: text/html; charset=utf-8",
    "",
    `<html><body><p>${opts.body}</p></body></html>`,
  ].join("\r\n");
}

const PURCHASE = eml({ from: "alertas@bbva.mx", subject: "Compra con tu tarjeta", body: "Realizaste una compra por <b>$1,245.90</b> en WALMART SUPERCENTER con tu tarjeta con terminación 4821.", id: "m1" });
const DEPOSIT = eml({ from: "hola@nu.com.mx", subject: "Recibiste dinero", body: "Recibiste una transferencia de JUAN PÉREZ por $2,500.00 en tu cuenta ****9911.", id: "m2" });
const OTP = eml({ from: "alertas@bbva.mx", subject: "Código de seguridad", body: "Tu código de seguridad es 123456. No compartas este código.", id: "m3" });
const PERSONAL = eml({ from: "amigo@gmail.com", subject: "Te debo $300.00", body: "Te transferí $300.00", id: "m4" });

beforeEach(resetDb);
afterEach(() => vi.unstubAllGlobals());
afterAll(() => db.$disconnect());

describe("notificaciones bancarias por correo", () => {
  it("procesa sólo notificaciones bancarias de movimientos y asocia la cuenta por terminación", async () => {
    const u = await createUser("mail@test.mx");
    const card = await createAccount(u.id, "Tarjeta BBVA", "CREDIT_CARD");
    await db.creditCard.update({ where: { accountId: card.id }, data: { lastFour: "4821" } });
    const nu = await createAccount(u.id, "Cuenta Nu", "DIGITAL");
    await db.account.update({ where: { id: nu.id }, data: { debitLastFour: "9911" } });
    const opts = { timeZone: "America/Mexico_City" };

    expect(await ingestRawEmail(u.id, PURCHASE, "UPLOAD", opts)).toEqual({ status: "created" });
    expect(await ingestRawEmail(u.id, PURCHASE, "UPLOAD", opts)).toMatchObject({ status: "duplicate" });
    expect(await ingestRawEmail(u.id, DEPOSIT, "UPLOAD", opts)).toEqual({ status: "created" });
    expect(await ingestRawEmail(u.id, OTP, "UPLOAD", opts)).toMatchObject({ status: "ignored", reason: "Código de seguridad" });
    expect(await ingestRawEmail(u.id, PERSONAL, "UPLOAD", opts)).toMatchObject({ status: "not_bank" });

    const stored = await db.emailMessage.findMany({ where: { userId: u.id }, orderBy: { subject: "asc" } });
    expect(stored).toHaveLength(2); // el código y el correo personal no se guardan
    const purchase = stored.find((m) => m.bank === "BBVA")!;
    expect(purchase).toMatchObject({ direction: "EXPENSE", lastFour: "4821", merchant: "WALMART SUPERCENTER", suggestedAccountId: card.id, status: "PENDING_REVIEW" });
    expect(purchase.amount!.toFixed(2)).toBe("1245.90");
    expect(purchase.date!.toISOString().slice(0, 10)).toBe("2026-03-05");
    expect(stored.find((m) => m.bank === "Nu")).toMatchObject({ direction: "INCOME", suggestedAccountId: nu.id });

    // Registrar: crea un movimiento PENDIENTE ligado a la notificación, una sola vez
    const food = await category(u.id, "Alimentación");
    const txId = await registerFromEmail(u.id, { messageId: purchase.id, accountId: card.id, destinationAccountId: null, categoryId: food.id, description: "Walmart Supercenter", amount: "1245.90", date: "2026-03-05", type: "EXPENSE" });
    const tx = await db.transaction.findUniqueOrThrow({ where: { id: txId } });
    expect(tx).toMatchObject({ status: "PENDING", type: "EXPENSE", accountId: card.id });
    await expect(registerFromEmail(u.id, { messageId: purchase.id, accountId: card.id, destinationAccountId: null, categoryId: food.id, description: "x", amount: "1", date: "2026-03-05", type: "EXPENSE" })).rejects.toThrow("ya se registró");

    // La bandeja marca como posible duplicado una notificación igual a un movimiento existente
    await ingestRawEmail(u.id, PURCHASE.replace("<m1@", "<m1-reenviado@"), "UPLOAD", opts);
    const inbox = await listInbox(u.id, "PENDING_REVIEW");
    expect(inbox.find((m) => m.externalId.includes("m1-reenviado"))!.duplicates).toHaveLength(1);
  });

  it("aísla las notificaciones por usuario", async () => {
    const a = await createUser("a@test.mx");
    const b = await createUser("b@test.mx");
    await ingestRawEmail(a.id, PURCHASE, "UPLOAD", { timeZone: "UTC" });
    const msg = await db.emailMessage.findFirstOrThrow({ where: { userId: a.id } });
    const bAccount = await createAccount(b.id, "Banco B");
    const bFood = await category(b.id, "Alimentación");
    await expect(registerFromEmail(b.id, { messageId: msg.id, accountId: bAccount.id, destinationAccountId: null, categoryId: bFood.id, description: "x", amount: "10", date: "2026-03-05", type: "EXPENSE" })).rejects.toThrow("no encontrada");
    expect(await listInbox(b.id, "ALL")).toHaveLength(0);
  });

  it("conecta Gmail, guarda el token cifrado, sincroniza y revoca (API de Google simulada)", async () => {
    const u = await createUser("gmail@test.mx");
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${url.split("?")[0]}`);
      const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
      if (url.startsWith("https://oauth2.googleapis.com/token")) {
        const body = String(init?.body);
        return body.includes("grant_type=authorization_code") ? json({ access_token: "at-1", refresh_token: "rt-secreto" }) : json({ access_token: "at-2" });
      }
      if (url.endsWith("/profile")) return json({ emailAddress: "ana@gmail.com" });
      if (url.includes("/messages?")) {
        expect(decodeURIComponent(url)).toContain("from:(bbva.mx");
        return json({ messages: [{ id: "g1" }, { id: "g2" }] });
      }
      if (url.includes("/messages/g1")) return json({ raw: Buffer.from(PURCHASE).toString("base64url") });
      if (url.includes("/messages/g2")) return json({ raw: Buffer.from(OTP).toString("base64url") });
      if (url.startsWith("https://oauth2.googleapis.com/revoke")) return new Response(null, { status: 200 });
      return json({ error: "no esperado" }, 404);
    }));

    const conn = await connectGmail(u.id, "codigo", "verificador");
    expect(conn.emailAddress).toBe("ana@gmail.com");
    expect(conn.encryptedRefreshToken).not.toContain("rt-secreto");

    const counts = await syncGmail(u.id, conn.id, "America/Mexico_City");
    expect(counts).toEqual({ created: 1, ignored: 1, duplicate: 0, scanned: 2 });
    expect(await syncGmail(u.id, conn.id, "America/Mexico_City")).toMatchObject({ created: 0, duplicate: 1 }); // el ignorado se vuelve a descartar sin guardarse
    expect(await db.emailMessage.count({ where: { userId: u.id, externalId: "gmail:g1", source: "GMAIL" } })).toBe(1);

    await disconnectEmail(u.id, conn.id);
    expect(calls).toContain("POST https://oauth2.googleapis.com/revoke");
    expect(await db.emailConnection.count({ where: { userId: u.id } })).toBe(0);
    expect(await db.emailMessage.count({ where: { userId: u.id } })).toBe(1); // las notificaciones se conservan
  });

  it("marca la conexión con error si Google revocó el acceso", async () => {
    const u = await createUser("err@test.mx");
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      url.includes("token") ? new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }) : new Response("{}", { status: 500 }),
    ));
    const { seal } = await import("@/lib/secret-box");
    const conn = await db.emailConnection.create({ data: { userId: u.id, provider: "GMAIL", emailAddress: "x@gmail.com", encryptedRefreshToken: seal("rt") } });
    await expect(syncGmail(u.id, conn.id, "UTC")).rejects.toThrow("vuelve a conectar");
    expect(await db.emailConnection.findUniqueOrThrow({ where: { id: conn.id } })).toMatchObject({ status: "ERROR" });
  });
});

describe("transferencias propias y pagos de tarjeta desde avisos (estructura BBVA/Nu, datos inventados)", () => {
  it("sugiere origen/destino y registra sin contar ingreso ni gasto", async () => {
    const { monthlyIncomeExpense } = await import("@/repositories/ledger-repository");
    const { parseISODate } = await import("@/lib/dates");
    const u = await createUser("owner@test.mx");
    await db.user.update({ where: { id: u.id }, data: { name: "Juan Carlos Ramírez Soto" } });
    const bbva = await createAccount(u.id, "Nómina BBVA", "CHECKING", "20000");
    await db.account.update({ where: { id: bbva.id }, data: { institution: "BBVA México" } });
    const nuAccount = await createAccount(u.id, "Cuenta Nu", "DIGITAL", "0");
    const nuCard = await createAccount(u.id, "Tarjeta Nu", "CREDIT_CARD", "-3000");
    await db.account.updateMany({ where: { id: { in: [nuAccount.id, nuCard.id] } }, data: { institution: "Nu" } });

    const date = "Sat, 26 Dec 2026 23:40:00 +0000";
    await ingestRawEmail(u.id, eml({ from: "hola@nu.com.mx", id: "own-in", date, subject: "¡Recibiste una transferencia!", body: "Hola, Juan Carlos: JUAN CARLOS RAMIREZ SOTO hizo una transferencia a tu Cuenta Nu por: Monto: $9,000.00" }), "UPLOAD", { timeZone: "America/Mexico_City" });
    await ingestRawEmail(u.id, eml({ from: "hola@nu.com.mx", id: "own-out", date, subject: "Tu transferencia fue exitosa", body: "Hola, Juan Carlos Nos da gusto confirmarte que tu transferencia para Juan Carlos Ramírez Soto se envió correctamente. Monto: $2,000.00 Nombre: Juan Carlos Ramírez Soto Entidad: BBVA MEXICO" }), "UPLOAD", { timeZone: "America/Mexico_City" });
    await ingestRawEmail(u.id, eml({ from: "hola@nu.com.mx", id: "card-pay", date, subject: "¡Recibimos tu pago!", body: "Hola, Juan Carlos: Recibimos el pago que hiciste a tu tarjeta de crédito Nu por: $1,500.00" }), "UPLOAD", { timeZone: "America/Mexico_City" });

    const inbox = await listInbox(u.id, "PENDING_REVIEW");
    const byId = (k: string) => inbox.find((m) => m.externalId.includes(k))!;
    expect(byId("own-in")).toMatchObject({ kind: "TRANSFER", originId: null, destinationId: nuAccount.id });
    expect(byId("own-out")).toMatchObject({ kind: "TRANSFER", originId: nuAccount.id, destinationId: bbva.id });
    expect(byId("card-pay")).toMatchObject({ kind: "CARD_PAYMENT", originId: null, destinationId: nuCard.id });

    // El usuario completa el lado faltante y registra.
    await registerFromEmail(u.id, { messageId: byId("own-in").id, type: "TRANSFER", accountId: bbva.id, destinationAccountId: nuAccount.id, categoryId: null, description: "Traspaso a Nu", amount: "9000.00", date: "2026-12-26" });
    await registerFromEmail(u.id, { messageId: byId("own-out").id, type: "TRANSFER", accountId: nuAccount.id, destinationAccountId: bbva.id, categoryId: null, description: "Traspaso a BBVA", amount: "2000.00", date: "2026-12-26" });
    await registerFromEmail(u.id, { messageId: byId("card-pay").id, type: "CARD_PAYMENT", accountId: bbva.id, destinationAccountId: nuCard.id, categoryId: null, description: "Pago tarjeta Nu", amount: "1500.00", date: "2026-12-26" });
    await expect(registerFromEmail(u.id, { messageId: byId("own-in").id, type: "TRANSFER", accountId: bbva.id, destinationAccountId: nuCard.id, categoryId: null, description: "x", amount: "1", date: "2026-12-26" })).rejects.toThrow();

    // Se confirman y ni ingresos ni gastos cambian; los saldos sí.
    await db.transaction.updateMany({ where: { userId: u.id }, data: { status: "CLEARED" } });
    const months = await monthlyIncomeExpense(u.id, { from: parseISODate("2026-12-01"), to: parseISODate("2026-12-31") });
    expect(months).toHaveLength(0);
    const { listAccountsWithBalances } = await import("@/services/account-service");
    const balances = Object.fromEntries((await listAccountsWithBalances(u.id)).map((a) => [a.name, a.balance.toFixed(2)]));
    expect(balances).toEqual({ "Nómina BBVA": "11500.00", "Cuenta Nu": "7000.00", "Tarjeta Nu": "-1500.00" });
  });
});
