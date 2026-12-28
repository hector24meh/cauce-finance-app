import { describe, expect, it } from "vitest";
import {
  availableCredit,
  creditUtilization,
  cycleFor,
  firstInstallmentDueDate,
  lastClosedCycle,
  paymentRequirement,
} from "@/lib/finance/credit-card";
import { installmentSchedule, installmentStatusAt } from "@/lib/finance/installments";
import { parseISODate as d, toISODate } from "@/lib/dates";
import { sum } from "@/lib/money";

describe("ciclos de tarjeta", () => {
  it("calcula periodo, corte y fecha límite", () => {
    const c = cycleFor(d("2026-03-10"), 5, 20);
    expect(toISODate(c.periodStart)).toBe("2026-03-06");
    expect(toISODate(c.periodEnd)).toBe("2026-04-05");
    expect(toISODate(c.dueDate)).toBe("2026-04-25");
  });

  it("maneja corte el 31 en febrero y cambio de año", () => {
    const feb = cycleFor(d("2026-02-10"), 31, 20);
    expect(toISODate(feb.periodStart)).toBe("2026-02-01");
    expect(toISODate(feb.periodEnd)).toBe("2026-02-28");
    const dec = cycleFor(d("2025-12-28"), 25, 20);
    expect(toISODate(dec.periodEnd)).toBe("2026-01-25");
    expect(toISODate(dec.dueDate)).toBe("2026-02-14");
  });

  it("identifica el último ciclo cerrado", () => {
    expect(toISODate(lastClosedCycle(d("2026-03-10"), 5, 20).periodEnd)).toBe("2026-03-05");
    expect(toISODate(lastClosedCycle(d("2026-03-05"), 5, 20).periodEnd)).toBe("2026-03-05");
  });

  it("calcula disponible y utilización", () => {
    expect(availableCredit(50000, -12500).toFixed(2)).toBe("37500.00");
    expect(availableCredit(50000, 300).toFixed(2)).toBe("50300.00");
    expect(creditUtilization(50000, -12500)?.toNumber()).toBe(25);
    expect(creditUtilization(50000, 300)?.toNumber()).toBe(0);
  });
});

describe("meses sin intereses", () => {
  it("las mensualidades suman exactamente el total", () => {
    const s = installmentSchedule({ total: "10000", months: 3, firstDueDate: d("2026-01-31") });
    expect(s.map((p) => p.amount.toFixed(2))).toEqual(["3333.33", "3333.33", "3333.34"]);
    expect(sum(s.map((p) => p.amount)).toFixed(2)).toBe("10000.00");
    expect(s.map((p) => toISODate(p.dueDate))).toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
  });

  it("distingue facturado de no facturado", () => {
    const st = installmentStatusAt({ total: 12000, months: 12, firstDueDate: d("2026-01-25") }, d("2026-03-30"));
    expect(st.paidCount).toBe(3);
    expect(st.billed.toFixed(2)).toBe("3000.00");
    expect(st.unbilled.toFixed(2)).toBe("9000.00");
    expect(toISODate(st.nextPayment!.dueDate)).toBe("2026-04-25");
  });

  it("primera mensualidad = fecha límite del ciclo de compra", () => {
    expect(toISODate(firstInstallmentDueDate(d("2026-03-10"), 5, 20))).toBe("2026-04-25");
  });
});

describe("pago mínimo y para no generar intereses", () => {
  it("excluye MSI no facturados del pago para no generar intereses", () => {
    const r = paymentRequirement({
      totalDebtAtCut: 20000,
      unbilledInstallments: 9000,
      installmentsDue: 1000,
      creditLimit: 60000,
    });
    expect(r.noInterestPayment.toFixed(2)).toBe("11000.00");
    expect(r.revolvingBalance.toFixed(2)).toBe("10000.00");
    // max(1.5% × 10,000 = 150, 1.25% × 60,000 = 750) + 1,000 MSI
    expect(r.minimumPayment.toFixed(2)).toBe("1750.00");
  });

  it("el mínimo nunca excede lo exigible", () => {
    const r = paymentRequirement({ totalDebtAtCut: 300, unbilledInstallments: 0, installmentsDue: 0, creditLimit: 60000 });
    expect(r.minimumPayment.toFixed(2)).toBe("300.00");
    const zero = paymentRequirement({ totalDebtAtCut: 0, unbilledInstallments: 0, installmentsDue: 0, creditLimit: 60000 });
    expect(zero.minimumPayment.isZero()).toBe(true);
  });
});
