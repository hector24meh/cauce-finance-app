/**
 * Financial Health Score (0–100). Indicador interno, transparente y configurable.
 * NO es una calificación crediticia ni sustituye un buró de crédito.
 *
 * Cada componente se puntúa de 0 a 100 con una interpolación lineal entre un umbral "malo" y
 * uno "bueno" (configurables). El puntaje final es el promedio ponderado de los componentes
 * con datos suficientes; los pesos se re-normalizan si falta alguno (y se explica).
 */

export type ScoreComponentKey = "savingsRate" | "debtService" | "liquidity" | "emergencyFund" | "budgetAdherence" | "incomeStability" | "netWorthTrend";

export interface ComponentConfig {
  weight: number;
  /** Valor en el que el componente vale 0. */
  bad: number;
  /** Valor en el que el componente vale 100. */
  good: number;
}

export type ScoreConfig = Record<ScoreComponentKey, ComponentConfig>;

export const DEFAULT_SCORE_CONFIG: ScoreConfig = {
  savingsRate: { weight: 20, bad: 0, good: 20 }, // % del ingreso
  debtService: { weight: 20, bad: 45, good: 10 }, // % del ingreso (menor es mejor)
  liquidity: { weight: 15, bad: 0.5, good: 2 }, // activos líquidos / obligaciones de corto plazo
  emergencyFund: { weight: 15, bad: 0, good: 6 }, // meses de gasto esencial
  budgetAdherence: { weight: 10, bad: 60, good: 100 }, // % del gasto presupuestado dentro del límite
  incomeStability: { weight: 10, bad: 50, good: 5 }, // coeficiente de variación del ingreso regular, % (menor es mejor)
  netWorthTrend: { weight: 10, bad: -10, good: 10 }, // cambio de patrimonio en 6 meses como % de 6 meses de ingreso
};

export const COMPONENT_META: Record<ScoreComponentKey, { label: string; unit: string; description: string }> = {
  savingsRate: { label: "Tasa de ahorro", unit: "%", description: "Promedio de (ingresos − gastos) / ingresos en los últimos 6 meses." },
  debtService: { label: "Servicio de deuda", unit: "%", description: "Pagos de préstamos (capital + interés) como % del ingreso." },
  liquidity: { label: "Liquidez", unit: "×", description: "Activos líquidos entre obligaciones de corto plazo (tarjetas + 1 mes de pagos de préstamos)." },
  emergencyFund: { label: "Fondo de emergencia", unit: "meses", description: "Fondo de emergencia entre el gasto esencial mensual promedio." },
  budgetAdherence: { label: "Cumplimiento presupuestal", unit: "%", description: "Proporción del gasto presupuestado que quedó dentro de su límite." },
  incomeStability: { label: "Estabilidad de ingresos", unit: "% CV", description: "Variación del ingreso regular mes a mes (sin extraordinarios)." },
  netWorthTrend: { label: "Evolución del patrimonio", unit: "%", description: "Cambio del patrimonio neto en 6 meses respecto a 6 meses de ingreso." },
};

export type ScoreInputs = Partial<Record<ScoreComponentKey, number | null>>;

export interface ComponentResult {
  key: ScoreComponentKey;
  label: string;
  value: number | null;
  unit: string;
  score: number | null;
  weight: number;
  effectiveWeight: number;
  description: string;
}

export interface ScoreResult {
  score: number | null;
  band: "excellent" | "good" | "fair" | "weak" | "insufficient";
  components: ComponentResult[];
  positives: ComponentResult[];
  negatives: ComponentResult[];
  recommendations: string[];
  missing: ScoreComponentKey[];
}

/** Interpola linealmente entre bad (0) y good (100), funcionando también cuando bad > good. */
export function scaleComponent(value: number, cfg: Pick<ComponentConfig, "bad" | "good">): number {
  if (cfg.good === cfg.bad) return value >= cfg.good ? 100 : 0;
  const t = (value - cfg.bad) / (cfg.good - cfg.bad);
  return Math.round(Math.min(Math.max(t, 0), 1) * 1000) / 10;
}

const RECOMMENDATIONS: Record<ScoreComponentKey, (v: number) => string> = {
  savingsRate: (v) => `Tu tasa de ahorro es ${v.toFixed(1)} %. Automatiza una transferencia a ahorro el día de pago y revisa las 3 categorías con más gasto para acercarte al 20 %.`,
  debtService: (v) => `Destinas ${v.toFixed(1)} % de tu ingreso a deudas. Evita nuevas mensualidades y considera abonos extraordinarios a la deuda de mayor tasa (método avalancha).`,
  liquidity: (v) => `Tus activos líquidos cubren ${v.toFixed(2)}× tus obligaciones de corto plazo. Liquida el saldo revolvente de tarjetas antes de nuevos gastos.`,
  emergencyFund: (v) => `Tu fondo de emergencia cubre ${v.toFixed(1)} meses de gastos esenciales. La meta recomendada es de 3 a 6 meses.`,
  budgetAdherence: (v) => `Sólo ${v.toFixed(0)} % de tu gasto presupuestado respetó su límite. Ajusta los límites a tu gasto real o reduce las categorías excedidas.`,
  incomeStability: (v) => `Tu ingreso varía ${v.toFixed(0)} % mes a mes. Con ingresos irregulares conviene un fondo de emergencia mayor y presupuestar con tu mes más bajo.`,
  netWorthTrend: (v) => `Tu patrimonio cambió ${v.toFixed(1)} % (respecto a 6 meses de ingreso). Prioriza reducir pasivos y mantener aportaciones constantes.`,
};

export function computeHealthScore(inputs: ScoreInputs, config: ScoreConfig = DEFAULT_SCORE_CONFIG): ScoreResult {
  const keys = Object.keys(config) as ScoreComponentKey[];
  const available = keys.filter((k) => inputs[k] !== null && inputs[k] !== undefined && Number.isFinite(inputs[k]));
  const totalWeight = available.reduce((a, k) => a + config[k].weight, 0);
  const components: ComponentResult[] = keys.map((k) => {
    const value = available.includes(k) ? (inputs[k] as number) : null;
    return {
      key: k,
      label: COMPONENT_META[k].label,
      unit: COMPONENT_META[k].unit,
      description: COMPONENT_META[k].description,
      value,
      score: value === null ? null : scaleComponent(value, config[k]),
      weight: config[k].weight,
      effectiveWeight: value === null || totalWeight === 0 ? 0 : (config[k].weight / totalWeight) * 100,
    };
  });
  const scored = components.filter((c) => c.score !== null);
  // Con menos de 3 componentes con datos el puntaje no es representativo.
  const score = scored.length < 3 || totalWeight === 0 ? null : Math.round(scored.reduce((a, c) => a + (c.score as number) * c.effectiveWeight, 0) / 100);
  const band = score === null ? "insufficient" : score >= 80 ? "excellent" : score >= 65 ? "good" : score >= 45 ? "fair" : "weak";
  const positives = scored.filter((c) => (c.score as number) >= 70).sort((a, b) => (b.score as number) - (a.score as number));
  const negatives = scored.filter((c) => (c.score as number) < 50).sort((a, b) => (a.score as number) - (b.score as number));
  const recommendations = [...negatives, ...scored.filter((c) => (c.score as number) >= 50 && (c.score as number) < 70)]
    .slice(0, 4)
    .map((c) => RECOMMENDATIONS[c.key](c.value as number));
  return { score, band, components, positives, negatives, recommendations, missing: keys.filter((k) => !available.includes(k)) };
}

export function mergeScoreConfig(partial: unknown): ScoreConfig {
  const result = structuredClone(DEFAULT_SCORE_CONFIG);
  if (!partial || typeof partial !== "object") return result;
  for (const key of Object.keys(result) as ScoreComponentKey[]) {
    const p = (partial as Record<string, Partial<ComponentConfig>>)[key];
    if (!p) continue;
    if (typeof p.weight === "number" && p.weight >= 0 && p.weight <= 100) result[key].weight = p.weight;
    if (typeof p.bad === "number" && Number.isFinite(p.bad)) result[key].bad = p.bad;
    if (typeof p.good === "number" && Number.isFinite(p.good)) result[key].good = p.good;
  }
  return result;
}
