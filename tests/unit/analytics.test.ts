import { describe, expect, it } from "vitest";
import { addDays, parseISODate as d } from "@/lib/dates";
import { concentration, detectOutliers, detectRecurring, linearRegression, median, seasonalityIndex, trendOf } from "@/lib/finance/analytics";
import { forecastCashflow, monthsToTarget, projectSavings, SCENARIO_PRESETS } from "@/lib/finance/forecast";
import { computeHealthScore, DEFAULT_SCORE_CONFIG, mergeScoreConfig, scaleComponent } from "@/lib/finance/health-score";

describe("estadística", () => {
  it("regresión lineal exacta en datos lineales", () => {
    const r = linearRegression([10, 12, 14, 16]);
    expect(r.slope).toBeCloseTo(2);
    expect(r.intercept).toBeCloseTo(10);
    expect(r.r2).toBeCloseTo(1);
    expect(trendOf([10, 12, 14, 16]).direction).toBe("up");
    expect(trendOf([100, 101, 99, 100]).direction).toBe("flat");
    expect(linearRegression([]).slope).toBe(0);
  });

  it("mediana con número par e impar", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });

  it("índice estacional requiere 12 meses", () => {
    expect(seasonalityIndex([{ month: "2026-01", value: 1 }])).toBeNull();
    const series = Array.from({ length: 12 }, (_, i) => ({ month: `2025-${String(i + 1).padStart(2, "0")}`, value: i === 11 ? 200 : 100 }));
    const idx = seasonalityIndex(series)!;
    expect(idx[11].index).toBeGreaterThan(1.8);
    expect(idx[0].index).toBeLessThan(1);
  });

  it("concentración HHI", () => {
    expect(concentration([100]).level).toBe("high");
    expect(concentration(Array(10).fill(10)).level).toBe("low");
    expect(concentration([]).hhi).toBe(0);
  });
});

describe("detección de recurrentes y atípicos", () => {
  const start = d("2026-01-05");
  const monthly = Array.from({ length: 6 }, (_, i) => ({ id: `n${i}`, date: addDays(start, i * 30), description: `NETFLIX.COM ${1000 + i}`, amount: "299.00", categoryId: "subs", categoryName: "Suscripciones" }));
  const noise = Array.from({ length: 8 }, (_, i) => ({ id: `w${i}`, date: addDays(start, i * 9 + (i % 3)), description: "Walmart", amount: String(800 + i * 137), categoryId: "food", categoryName: "Alimentación" }));

  it("detecta suscripción mensual y descarta montos irregulares", () => {
    const found = detectRecurring([...monthly, ...noise], d("2026-06-10"));
    expect(found).toHaveLength(1);
    expect(found[0].frequency).toBe("MONTHLY");
    expect(found[0].isSubscription).toBe(true);
    expect(found[0].monthlyCost.toFixed(2)).toBe("299.00");
  });

  it("deja de considerar recurrente un cargo que ya no ocurre", () => {
    expect(detectRecurring(monthly, d("2026-12-01"))).toHaveLength(0);
  });

  it("marca gastos atípicos con z-score robusto", () => {
    const food = Array.from({ length: 10 }, (_, i) => ({ id: `f${i}`, date: addDays(start, i), description: "Súper", amount: String(900 + (i % 4) * 50), categoryId: "food", categoryName: "Alimentación" }));
    const out = detectOutliers([...food, { id: "big", date: start, description: "Banquete", amount: "6500", categoryId: "food", categoryName: "Alimentación" }]);
    expect(out.map((o) => o.id)).toEqual(["big"]);
    expect(detectOutliers(food.slice(0, 4))).toHaveLength(0); // muestra insuficiente
  });
});

describe("proyección de flujo", () => {
  const base = {
    start: d("2026-03-31"),
    horizonDays: 30,
    startingBalance: "10000",
    recurring: [
      { label: "Nómina", amount: "15000", kind: "income" as const, frequency: "SEMIMONTHLY" as const, startDate: d("2026-01-15") },
      { label: "Renta", amount: "7000", kind: "expense" as const, frequency: "MONTHLY" as const, startDate: d("2026-01-01") },
    ],
    variableMonthlyIncome: "0",
    variableMonthlyExpense: "0",
    events: [{ date: d("2026-04-20"), amount: "-4874.00", label: "Auto", kind: "loan" as const }],
    assumptions: { ...SCENARIO_PRESETS.base, inflationPct: 0 },
  };

  it("suma flujos discretos exactamente", () => {
    const r = forecastCashflow(base);
    // +15,000 (15 abr) + 15,000 (30 abr) − 7,000 (1 abr) − 4,874 (20 abr)
    expect(r.endingBalance.toFixed(2)).toBe("28126.00");
    expect(r.minBalance.toFixed(2)).toBe("3000.00");
    expect(r.minDate).toBe("2026-04-01");
    expect(r.firstNegativeDate).toBeNull();
  });

  it("escenario pesimista reduce el saldo y detecta saldo negativo", () => {
    const r = forecastCashflow({ ...base, startingBalance: "0", variableMonthlyExpense: "20000", assumptions: SCENARIO_PRESETS.pessimistic });
    expect(r.firstNegativeDate).not.toBeNull();
    const opt = forecastCashflow({ ...base, startingBalance: "0", variableMonthlyExpense: "20000", assumptions: SCENARIO_PRESETS.optimistic });
    expect(opt.endingBalance.greaterThan(r.endingBalance)).toBe(true);
  });

  it("proyección de ahorro y meses para un objetivo", () => {
    expect(projectSavings(1000, 3).map((v) => v.toFixed(2))).toEqual(["1000.00", "2000.00", "3000.00"]);
    expect(monthsToTarget(12000, 1000)).toBe(12);
    expect(monthsToTarget(12000, 0)).toBeNull();
    expect(monthsToTarget(100, 10, 0, 500)).toBe(0);
  });
});

describe("Financial Health Score", () => {
  it("escala componentes en ambos sentidos", () => {
    expect(scaleComponent(10, { bad: 0, good: 20 })).toBe(50);
    expect(scaleComponent(30, { bad: 0, good: 20 })).toBe(100);
    expect(scaleComponent(10, { bad: 45, good: 10 })).toBe(100);
    expect(scaleComponent(27.5, { bad: 45, good: 10 })).toBe(50);
  });

  it("re-normaliza pesos cuando faltan datos y explica factores", () => {
    const r = computeHealthScore({ savingsRate: 25, debtService: 40, liquidity: 2.5, emergencyFund: null });
    expect(r.missing).toContain("emergencyFund");
    expect(r.components.find((c) => c.key === "savingsRate")!.effectiveWeight).toBeCloseTo((20 / 55) * 100);
    // (100·20 + 14.3·20 + 100·15) / 55 ≈ 68.8
    expect(r.score).toBe(69);
    expect(r.positives.map((c) => c.key)).toContain("savingsRate");
    expect(r.negatives.map((c) => c.key)).toContain("debtService");
    expect(r.recommendations[0]).toContain("deudas");
  });

  it("no emite puntaje con datos insuficientes", () => {
    expect(computeHealthScore({ savingsRate: 10 }).score).toBeNull();
  });

  it("acepta configuración parcial válida e ignora valores inválidos", () => {
    const c = mergeScoreConfig({ savingsRate: { weight: 40, good: 30 }, debtService: { weight: -5 } });
    expect(c.savingsRate).toEqual({ weight: 40, bad: 0, good: 30 });
    expect(c.debtService.weight).toBe(DEFAULT_SCORE_CONFIG.debtService.weight);
  });
});
