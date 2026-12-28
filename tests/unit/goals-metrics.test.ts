import { budgetLine, projectedSpend } from "@/lib/finance/budget";
import { describe, expect, it } from "vitest";
import { goalProgress } from "@/lib/finance/goals";
import {
  creditUtilizationRatio,
  debtCapacity,
  debtServiceRatio,
  emergencyCoverageMonths,
  netWorth,
  savingsRate,
} from "@/lib/finance/metrics";
import { parseISODate as d, toISODate } from "@/lib/dates";

describe("metas", () => {
  const base = {
    targetAmount: 120000,
    startDate: d("2026-01-01"),
    targetDate: d("2027-01-01"),
    monthlyContribution: 10000,
  };

  it("calcula faltante, meses y ahorro necesario", () => {
    const p = goalProgress({ ...base, accumulated: 30000 }, d("2026-04-01"));
    expect(p.remaining.toFixed(2)).toBe("90000.00");
    expect(p.progressPct.toNumber()).toBe(25);
    expect(p.monthsRemaining).toBe(9);
    expect(p.requiredMonthly.toFixed(2)).toBe("10000.00");
    expect(toISODate(p.estimatedCompletion!)).toBe("2027-01-01");
  });

  it("detecta atraso respecto al plan", () => {
    const p = goalProgress({ ...base, accumulated: 10000, averageMonthlyContribution: 3000 }, d("2026-07-01"));
    expect(p.deviation.isNegative()).toBe(true);
    expect(p.status).toBe("behind");
  });

  it("meta cumplida y ritmo cero", () => {
    expect(goalProgress({ ...base, accumulated: 130000 }, d("2026-05-01")).status).toBe("achieved");
    const stalled = goalProgress({ ...base, accumulated: 0, monthlyContribution: 0 }, d("2026-05-01"));
    expect(stalled.estimatedCompletion).toBeNull();
  });

  it("vencida si pasó la fecha sin completarse", () => {
    const p = goalProgress({ ...base, accumulated: 50000 }, d("2027-02-01"));
    expect(p.status).toBe("overdue");
    expect(p.monthsRemaining).toBe(0);
    expect(p.requiredMonthly.toFixed(2)).toBe("70000.00");
  });
});

describe("métricas fundamentales", () => {
  it("aplica las fórmulas y evita divisiones entre cero", () => {
    expect(netWorth(500000, 180000).toFixed(2)).toBe("320000.00");
    expect(savingsRate(30000, 24000)?.toNumber()).toBe(20);
    expect(savingsRate(0, 1000)).toBeNull();
    expect(debtServiceRatio(6000, 30000)?.toNumber()).toBe(20);
    expect(creditUtilizationRatio(15000, 50000)?.toNumber()).toBe(30);
    expect(emergencyCoverageMonths(60000, 15000)?.toNumber()).toBe(4);
    expect(emergencyCoverageMonths(60000, 0)).toBeNull();
  });

  it("capacidad de endeudamiento limitada por ratio y por flujo", () => {
    // 35% de 30,000 = 10,500 − 6,000 = 4,500; flujo libre = 30,000 − 27,000 = 3,000 → 3,000
    expect(debtCapacity(30000, 27000, 6000).toFixed(2)).toBe("3000.00");
    expect(debtCapacity(30000, 20000, 6000).toFixed(2)).toBe("4500.00");
    expect(debtCapacity(30000, 35000, 0).toFixed(2)).toBe("0.00");
  });
});


describe("presupuestos", () => {
  it("clasifica consumo contra el umbral", () => {
    expect(budgetLine(5000, 3000, 80).status).toBe("ok");
    expect(budgetLine(5000, 4000, 80).status).toBe("warning");
    expect(budgetLine(5000, 5000.01, 80).status).toBe("over");
    expect(budgetLine(5000, 5000, 80).remaining.toFixed(2)).toBe("0.00");
  });
  it("reembolsos netos negativos no generan consumo negativo", () => {
    const l = budgetLine(1000, -200, 80);
    expect(l.spent.toFixed(2)).toBe("0.00");
    expect(l.remaining.toFixed(2)).toBe("1000.00");
  });
  it("proyecta el gasto al cierre", () => {
    expect(projectedSpend(3000, 10, 30).toFixed(2)).toBe("9000.00");
    expect(projectedSpend(3000, 0, 30).toFixed(2)).toBe("3000.00");
  });
});
