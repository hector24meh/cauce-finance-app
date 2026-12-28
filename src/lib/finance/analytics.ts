import { diffDays } from "@/lib/dates";
import { normalizeDescription } from "@/lib/text";
import { Decimal, type MoneyInput, toDecimal } from "@/lib/money";

/**
 * Analítica estadística explicable (sin modelos opacos ni APIs externas).
 * Los cálculos estadísticos usan number (no son montos persistidos); los montos que se
 * muestran se redondean al final.
 */

// ───────────── Regresión lineal y tendencia ─────────────

export interface Regression {
  slope: number;
  intercept: number;
  r2: number;
  predict: (x: number) => number;
}

export function linearRegression(ys: number[]): Regression {
  const n = ys.length;
  if (n === 0) return { slope: 0, intercept: 0, r2: 0, predict: () => 0 };
  if (n === 1) return { slope: 0, intercept: ys[0], r2: 0, predict: () => ys[0] };
  const xMean = (n - 1) / 2;
  const yMean = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  ys.forEach((y, x) => {
    sxy += (x - xMean) * (y - yMean);
    sxx += (x - xMean) ** 2;
    syy += (y - yMean) ** 2;
  });
  const slope = sxx === 0 ? 0 : sxy / sxx;
  const intercept = yMean - slope * xMean;
  const r2 = syy === 0 ? 1 : (sxy * sxy) / (sxx * syy);
  return { slope, intercept, r2, predict: (x) => intercept + slope * x };
}

export type TrendDirection = "up" | "down" | "flat";

/** Tendencia: pendiente mensual relativa al promedio; "flat" si |cambio| < 1.5 % mensual o ajuste pobre. */
export function trendOf(ys: number[]): { direction: TrendDirection; monthlyChangePct: number; r2: number } {
  const reg = linearRegression(ys);
  const mean = ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : 0;
  const pct = mean === 0 ? 0 : (reg.slope / Math.abs(mean)) * 100;
  const direction: TrendDirection = Math.abs(pct) < 1.5 || reg.r2 < 0.15 ? "flat" : pct > 0 ? "up" : "down";
  return { direction, monthlyChangePct: pct, r2: reg.r2 };
}

// ───────────── Estadística robusta ─────────────

export function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function mad(values: number[]): number {
  const m = median(values);
  return median(values.map((v) => Math.abs(v - m)));
}

export function coefficientOfVariation(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  if (mean === 0) return 0;
  const variance = values.reduce((a, v) => a + (v - mean) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance) / Math.abs(mean);
}

// ───────────── Estacionalidad ─────────────

/**
 * Índice estacional por mes calendario: promedio de ese mes / promedio general.
 * 1.20 = ese mes se gasta 20 % más que un mes típico. Requiere ≥ 12 meses de datos.
 */
export function seasonalityIndex(series: { month: string; value: number }[]): { month: number; index: number; samples: number }[] | null {
  if (series.length < 12) return null;
  const overall = series.reduce((a, s) => a + s.value, 0) / series.length;
  if (overall === 0) return null;
  const byMonth = new Map<number, number[]>();
  for (const s of series) {
    const m = Number(s.month.slice(5, 7));
    byMonth.set(m, [...(byMonth.get(m) ?? []), s.value]);
  }
  return Array.from({ length: 12 }, (_, i) => {
    const vals = byMonth.get(i + 1) ?? [];
    const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : overall;
    return { month: i + 1, index: avg / overall, samples: vals.length };
  });
}

// ───────────── Gastos recurrentes y suscripciones ─────────────

export interface SimpleTx {
  id: string;
  date: Date;
  description: string;
  amount: MoneyInput;
  categoryId: string | null;
  categoryName?: string | null;
  /** Categoría esencial (vivienda, servicios…): nunca se clasifica como suscripción. */
  essential?: boolean;
}

const PATTERNS: { label: string; frequency: "WEEKLY" | "BIWEEKLY" | "SEMIMONTHLY" | "MONTHLY" | "BIMONTHLY" | "QUARTERLY" | "ANNUAL"; days: number; tolerance: number; perMonth: number }[] = [
  { label: "Semanal", frequency: "WEEKLY", days: 7, tolerance: 1.5, perMonth: 52 / 12 },
  { label: "Catorcenal", frequency: "BIWEEKLY", days: 14, tolerance: 2, perMonth: 26 / 12 },
  { label: "Quincenal", frequency: "SEMIMONTHLY", days: 15.2, tolerance: 2.5, perMonth: 2 },
  { label: "Mensual", frequency: "MONTHLY", days: 30.4, tolerance: 4, perMonth: 1 },
  { label: "Bimestral", frequency: "BIMONTHLY", days: 60.9, tolerance: 7, perMonth: 0.5 },
  { label: "Trimestral", frequency: "QUARTERLY", days: 91.3, tolerance: 10, perMonth: 1 / 3 },
  { label: "Anual", frequency: "ANNUAL", days: 365, tolerance: 20, perMonth: 1 / 12 },
];

export interface RecurringPattern {
  key: string;
  label: string;
  categoryName: string | null;
  frequency: (typeof PATTERNS)[number]["frequency"];
  frequencyLabel: string;
  occurrences: number;
  averageAmount: Decimal;
  monthlyCost: Decimal;
  amountVariation: number;
  lastDate: Date;
  nextExpected: Date;
  isSubscription: boolean;
  /** Explicación legible de por qué se detectó. */
  reason: string;
}

/** Clave de agrupación: descripción normalizada sin números ni sufijos de sucursal. */
export function merchantKey(description: string): string {
  return normalizeDescription(description).split(" ").filter((t) => t.length > 1 && !/^(suc|sucursal|mx|sa|de|cv)$/.test(t)).slice(0, 3).join(" ");
}

/**
 * Detecta cargos recurrentes: ≥ 3 ocurrencias del mismo comercio con intervalo mediano que
 * coincide con un patrón (± tolerancia), ≥ 70 % de intervalos dentro de la tolerancia y
 * variación del monto ≤ 15 %. Es suscripción si la categoría es "Suscripciones", o si el monto es
 * casi fijo (≤ 3 %), mensual o anual, menor a $1,500 y de una categoría no esencial.
 */
export function detectRecurring(transactions: SimpleTx[], today: Date): RecurringPattern[] {
  const groups = new Map<string, SimpleTx[]>();
  for (const t of transactions) {
    const key = merchantKey(t.description);
    if (!key) continue;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  const out: RecurringPattern[] = [];
  for (const [key, list] of groups) {
    if (list.length < 3) continue;
    const sorted = [...list].sort((a, b) => a.date.getTime() - b.date.getTime());
    const intervals = sorted.slice(1).map((t, i) => diffDays(sorted[i].date, t.date));
    const med = median(intervals);
    const pattern = PATTERNS.find((p) => Math.abs(med - p.days) <= p.tolerance);
    if (!pattern) continue;
    const regular = intervals.filter((iv) => Math.abs(iv - pattern.days) <= pattern.tolerance * 1.5).length / intervals.length;
    if (regular < 0.7) continue;
    const amounts = sorted.map((t) => toDecimal(t.amount).toNumber());
    const cv = coefficientOfVariation(amounts);
    if (cv > 0.15) continue;
    const last = sorted[sorted.length - 1];
    // Un patrón que dejó de ocurrir hace más de 2 periodos ya no es recurrente activo.
    if (diffDays(last.date, today) > pattern.days * 2 + pattern.tolerance) continue;
    const avg = amounts.reduce((a, b) => a + b, 0) / amounts.length;
    const category = sorted.find((t) => t.categoryName)?.categoryName ?? null;
    const essential = sorted.some((t) => t.essential);
    const isSubscription =
      category === "Suscripciones" || (!essential && cv <= 0.03 && avg < 1500 && (pattern.frequency === "MONTHLY" || pattern.frequency === "ANNUAL"));
    out.push({
      key,
      label: last.description,
      categoryName: category,
      frequency: pattern.frequency,
      frequencyLabel: pattern.label,
      occurrences: sorted.length,
      averageAmount: new Decimal(avg).toDecimalPlaces(2),
      monthlyCost: new Decimal(avg * pattern.perMonth).toDecimalPlaces(2),
      amountVariation: cv,
      lastDate: last.date,
      nextExpected: new Date(last.date.getTime() + Math.round(pattern.days) * 86_400_000),
      isSubscription,
      reason: `${sorted.length} cargos, cada ~${Math.round(med)} días, variación de monto ${(cv * 100).toFixed(1)} %`,
    });
  }
  return out.sort((a, b) => b.monthlyCost.comparedTo(a.monthlyCost));
}

// ───────────── Gastos atípicos ─────────────

export interface Outlier {
  id: string;
  date: Date;
  description: string;
  amount: Decimal;
  categoryName: string | null;
  score: number;
  typical: Decimal;
  reason: string;
}

/**
 * Atípico si su z-score robusto (0.6745·(x − mediana)/MAD) supera 3.5 frente a su línea base y,
 * además, es al menos el doble de la mediana. La línea base es el propio comercio cuando éste
 * tiene ≥ 4 cargos (así un recibo de luz de verano se compara contra otros recibos de luz) y la
 * categoría en caso contrario (≥ 6 movimientos). Si MAD = 0 se usa la desviación media.
 */
export function detectOutliers(transactions: SimpleTx[], options: { minSamples?: number; threshold?: number } = {}): Outlier[] {
  const { minSamples = 6, threshold = 3.5 } = options;
  const byCategory = new Map<string, SimpleTx[]>();
  for (const t of transactions) byCategory.set(t.categoryId ?? "none", [...(byCategory.get(t.categoryId ?? "none") ?? []), t]);
  const byMerchant = new Map<string, SimpleTx[]>();
  for (const t of transactions) {
    const k = merchantKey(t.description);
    if (k) byMerchant.set(k, [...(byMerchant.get(k) ?? []), t]);
  }
  const stats = (list: SimpleTx[]) => {
    const values = list.map((t) => toDecimal(t.amount).toNumber());
    const med = median(values);
    let spread = mad(values);
    if (spread === 0) spread = values.reduce((acc, v) => acc + Math.abs(v - med), 0) / values.length / 1.4826;
    return { med, spread };
  };
  const categoryStats = new Map<string, { med: number; spread: number } | null>();
  for (const [key, list] of byCategory) categoryStats.set(key, list.length >= minSamples ? stats(list) : null);
  const merchantStats = new Map<string, { med: number; spread: number }>();
  for (const [key, list] of byMerchant) if (list.length >= 4) merchantStats.set(key, stats(list));

  const out: Outlier[] = [];
  for (const t of transactions) {
    const merchant = merchantStats.get(merchantKey(t.description));
    const base = merchant ?? categoryStats.get(t.categoryId ?? "none");
    if (!base || base.spread === 0 || base.med <= 0) continue;
    const x = toDecimal(t.amount).toNumber();
    const score = (0.6745 * (x - base.med)) / base.spread;
    if (score > threshold && x >= base.med * 2) {
      out.push({
        id: t.id,
        date: t.date,
        description: t.description,
        amount: toDecimal(t.amount),
        categoryName: t.categoryName ?? null,
        score,
        typical: new Decimal(base.med).toDecimalPlaces(2),
        reason: `${(x / base.med).toFixed(1)}× el gasto típico ${merchant ? "de este comercio" : "de la categoría"} (mediana $${base.med.toFixed(2)})`,
      });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

// ───────────── Concentración ─────────────

/**
 * Índice Herfindahl-Hirschman sobre participaciones (0–10,000). < 1,500 diversificado,
 * 1,500–2,500 moderado, > 2,500 concentrado (umbrales estándar).
 */
export function concentration(values: number[]): { hhi: number; top3Share: number; level: "low" | "moderate" | "high" } {
  const total = values.reduce((a, b) => a + Math.max(b, 0), 0);
  if (total === 0) return { hhi: 0, top3Share: 0, level: "low" };
  const shares = values.map((v) => (Math.max(v, 0) / total) * 100).sort((a, b) => b - a);
  const hhi = shares.reduce((a, s) => a + s * s, 0);
  const top3Share = shares.slice(0, 3).reduce((a, b) => a + b, 0);
  return { hhi, top3Share, level: hhi < 1500 ? "low" : hhi <= 2500 ? "moderate" : "high" };
}

// ───────────── Crecimiento por categoría ─────────────

export interface CategoryGrowth {
  categoryId: string;
  recentAverage: number;
  previousAverage: number;
  changePct: number | null;
}

/** Compara el promedio de los últimos `window` meses contra los `window` anteriores. */
export function categoryGrowth(series: Map<string, number[]>, window = 3): CategoryGrowth[] {
  const out: CategoryGrowth[] = [];
  for (const [categoryId, values] of series) {
    if (values.length < window * 2) continue;
    const recent = values.slice(-window);
    const previous = values.slice(-window * 2, -window);
    const ra = recent.reduce((a, b) => a + b, 0) / window;
    const pa = previous.reduce((a, b) => a + b, 0) / window;
    out.push({ categoryId, recentAverage: ra, previousAverage: pa, changePct: pa === 0 ? null : ((ra - pa) / pa) * 100 });
  }
  return out.sort((a, b) => (b.changePct ?? -Infinity) - (a.changePct ?? -Infinity));
}
