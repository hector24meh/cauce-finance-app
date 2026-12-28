import { describe, expect, it } from "vitest";
import {
  amortizationSchedule,
  fixedPayment,
  periodicRate,
  simulatePayoffStrategy,
  splitPayment,
} from "@/lib/finance/amortization";
import { parseISODate, toISODate } from "@/lib/dates";
import { sum } from "@/lib/money";

const first = parseISODate("2025-02-15");

describe("amortización francesa", () => {
  it("calcula el pago fijo estándar", () => {
    // 250,000 a 13.5 % anual, 48 meses → 6,769.08 (fórmula de anualidad, verificado con Python Decimal)
    expect(fixedPayment(250000, periodicRate("13.5", "MONTHLY"), 48).toFixed(2)).toBe("6769.08");
    expect(fixedPayment(12000, periodicRate(0, "MONTHLY"), 12).toFixed(2)).toBe("1000.00");
  });

  it("cierra exactamente en cero y capital = principal", () => {
    const r = amortizationSchedule({ principal: 250000, annualRatePct: "13.5", frequency: "MONTHLY", periods: 48, firstPaymentDate: first });
    expect(r.periods).toBe(48);
    expect(r.rows.at(-1)!.balance.toFixed(2)).toBe("0.00");
    expect(sum(r.rows.map((x) => x.principal)).toFixed(2)).toBe("250000.00");
    expect(r.totalPaid.minus(r.totalInterest).toFixed(2)).toBe("250000.00");
    // Cada pago = capital + interés
    for (const row of r.rows) expect(row.payment.toFixed(2)).toBe(row.principal.plus(row.interest).toFixed(2));
    expect(toISODate(r.rows[1].date)).toBe("2025-03-15");
  });

  it("abonos extraordinarios reducen plazo o mensualidad", () => {
    const base = amortizationSchedule({ principal: 250000, annualRatePct: "13.5", frequency: "MONTHLY", periods: 48, firstPaymentDate: first });
    const term = amortizationSchedule({ principal: 250000, annualRatePct: "13.5", frequency: "MONTHLY", periods: 48, firstPaymentDate: first, extraPayments: { 6: 30000 }, strategy: "term" });
    const pay = amortizationSchedule({ principal: 250000, annualRatePct: "13.5", frequency: "MONTHLY", periods: 48, firstPaymentDate: first, extraPayments: { 6: 30000 }, strategy: "payment" });
    expect(term.periods).toBeLessThan(48);
    expect(term.totalInterest.lessThan(base.totalInterest)).toBe(true);
    expect(pay.periods).toBe(48);
    expect(pay.rows[10].payment.lessThan(base.rows[10].payment)).toBe(true);
    expect(pay.totalInterest.lessThan(base.totalInterest)).toBe(true);
    // Reducir plazo ahorra más intereses que reducir mensualidad.
    expect(term.totalInterest.lessThan(pay.totalInterest)).toBe(true);
  });

  it("detecta amortización negativa", () => {
    const r = amortizationSchedule({ principal: 100000, annualRatePct: 60, frequency: "MONTHLY", periods: 12, payment: 4000, firstPaymentDate: first });
    expect(r.negativeAmortization).toBe(true);
    expect(r.payoffDate).toBeNull();
  });

  it("separa un pago en interés y capital", () => {
    const { interest, principal } = splitPayment(100000, 12, "MONTHLY", 5000);
    expect(interest.toFixed(2)).toBe("1000.00");
    expect(principal.toFixed(2)).toBe("4000.00");
    const tiny = splitPayment(100, 12, "MONTHLY", 5000);
    expect(tiny.principal.toFixed(2)).toBe("100.00");
  });
});

describe("bola de nieve vs avalancha", () => {
  const debts = [
    { id: "a", name: "Tarjeta", balance: 20000, annualRatePct: 60, minimumPayment: 1000 },
    { id: "b", name: "Personal", balance: 5000, annualRatePct: 20, minimumPayment: 500 },
    { id: "c", name: "Auto", balance: 80000, annualRatePct: 12, minimumPayment: 2500 },
  ];

  it("avalancha paga menos intereses; bola de nieve liquida antes la deuda menor", () => {
    const snow = simulatePayoffStrategy(debts, 7000, "snowball");
    const aval = simulatePayoffStrategy(debts, 7000, "avalanche");
    expect(snow.feasible && aval.feasible).toBe(true);
    expect(snow.payoffOrder[0].id).toBe("b");
    expect(aval.payoffOrder[0].id).toBe("a");
    expect(aval.totalInterest.lessThanOrEqualTo(snow.totalInterest)).toBe(true);
  });

  it("reporta presupuesto insuficiente", () => {
    expect(simulatePayoffStrategy(debts, 3000, "avalanche").feasible).toBe(false);
  });
});
