import { Decimal, type MoneyInput, percentOf, safeDivide, toDecimal, ZERO } from "@/lib/money";

/**
 * Fórmulas fundamentales (ver docs/FORMULAS.md). Todas devuelven null cuando
 * el denominador es cero, para que la UI muestre "—" en lugar de valores engañosos.
 */

/** Patrimonio neto = activos totales − pasivos totales. */
export function netWorth(totalAssets: MoneyInput, totalLiabilities: MoneyInput): Decimal {
  return toDecimal(totalAssets).minus(toDecimal(totalLiabilities));
}

/** Balance mensual = ingresos − gastos. */
export function monthlyBalance(income: MoneyInput, expense: MoneyInput): Decimal {
  return toDecimal(income).minus(toDecimal(expense));
}

/** Tasa de ahorro = (ingresos − gastos) / ingresos × 100. */
export function savingsRate(income: MoneyInput, expense: MoneyInput): Decimal | null {
  return percentOf(monthlyBalance(income, expense), income);
}

/** Relación de servicio de deuda = pagos de deuda del periodo / ingresos × 100. */
export function debtServiceRatio(debtPayments: MoneyInput, income: MoneyInput): Decimal | null {
  return percentOf(debtPayments, income);
}

/** Utilización de crédito = saldo utilizado / límite × 100. */
export function creditUtilizationRatio(used: MoneyInput, limit: MoneyInput): Decimal | null {
  return percentOf(used, limit);
}

/** Cobertura de emergencia (meses) = fondo de emergencia / gastos esenciales mensuales. */
export function emergencyCoverageMonths(emergencyFund: MoneyInput, essentialMonthlyExpense: MoneyInput): Decimal | null {
  return safeDivide(emergencyFund, essentialMonthlyExpense);
}

/** Endeudamiento = pasivos / activos × 100. */
export function leverageRatio(totalLiabilities: MoneyInput, totalAssets: MoneyInput): Decimal | null {
  return percentOf(totalLiabilities, totalAssets);
}

/** Liquidez (meses) = activos líquidos / gasto mensual promedio. */
export function liquidityMonths(liquidAssets: MoneyInput, averageMonthlyExpense: MoneyInput): Decimal | null {
  return safeDivide(liquidAssets, averageMonthlyExpense);
}

/**
 * Capacidad de endeudamiento mensual adicional: el menor entre
 *  a) lo que permite un tope de servicio de deuda (por defecto 35 % del ingreso), y
 *  b) el flujo libre promedio (ingreso − gasto) — no se debe comprometer más de lo que sobra.
 */
export function debtCapacity(
  averageIncome: MoneyInput,
  averageExpense: MoneyInput,
  currentDebtPayments: MoneyInput,
  maxDebtServicePct = 35,
): Decimal {
  const income = toDecimal(averageIncome);
  const byRatio = income.times(maxDebtServicePct).dividedBy(100).minus(toDecimal(currentDebtPayments));
  const byCashflow = income.minus(toDecimal(averageExpense));
  return Decimal.max(Decimal.min(byRatio, byCashflow), ZERO).toDecimalPlaces(2);
}

/** Capacidad de ahorro = ingreso promedio − gasto esencial promedio − pagos de deuda. */
export function savingsCapacity(
  averageIncome: MoneyInput,
  essentialExpense: MoneyInput,
  debtPayments: MoneyInput,
): Decimal {
  return toDecimal(averageIncome).minus(toDecimal(essentialExpense)).minus(toDecimal(debtPayments));
}
