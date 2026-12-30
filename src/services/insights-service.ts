import "server-only";
import { db } from "@/lib/db";
import { addDays, addMonths, daysInMonth, diffDays, endOfMonth, parseISODate, startOfMonth } from "@/lib/dates";
import { formatDate, formatMoney } from "@/lib/format";
import { Decimal, toDecimal, ZERO } from "@/lib/money";
import { expenseByCategoryMonth } from "@/repositories/ledger-repository";
import { currentMonthBudgetStatus } from "@/services/budget-service";
import type { SpendingPower } from "@/services/spending-service";

export interface Insight {
  key: string;
  tone: "positive" | "info" | "warning" | "critical";
  text: string;
  href?: string;
  action?: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Mensajes accionables calculados con los datos del usuario. Cada uno explica de dónde sale la cifra
 * y se omite si no hay datos suficientes. Máximo 4, del más urgente al menos.
 */
export async function getInsights(userId: string, today: Date, power: SpendingPower): Promise<Insight[]> {
  const out: Insight[] = [];
  const free = toDecimal(power.free);
  const next = parseISODate(power.cycle.nextPayday);
  const payLabel = power.cycle.source === "month_end" ? "fin de mes" : "tu próxima nómina";

  // 1. Liquidez: los compromisos superan lo disponible.
  if (power.hasAccounts && free.isNegative()) {
    out.push({
      key: "liquidity",
      tone: "critical",
      text: `Tus pagos antes de ${payLabel} (${formatMoney(power.committed)}) superan tu dinero disponible por ${formatMoney(free.abs())}. Revisa qué pagos puedes mover o de qué cuenta de ahorro cubrirlos.`,
      href: "/flujo",
      action: "Ver flujo",
    });
  }

  // 2. Compromisos de los próximos 7 días.
  const weekEnd = addDays(today, 7);
  const week = power.commitments.filter((c) => parseISODate(c.date) <= weekEnd);
  if (week.length) {
    const total = week.reduce((a, c) => a.plus(c.amount), ZERO);
    out.push({
      key: "week",
      tone: "info",
      text: `Tienes ${formatMoney(total)} comprometidos en ${plural(week.length, "pago", "pagos")} durante los próximos 7 días.`,
    });
  }

  // 3. Proyección al día de pago con el ritmo de gasto variable.
  if (power.projectedAtPayday && power.pace && Number(power.pace) > 0 && !free.isNegative()) {
    const projected = toDecimal(power.projectedAtPayday);
    out.push({
      key: "projection",
      tone: projected.isNegative() ? "warning" : "positive",
      text: projected.isNegative()
        ? `A tu ritmo actual de gasto variable (${formatMoney(power.pace)} al día) te faltarían ${formatMoney(projected.abs())} para llegar a ${payLabel} del ${formatDate(next)}.`
        : `Si mantienes tu ritmo actual (${formatMoney(power.pace)} al día), llegarías a ${payLabel} del ${formatDate(next)} con ${formatMoney(projected)} libres.`,
    });
  }

  // 4. Presupuestos del mes.
  const budget = await currentMonthBudgetStatus(userId, today.getUTCFullYear(), today.getUTCMonth() + 1, today);
  if (budget && budget.items.length) {
    const left = diffDays(today, endOfMonth(today));
    const over = budget.items.filter((i) => i.status === "over");
    const warning = budget.items.filter((i) => i.status === "warning");
    if (over.length) {
      const worst = over[0];
      out.push({
        key: "budget-over",
        tone: "warning",
        text:
          over.length === 1
            ? `Superaste tu presupuesto de ${worst.category.name} por ${formatMoney(worst.remaining.abs())}.`
            : `Superaste ${over.length} presupuestos este mes; el mayor exceso es ${worst.category.name} (${formatMoney(worst.remaining.abs())}).`,
        href: "/presupuestos",
        action: "Ajustar",
      });
    } else if (warning.length) {
      const w = warning[0];
      out.push({
        key: "budget-warning",
        tone: "warning",
        text: `Has utilizado el ${w.usedPct.toFixed(0)} % de tu presupuesto de ${w.category.name} y ${left === 0 ? "hoy cierra el mes" : `faltan ${plural(left, "día", "días")} para cerrar el mes`}.`,
        href: "/presupuestos",
        action: "Ver",
      });
    }
  }

  // 5. Categoría que crece: lo que va del mes vs. el promedio de los 3 meses previos al mismo día.
  const day = today.getUTCDate();
  if (day >= 7) {
    const monthStart = startOfMonth(today);
    const histFrom = startOfMonth(addMonths(monthStart, -3));
    const [current, history, cats] = await Promise.all([
      expenseByCategoryMonth(userId, { from: monthStart, to: today }),
      expenseByCategoryMonth(userId, { from: histFrom, to: addDays(monthStart, -1) }),
      db.category.findMany({ where: { userId, kind: "EXPENSE" }, select: { id: true, name: true } }),
    ]);
    const months = new Set(history.map((h) => h.month)).size;
    if (months >= 2) {
      const share = day / daysInMonth(today.getUTCFullYear(), today.getUTCMonth() + 1);
      const avg = new Map<string, Decimal>();
      for (const h of history) if (h.categoryId) avg.set(h.categoryId, (avg.get(h.categoryId) ?? ZERO).plus(h.total));
      let best: { name: string; now: Decimal; pct: Decimal } | null = null;
      for (const c of current) {
        if (!c.categoryId) continue;
        const expected = (avg.get(c.categoryId) ?? ZERO).dividedBy(months).times(share);
        if (expected.lte(0)) continue;
        const now = toDecimal(c.total);
        const pct = now.minus(expected).dividedBy(expected).times(100);
        if (pct.gte(30) && now.minus(expected).gte(500) && (!best || pct.greaterThan(best.pct))) {
          best = { name: cats.find((x) => x.id === c.categoryId)?.name ?? "una categoría", now, pct };
        }
      }
      if (best) {
        out.push({
          key: "growth",
          tone: "info",
          text: `En ${best.name} llevas ${formatMoney(best.now)} este mes, ${best.pct.toFixed(0)} % más que tu promedio a estas alturas del mes.`,
          href: "/analisis",
          action: "Analizar",
        });
      }
    }
  }

  const order = { critical: 0, warning: 1, info: 2, positive: 3 } as const;
  return out.sort((a, b) => order[a.tone] - order[b.tone]).slice(0, 4);
}
