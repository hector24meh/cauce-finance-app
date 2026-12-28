import { createHash } from "node:crypto";
import { diffDays } from "@/lib/dates";
import { type MoneyInput, roundMoney } from "@/lib/money";
import { normalizeDescription } from "@/lib/text";

export { normalizeDescription };

/**
 * Detección de duplicados explicable: mismo monto exacto, misma cuenta, fecha a ±3 días
 * y descripción similar (Jaccard de tokens ≥ 0.5, o una contenida en la otra).
 */

export function fingerprint(date: string, amount: MoneyInput, description: string): string {
  return createHash("sha256")
    .update(`${date}|${roundMoney(amount).toFixed(2)}|${normalizeDescription(description)}`)
    .digest("hex");
}

export function descriptionSimilarity(a: string, b: string): number {
  const na = normalizeDescription(a);
  const nb = normalizeDescription(b);
  if (!na || !nb) return 0;
  if (na === nb || na.includes(nb) || nb.includes(na)) return 1;
  const ta = new Set(na.split(" "));
  const tb = new Set(nb.split(" "));
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / (ta.size + tb.size - inter);
}

export interface DuplicateCandidate {
  date: Date;
  amount: MoneyInput;
  accountId: string;
  description: string;
}

export function isLikelyDuplicate(a: DuplicateCandidate, b: DuplicateCandidate, windowDays = 3): boolean {
  if (a.accountId !== b.accountId) return false;
  if (!roundMoney(a.amount).abs().equals(roundMoney(b.amount).abs())) return false;
  if (Math.abs(diffDays(a.date, b.date)) > windowDays) return false;
  return descriptionSimilarity(a.description, b.description) >= 0.5;
}
