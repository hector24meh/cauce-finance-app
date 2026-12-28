import { toISODate } from "@/lib/dates";
import { moneyToString } from "@/lib/money";
import type { AccountWithBalance } from "@/services/account-service";

/** Objetos planos serializables para Client Components (dinero como string). */

export interface AccountDTO {
  id: string;
  name: string;
  institution: string | null;
  type: AccountWithBalance["type"];
  color: string;
  debitLastFour: string | null;
  status: "ACTIVE" | "ARCHIVED";
  openedOn: string;
  initialBalance: string;
  balance: string;
  projectedBalance: string;
  creditCard: null | {
    creditLimit: string;
    available: string;
    utilization: string | null;
    statementDay: number;
    paymentDueDays: number;
    annualInterestRate: string;
    lastFour: string | null;
  };
}

export function toAccountDTO(a: AccountWithBalance): AccountDTO {
  return {
    id: a.id,
    name: a.name,
    institution: a.institution,
    type: a.type,
    color: a.color,
    debitLastFour: a.debitLastFour,
    status: a.status,
    openedOn: toISODate(a.openedOn),
    initialBalance: moneyToString(a.initialBalance),
    balance: moneyToString(a.balance),
    projectedBalance: moneyToString(a.projectedBalance),
    creditCard: a.creditCard
      ? {
          creditLimit: moneyToString(a.creditCard.creditLimit),
          available: moneyToString(a.creditCard.available),
          utilization: a.creditCard.utilization?.toFixed(1) ?? null,
          statementDay: a.creditCard.statementDay,
          paymentDueDays: a.creditCard.paymentDueDays,
          annualInterestRate: a.creditCard.annualInterestRate.toFixed(2),
          lastFour: a.creditCard.lastFour,
        }
      : null,
  };
}

export interface CategoryOptionDTO {
  id: string;
  name: string;
  kind: "INCOME" | "EXPENSE";
  color: string;
  subcategories: { id: string; name: string }[];
}

export interface GoalOptionDTO {
  id: string;
  name: string;
  accountId: string | null;
}
