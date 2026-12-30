import { describe, expect, it } from "vitest";
import { accountEffect, computeBalance, type LedgerEntry, summarizeIncomeExpense } from "@/lib/finance/ledger";

const BANK = "bank";
const CARD = "card";
const SAVINGS = "savings";

function tx(partial: Partial<LedgerEntry> & Pick<LedgerEntry, "type" | "amount">): LedgerEntry {
  return { status: "CLEARED", accountId: BANK, destinationAccountId: null, ...partial };
}

describe("libro mayor", () => {
  it("ingresos y gastos afectan el saldo", () => {
    const txs = [tx({ type: "INCOME", amount: "30000" }), tx({ type: "EXPENSE", amount: "1250.50" })];
    expect(computeBalance("1000", BANK, txs).toFixed(2)).toBe("29749.50");
  });

  it("las transferencias mueven saldo sin crear ingreso ni gasto", () => {
    const transfer = tx({ type: "TRANSFER", amount: "5000", destinationAccountId: SAVINGS });
    expect(accountEffect(transfer, BANK).toFixed(2)).toBe("-5000.00");
    expect(accountEffect(transfer, SAVINGS).toFixed(2)).toBe("5000.00");
    const summary = summarizeIncomeExpense([transfer]);
    expect(summary.income.isZero()).toBe(true);
    expect(summary.expense.isZero()).toBe(true);
  });

  it("una compra con tarjeta es gasto; su pago NO es un segundo gasto", () => {
    const purchase = tx({ type: "EXPENSE", amount: "2000", accountId: CARD });
    const payment = tx({ type: "CARD_PAYMENT", amount: "2000", accountId: BANK, destinationAccountId: CARD });
    const all = [purchase, payment];
    expect(summarizeIncomeExpense(all).expense.toFixed(2)).toBe("2000.00");
    expect(computeBalance(0, CARD, all).toFixed(2)).toBe("0.00");
    expect(computeBalance(10000, BANK, all).toFixed(2)).toBe("8000.00");
  });

  it("los reembolsos reducen el gasto neto", () => {
    const s = summarizeIncomeExpense([
      tx({ type: "EXPENSE", amount: "1500" }),
      tx({ type: "REFUND", amount: "500" }),
    ]);
    expect(s.grossExpense.toFixed(2)).toBe("1500.00");
    expect(s.expense.toFixed(2)).toBe("1000.00");
  });

  it("los ajustes llevan signo y no son ingreso ni gasto", () => {
    const txs = [tx({ type: "ADJUSTMENT", amount: "-35.20" }), tx({ type: "ADJUSTMENT", amount: "10" })];
    expect(computeBalance(100, BANK, txs).toFixed(2)).toBe("74.80");
    expect(summarizeIncomeExpense(txs).balance.isZero()).toBe(true);
  });

  it("pendientes y anulados no afectan el saldo confirmado", () => {
    const txs = [
      tx({ type: "EXPENSE", amount: "100", status: "PENDING" }),
      tx({ type: "EXPENSE", amount: "200", status: "VOID" }),
    ];
    expect(computeBalance(1000, BANK, txs).toFixed(2)).toBe("1000.00");
    expect(computeBalance(1000, BANK, txs, { includePending: true }).toFixed(2)).toBe("900.00");
    expect(summarizeIncomeExpense(txs).expense.isZero()).toBe(true);
  });

  it("abono a capital de deuda reduce efectivo pero no es gasto", () => {
    const txs = [tx({ type: "DEBT_PAYMENT", amount: "4000" }), tx({ type: "EXPENSE", amount: "1200" })];
    expect(computeBalance(10000, BANK, txs).toFixed(2)).toBe("4800.00");
    expect(summarizeIncomeExpense(txs).expense.toFixed(2)).toBe("1200.00");
  });

  it("separa ingresos extraordinarios", () => {
    const s = summarizeIncomeExpense([
      { type: "INCOME", status: "CLEARED", amount: "30000" },
      { type: "INCOME", status: "CLEARED", amount: "15000", isExtraordinary: true },
    ]);
    expect(s.income.toFixed(2)).toBe("45000.00");
    expect(s.extraordinaryIncome.toFixed(2)).toBe("15000.00");
  });
});

describe("movimientos anteriores a la apertura de la cuenta", () => {
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  const opened = d("2026-12-28");
  const txs = [
    { ...tx({ type: "EXPENSE", amount: "2500" }), date: d("2026-12-15") }, // ya incluido en el saldo inicial
    { ...tx({ type: "INCOME", amount: "1000" }), date: d("2026-12-28") }, // el día de apertura sí cuenta
    { ...tx({ type: "EXPENSE", amount: "300" }), date: d("2026-12-29") },
  ];

  it("no se restan dos veces del saldo actual", () => {
    expect(computeBalance("8856.94", BANK, txs, { openedOn: opened }).toFixed(2)).toBe("9556.94");
  });

  it("reconstruyen el saldo histórico hacia atrás", () => {
    expect(computeBalance("8856.94", BANK, txs, { openedOn: opened, asOf: d("2026-12-14") }).toFixed(2)).toBe("11356.94");
    expect(computeBalance("8856.94", BANK, txs, { openedOn: opened, asOf: d("2026-12-27") }).toFixed(2)).toBe("8856.94");
  });

  it("siguen contando como gasto de su mes", () => {
    expect(summarizeIncomeExpense(txs).expense.toFixed(2)).toBe("2800.00");
  });
});
