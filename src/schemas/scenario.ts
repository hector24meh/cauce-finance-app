import { z } from "zod";

const pct = z.number().min(-100).max(300);
const amount = z.number().min(0).max(10_000_000);

export const assumptionsSchema = z.object({
  incomeChangePct: pct,
  expenseChangePct: pct,
  inflationPct: z.number().min(-10).max(100),
  extraMonthlyIncome: amount,
  extraMonthlyExpense: amount,
});

export const cashflowScenarioSchema = z.object({
  name: z.string().trim().min(2).max(80),
  kind: z.literal("CASHFLOW"),
  assumptions: z.object({ optimistic: assumptionsSchema, base: assumptionsSchema, pessimistic: assumptionsSchema }),
});

export const simulationScenarioSchema = z.object({
  name: z.string().trim().min(2).max(80),
  kind: z.literal("SIMULATION"),
  assumptions: z.record(z.string().max(40), z.union([z.number(), z.string().max(40), z.boolean()])),
});

export const scenarioSchema = z.discriminatedUnion("kind", [cashflowScenarioSchema, simulationScenarioSchema]);
export type ScenarioInput = z.infer<typeof scenarioSchema>;
