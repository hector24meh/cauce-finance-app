import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Variables de entorno antes de cargar los módulos (la configuración se lee al importar).
vi.hoisted(() => {
  process.env.GOOGLE_CLIENT_ID = "test-client";
  process.env.GOOGLE_CLIENT_SECRET = "test-secret";
  process.env.EMAIL_TOKEN_KEY = Buffer.alloc(32, 3).toString("base64");
  process.env.MICROSOFT_CLIENT_ID = "ms-client";
  process.env.MICROSOFT_CLIENT_SECRET = "ms-secret";
});

import { db } from "@/lib/db";
import { connectEmailProvider, disconnectEmail, ingestRawEmail, listInbox, registerFromEmail, syncEmailConnection } from "@/services/email-service";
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

  it("reconoce el mismo correo aunque llegue por otra vía (Message-ID)", async () => {
    const u = await createUser("dedupe@test.mx");
    const opts = { timeZone: "UTC" };
    expect(await ingestRawEmail(u.id, PURCHASE, "UPLOAD", opts)).toEqual({ status: "created" });
    // El mismo correo descargado de Outlook trae otro id de proveedor pero el mismo Message-ID.
    expect(await ingestRawEmail(u.id, PURCHASE, "OUTLOOK", { ...opts, externalId: "outlook:AAMkAG123" })).toMatchObject({ status: "duplicate" });
    // Con < > o en mayúsculas también se reconoce.
    const variant = PURCHASE.replace("Message-ID: <m1@example.com>", "Message-ID: <M1@EXAMPLE.COM>");
    expect(await ingestRawEmail(u.id, variant, "GMAIL", { ...opts, externalId: "gmail:xyz" })).toMatchObject({ status: "duplicate" });
    expect(await db.emailMessage.count({ where: { userId: u.id } })).toBe(1);
    // Registros antiguos guardados con < > y mayúsculas también se reconocen.
    await db.emailMessage.updateMany({ where: { userId: u.id }, data: { messageIdHeader: "<M1@Example.COM>" } });
    expect(await ingestRawEmail(u.id, PURCHASE, "OUTLOOK", { ...opts, externalId: "outlook:otro" })).toMatchObject({ status: "duplicate" });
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

    const conn = await connectEmailProvider(u.id, "GMAIL", "codigo", "verificador");
    expect(conn.emailAddress).toBe("ana@gmail.com");
    expect(conn.encryptedRefreshToken).not.toContain("rt-secreto");

    const counts = await syncEmailConnection(u.id, conn.id, "America/Mexico_City");
    expect(counts).toEqual({ created: 1, ignored: 1, duplicate: 0, scanned: 2 });
    expect(await syncEmailConnection(u.id, conn.id, "America/Mexico_City")).toMatchObject({ created: 0, duplicate: 1 }); // el ignorado se vuelve a descartar sin guardarse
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
    await expect(syncEmailConnection(u.id, conn.id, "UTC")).rejects.toThrow("vuelve a conectar");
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

describe("Outlook (Microsoft Graph simulado)", () => {
  it("conecta, sólo descarga correos bancarios, guarda el token rotado y desconecta", async () => {
    const { open: openSecret } = await import("@/lib/secret-box");
    const u = await createUser("outlook@test.mx");
    const downloaded: string[] = [];
    let refreshCalls = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
      if (url.startsWith("https://login.microsoftonline.com/consumers/oauth2/v2.0/token")) {
        const body = String(init?.body);
        if (body.includes("grant_type=authorization_code")) return json({ access_token: "ms-at-1", refresh_token: "ms-rt-1" });
        refreshCalls++;
        return json({ access_token: `ms-at-r${refreshCalls}`, refresh_token: `ms-rt-rotado-${refreshCalls}` });
      }
      if (url.startsWith("https://graph.microsoft.com/v1.0/me?")) return json({ mail: null, userPrincipalName: "persona@hotmail.com" });
if (url.includes("$skiptoken=2")) return json({ value: [{ id: "bank-2", from: { emailAddress: { address: "hola@nu.com.mx" } } }] });
      if (url.includes("/me/messages?")) {
        // Primera página con un correo personal y uno del banco; segunda página con otro del banco.
        expect(decodeURIComponent(url)).toContain("receivedDateTime ge");
        return json({ value: [{ id: "personal-1", from: { emailAddress: { address: "amigo@gmail.com" } } }, { id: "bank-1", from: { emailAddress: { address: "alertas@bbva.mx" } } }], "@odata.nextLink": "https://graph.microsoft.com/v1.0/me/messages?$skiptoken=2" });
      }
      const raw = /\/messages\/([^/]+)\/\$value/.exec(url);
      if (raw) {
        downloaded.push(raw[1]);
        return new Response(raw[1] === "bank-1" ? PURCHASE : DEPOSIT, { status: 200 });
      }
      return json({ error: "no esperado" }, 404);
    }));

    const conn = await connectEmailProvider(u.id, "OUTLOOK", "codigo", "verificador");
    expect(conn).toMatchObject({ provider: "OUTLOOK", emailAddress: "persona@hotmail.com" });
    expect(openSecret(conn.encryptedRefreshToken)).toBe("ms-rt-1");

    const counts = await syncEmailConnection(u.id, conn.id, "America/Mexico_City");
    expect(counts).toEqual({ created: 2, ignored: 0, duplicate: 0, scanned: 2 });
    expect(downloaded).toEqual(["bank-1", "bank-2"]); // el correo personal nunca se descarga
    const stored = await db.emailMessage.findMany({ where: { userId: u.id }, orderBy: { externalId: "asc" } });
    expect(stored.map((m) => [m.externalId, m.source])).toEqual([["outlook:bank-1", "OUTLOOK"], ["outlook:bank-2", "OUTLOOK"]]);

    // Microsoft rotó el refresh token: queda guardado (cifrado) el nuevo.
    const after = await db.emailConnection.findUniqueOrThrow({ where: { id: conn.id } });
    expect(openSecret(after.encryptedRefreshToken)).toBe("ms-rt-rotado-1");

    expect(await syncEmailConnection(u.id, conn.id, "America/Mexico_City")).toMatchObject({ created: 0, duplicate: 2 });
    expect(await disconnectEmail(u.id, conn.id)).toEqual({ provider: "OUTLOOK", deleted: 0 });
    expect(await db.emailConnection.count({ where: { userId: u.id } })).toBe(0);
  });
});

describe("recibos de nómina (CFDI)", () => {
  it("registra el neto como ingreso confirmado en Salario › Nómina, sin duplicar el folio fiscal", async () => {
    const { cfdiNomina, payrollEml } = await import("../fixtures/cfdi-nomina");
    const u = await createUser("nomina@test.mx");
    await db.user.update({ where: { id: u.id }, data: { name: "Juan Carlos Ramírez" } });
    const bank = await createAccount(u.id, "Nómina Banco", "CHECKING");
    await createAccount(u.id, "Ahorro", "SAVINGS");
    const salary = await category(u.id, "Salario");
    const nomina = await db.subcategory.findFirstOrThrow({ where: { categoryId: salary.id, name: "Nómina" } });
    const opts = { timeZone: "America/Mexico_City" };

    // De cualquier remitente (no es un banco), siempre que traiga el CFDI de nómina.
    expect(await ingestRawEmail(u.id, payrollEml({ id: "p1", xml: cfdiNomina() }), "UPLOAD", opts)).toEqual({ status: "created" });
    // El mismo recibo reenviado en otro correo no se duplica.
    expect(await ingestRawEmail(u.id, payrollEml({ id: "p1-fwd", xml: cfdiNomina() }), "UPLOAD", opts)).toMatchObject({ status: "duplicate" });
    // Un correo cualquiera con XML que no es de nómina se descarta.
    const invoice = cfdiNomina({ uuid: "99999999-2222-3333-4444-555555555555" }).replace('TipoDeComprobante="N"', 'TipoDeComprobante="I"');
    expect(await ingestRawEmail(u.id, payrollEml({ id: "f1", xml: invoice }), "UPLOAD", opts)).toMatchObject({ status: "not_bank" });

    const [row] = await listInbox(u.id);
    expect(row).toMatchObject({ bank: "Nómina", kind: "INCOME", originId: bank.id, suggestedCategoryId: salary.id, confidence: 99, description: "Nómina EMPRESA EJEMPLO & ASOCIADOS · 17/12–23/12" });
    expect(row.amount!.toFixed(2)).toBe("7866.20");
    expect(row.date!.toISOString().slice(0, 10)).toBe("2026-12-25");

    const txId = await registerFromEmail(u.id, { messageId: row.id, type: "INCOME", accountId: bank.id, destinationAccountId: null, categoryId: salary.id, description: row.description, amount: "7866.20", date: "2026-12-25" });
    const tx = await db.transaction.findUniqueOrThrow({ where: { id: txId } });
    expect(tx).toMatchObject({ type: "INCOME", status: "CLEARED", subcategoryId: nomina.id, isExtraordinary: false });
    expect(tx.notes).toContain("ISR −$1,707.09");
  });

  it("marca para revisión un recibo a nombre de otra persona", async () => {
    const { cfdiNomina, payrollEml } = await import("../fixtures/cfdi-nomina");
    const u = await createUser("rh@test.mx");
    await db.user.update({ where: { id: u.id }, data: { name: "Ana López" } });
    await ingestRawEmail(u.id, payrollEml({ id: "p2", xml: cfdiNomina() }), "UPLOAD", { timeZone: "America/Mexico_City" });
    const msg = await db.emailMessage.findFirstOrThrow({ where: { userId: u.id } });
    expect(msg.confidence).toBe(50);
    expect(msg.snippet).toMatch(/^⚠ El recibo está a nombre de otra persona/);
  });

  it("Outlook descarga recibos de nómina además de avisos bancarios, y la revisión hacia atrás no mueve la marca", async () => {
    const { cfdiNomina, payrollEml } = await import("../fixtures/cfdi-nomina");
    const { seal } = await import("@/lib/secret-box");
    const u = await createUser("ol-nomina@test.mx");
    const last = new Date("2026-12-20T00:00:00Z");
    const conn = await db.emailConnection.create({ data: { userId: u.id, provider: "OUTLOOK", emailAddress: "juan@example.com", encryptedRefreshToken: seal("rt"), lastSyncAt: last } });
    const downloaded: string[] = [];
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      urls.push(url);
      if (url.includes("/token")) return Response.json({ access_token: "at" });
      if (url.includes("/messages?")) {
        return Response.json({ value: [
          { id: "nom", subject: "CFDI de recibo electrónico periodo 52", hasAttachments: true, from: { emailAddress: { address: "recibos@nomina-ejemplo.mx" } } },
          { id: "news", subject: "Ofertas", hasAttachments: true, from: { emailAddress: { address: "tienda@example.com" } } },
          { id: "nomsin", subject: "Tu nómina", hasAttachments: false, from: { emailAddress: { address: "rh@example.com" } } },
        ] });
      }
      const id = /messages\/([^/]+)\/\$value/.exec(url)![1];
      downloaded.push(id);
      return new Response(payrollEml({ id, xml: cfdiNomina() }));
    }));
    const r = await syncEmailConnection(u.id, conn.id, "America/Mexico_City", { lookbackDays: 365 });
    expect(downloaded).toEqual(["nom"]);
    expect(r).toMatchObject({ created: 1, scanned: 1 });
    expect(decodeURIComponent(urls.find((x) => x.includes("/messages?"))!)).toContain("$select=id,from,subject,hasAttachments");
    expect((await db.emailConnection.findUniqueOrThrow({ where: { id: conn.id } })).lastSyncAt).toEqual(last);
  });
});

describe("varias cuentas de correo, pausa, duplicados y borrado", () => {
  it("administra cada conexión por separado y vincula avisos duplicados al movimiento existente", async () => {
    const { seal } = await import("@/lib/secret-box");
    const { markEmailAsDuplicate, setConnectionSyncEnabled, syncDueConnections } = await import("@/services/email-service");
    const { createTransaction } = await import("@/services/transaction-service");
    const u = await createUser("multi@test.mx");
    const card = await createAccount(u.id, "Tarjeta BBVA", "CREDIT_CARD");
    await db.creditCard.update({ where: { accountId: card.id }, data: { lastFour: "4821" } });
    const food = await category(u.id, "Alimentación");
    const a = await db.emailConnection.create({ data: { userId: u.id, provider: "OUTLOOK", emailAddress: "uno@hotmail.com", encryptedRefreshToken: seal("rt-a"), lastSyncAt: new Date() } });
    const b = await db.emailConnection.create({ data: { userId: u.id, provider: "OUTLOOK", emailAddress: "dos@outlook.com", encryptedRefreshToken: seal("rt-b") } });

    // Pausar una cuenta: la sincronización automática ya no la toma (sin llamadas a la red).
    const fetchMock = vi.fn(async () => new Response("{}", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);
    await setConnectionSyncEnabled(u.id, b.id, false);
    await syncDueConnections(u.id, "America/Mexico_City");
    expect(fetchMock).not.toHaveBeenCalled();
    await expect(setConnectionSyncEnabled("otro-usuario", a.id, false)).rejects.toThrow("no encontrada");

    // El mismo gasto registrado a mano y luego avisado por correo: se vincula, no se duplica.
    const manual = await createTransaction(u.id, { date: "2026-03-05", description: "Walmart", amount: "1245.90", type: "EXPENSE", status: "CLEARED", accountId: card.id, destinationAccountId: null, categoryId: food.id, subcategoryId: null, paymentMethod: "CREDIT_CARD", notes: null, isExtraordinary: false, goalId: null, installmentMonths: null, force: true });
    await ingestRawEmail(u.id, PURCHASE, "OUTLOOK", { timeZone: "America/Mexico_City", connectionId: a.id, externalId: "outlook:x1" });
    const [row] = await listInbox(u.id);
    expect(row.duplicates[0]?.id).toBe((manual as { id: string }).id);
    expect(await markEmailAsDuplicate(u.id, row.id, row.duplicates[0].id)).toBe(true);
    expect(await db.transaction.count({ where: { userId: u.id } })).toBe(1);
    expect((await db.emailMessage.findUniqueOrThrow({ where: { id: row.id } })).status).toBe("IMPORTED");

    // Desconectar borrando los avisos de esa cuenta; el movimiento se conserva y la otra cuenta sigue.
    expect(await disconnectEmail(u.id, a.id, { deleteData: true })).toEqual({ provider: "OUTLOOK", deleted: 1 });
    expect(await db.emailMessage.count({ where: { userId: u.id } })).toBe(0);
    expect(await db.transaction.count({ where: { userId: u.id } })).toBe(1);
    expect(await db.emailConnection.count({ where: { userId: u.id } })).toBe(1);
  });
});
