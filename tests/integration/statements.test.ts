import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { parseISODate as d } from "@/lib/dates";
import { parseStatementLines } from "@/lib/statements";
import { monthlyIncomeExpense } from "@/repositories/ledger-repository";
import { listAccountsWithBalances } from "@/services/account-service";
import { undoImport } from "@/services/import-service";
import { analyzeStatement, commitStatement, type StatementPreview } from "@/services/statement-service";
import { createTransaction } from "@/services/transaction-service";
import { DomainError } from "@/types/action";
import { bbvaDebitLines, nuCreditLines } from "../fixtures/statements";
import { category, createUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const tx = { destinationAccountId: null, subcategoryId: null, notes: null, isExtraordinary: false, goalId: null, installmentMonths: null, force: true };

/** Lo que enviaría la pantalla al confirmar la propuesta tal cual. */
function commitInput(p: StatementPreview, overrides: Record<string, Partial<StatementPreview["rows"][number]>> = {}) {
  const s = p.statement;
  return {
    fileHash: p.fileHash,
    fileName: p.fileName,
    accountId: p.accountId!,
    statement: { bank: s.bank, kind: s.kind, periodStart: s.periodStart, periodEnd: s.periodEnd, dueDate: s.dueDate, openingBalance: s.openingBalance, closingBalance: s.closingBalance, card: s.card },
    rows: p.rows.map((r) => ({ ...r, ...overrides[r.description], matchId: r.match?.id ?? null })),
    cardUpdates: p.cardUpdates.filter((u) => u.recommended).map((u) => ({ field: u.field, value: u.proposed })),
  };
}

describe("importación de estados de cuenta", () => {
  it("tarjeta Nu: compras a meses, conciliación con pendientes de correo, corte del banco y deshacer", async () => {
    const u = await createUser("nu@test.mx");
    const debit = await db.account.create({ data: { userId: u.id, name: "Nu Débito", institution: "Nu", type: "DIGITAL", initialBalance: "50000", openedOn: d("2025-01-01") } });
    const card = await db.account.create({
      data: { userId: u.id, name: "Nu", type: "CREDIT_CARD", initialBalance: "0", openedOn: d("2025-01-01"), creditCard: { create: { userId: u.id, creditLimit: "28000", statementDay: 14, paymentDueDays: 20, annualInterestRate: "0", lastFour: "4321" } } },
      include: { creditCard: true },
    });
    // El pago llegó antes por correo como pendiente.
    const pendingPayment = (await createTransaction(u.id, { ...tx, date: "2025-12-15", description: "¡Recibimos tu pago!", amount: "2000.00", type: "CARD_PAYMENT", status: "PENDING", accountId: debit.id, destinationAccountId: card.id, categoryId: null, paymentMethod: "TRANSFER" })) as { id: string };

    const parsed = parseStatementLines(nuCreditLines());
    const p = await analyzeStatement(u.id, parsed, { fileHash: "a".repeat(64), fileName: "nu-enero.pdf" });
    expect(p.accountId).toBe(card.id); // por la terminación de la tarjeta
    const byDesc = Object.fromEntries(p.rows.map((r) => [r.description, r]));
    expect(byDesc["Pago a tarjeta de crédito Nu"]).toMatchObject({ action: "confirm", type: "CARD_PAYMENT", match: { id: pendingPayment.id } });
    expect(byDesc["Tacos El Ejemplo"]).toMatchObject({ action: "create", type: "EXPENSE" });
    expect(byDesc["Tienda A Meses - 1/6"]).toMatchObject({ action: "skip" }); // la mensualidad la representa el plan
    expect(byDesc["Tienda A Meses (6 meses)"]).toMatchObject({ action: "create", installmentMonths: 6, amount: "3000.00", date: "2025-12-22" });
    expect(byDesc["Electro A Meses (12 meses)"]).toMatchObject({ action: "create", installmentMonths: 12, amount: "1200.00", date: "2025-08-10" });
    expect(p.cardUpdates.map((c) => [c.field, c.proposed, c.recommended])).toEqual([
      ["statementDay", "13", true],
      ["paymentDueDays", "13", true],
      ["creditLimit", "20000.00", false], // estado de cuenta viejo: no cambia el límite actual
      ["annualInterestRate", "99.90", false],
    ]);

    const other = (await category(u.id, "Alimentación")).id;
    const r = await commitStatement(u.id, commitInput(p, { "Tacos El Ejemplo": { categoryId: other }, "Tienda A Meses (6 meses)": { categoryId: other }, "Electro A Meses (12 meses)": { categoryId: other } }));
    expect(r).toMatchObject({ created: 3, confirmed: 1, failures: [] });

    // Configuración de la tarjeta, planes a meses y corte con los datos del banco.
    const cc = await db.creditCard.findUniqueOrThrow({ where: { id: card.creditCard!.id }, include: { installments: { include: { transaction: true } }, statements: true } });
    expect([cc.statementDay, cc.paymentDueDays, cc.creditLimit.toFixed(2)]).toEqual([13, 13, "28000.00"]);
    expect(cc.installments.map((i) => [i.months, i.transaction.amount.toFixed(2)]).sort()).toEqual([[12, "1200.00"], [6, "3000.00"]]);
    const fromBank = cc.statements.filter((st) => st.importBatchId === r.batchId);
    expect(fromBank).toHaveLength(1);
    expect([fromBank[0].noInterestPayment.toFixed(2), fromBank[0].minimumPayment.toFixed(2), fromBank[0].closingBalance.toFixed(2)]).toEqual(["1100.00", "600.00", "4200.00"]);
    // Los cortes calculados se regeneran después del corte del banco (ninguno duplica su periodo) y ya incluyen lo importado.
    const computed = cc.statements.filter((st) => st.importBatchId === null).sort((a, b) => a.periodEnd.getTime() - b.periodEnd.getTime());
    expect(computed.every((st) => st.periodEnd > fromBank[0].periodEnd)).toBe(true);
    expect(computed[0].periodEnd.toISOString().slice(0, 10)).toBe("2026-02-13");
    // Deuda del libro mayor: compras 500 + 3,000 + 1,200 − pago 2,000 (la tarjeta de prueba no traía deuda previa).
    expect(computed[0].closingBalance.toFixed(2)).toBe("2700.00");
    expect((await db.transaction.findUniqueOrThrow({ where: { id: pendingPayment.id } })).status).toBe("CLEARED");

    // Los tableros: gasto de diciembre (la compra a meses se reconoce completa en su mes).
    const dec = await monthlyIncomeExpense(u.id, { from: d("2025-12-01"), to: d("2025-12-31") });
    expect(dec[0].expense.toFixed(2)).toBe("3500.00");

    // El mismo archivo (o el mismo periodo) no se importa dos veces.
    await expect(commitStatement(u.id, commitInput(p))).rejects.toThrow(DomainError);
    expect((await analyzeStatement(u.id, parsed, { fileHash: "b".repeat(64), fileName: "copia.pdf" })).alreadyImported).not.toBeNull();

    // Deshacer: se eliminan los movimientos, el corte del banco y el pago vuelve a pendiente.
    await undoImport(u.id, r.batchId);
    expect(await db.transaction.count({ where: { userId: u.id } })).toBe(1);
    expect((await db.transaction.findUniqueOrThrow({ where: { id: pendingPayment.id } })).status).toBe("PENDING");
    expect(await db.creditCardStatement.count({ where: { creditCardId: card.creditCard!.id, importBatchId: { not: null } } })).toBe(0);
    expect(await db.installment.count({ where: { userId: u.id } })).toBe(0);
  });

  it("débito BBVA: nómina ya registrada, transferencias propias, terceros y retiro a efectivo", async () => {
    const u = await createUser("bbva@test.mx");
    await db.user.update({ where: { id: u.id }, data: { name: "Juan Carlos Ramírez" } });
    const bbva = await db.account.create({ data: { userId: u.id, name: "Nómina BBVA", institution: "BBVA", type: "CHECKING", initialBalance: "10000", openedOn: d("2025-12-01") } });
    const nu = await db.account.create({ data: { userId: u.id, name: "Nu Débito", institution: "Nu", type: "DIGITAL", initialBalance: "0", openedOn: d("2025-12-01") } });
    const cash = await db.account.create({ data: { userId: u.id, name: "Efectivo", type: "CASH", initialBalance: "0", openedOn: d("2025-12-01") } });
    const salary = await category(u.id, "Salario");
    // La nómina ya llegó por correo (CFDI) y está confirmada.
    await createTransaction(u.id, { ...tx, date: "2025-12-11", description: "Nómina Empresa Ejemplo", amount: "8000.00", type: "INCOME", status: "CLEARED", accountId: bbva.id, categoryId: salary.id, paymentMethod: "TRANSFER" });

    const p = await analyzeStatement(u.id, parseStatementLines(bbvaDebitLines()), { fileHash: "c".repeat(64), fileName: "bbva.pdf" });
    expect(p.accountId).toBe(bbva.id); // por institución
    const by = Object.fromEntries(p.rows.map((r) => [r.description, r]));
    expect(by["Nómina Empresa Ejemplo Sa De Cv"]).toMatchObject({ action: "skip", skipReason: "Ya está registrado en Cauce" });
    expect(by["Transferencia a Juan Carlos Ramirez Soto"]).toMatchObject({ type: "TRANSFER", otherAccountId: nu.id });
    expect(by["Transferencia a Maria Lopez Perez"]).toMatchObject({ type: "EXPENSE" });
    expect(by["Transferencia de Maria Lopez Perez"]).toMatchObject({ type: "INCOME", categoryId: (await category(u.id, "Otros ingresos")).id });
    expect(by["Retiro de efectivo en cajero"]).toMatchObject({ type: "TRANSFER", otherAccountId: cash.id });

    const food = (await category(u.id, "Alimentación")).id;
    const r = await commitStatement(u.id, commitInput(p, { "OXXO EJEMPLO MTY": { categoryId: food }, "Transferencia a Maria Lopez Perez": { categoryId: food } }));
    expect(r).toMatchObject({ created: 5, confirmed: 0, failures: [] });

    // Saldos al corte cuadran con el banco: 10,000 + 8,500 − 5,850 = 12,650.
    const balances = Object.fromEntries((await listAccountsWithBalances(u.id, { asOf: d("2026-01-10") })).map((a) => [a.name, a.balance.toFixed(2)]));
    expect(balances).toMatchObject({ "Nómina BBVA": "12650.00", "Nu Débito": "3000.00", Efectivo: "2000.00" });
    // Las transferencias propias y el retiro no son gasto.
    const dec = await monthlyIncomeExpense(u.id, { from: d("2025-12-01"), to: d("2025-12-31") });
    expect([dec[0].income.toFixed(2), dec[0].expense.toFixed(2)]).toEqual(["8500.00", "850.00"]);
  });
});
