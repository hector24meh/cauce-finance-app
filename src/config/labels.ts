/** Etiquetas en español de los enums del dominio (única fuente para la UI). */

export const ACCOUNT_TYPE_LABEL = {
  CHECKING: "Cuenta bancaria",
  CASH: "Efectivo",
  SAVINGS: "Cuenta de ahorro",
  INVESTMENT: "Inversión",
  CREDIT_CARD: "Tarjeta de crédito",
  DIGITAL: "Cuenta digital",
} as const;

export const TRANSACTION_TYPE_LABEL = {
  INCOME: "Ingreso",
  EXPENSE: "Egreso",
  TRANSFER: "Transferencia",
  CARD_PAYMENT: "Pago de tarjeta",
  GOAL_CONTRIBUTION: "Aportación a meta",
  DEBT_PAYMENT: "Abono a deuda",
  ADJUSTMENT: "Ajuste de saldo",
  REFUND: "Reembolso",
} as const;

export const TRANSACTION_STATUS_LABEL = { PENDING: "Pendiente", CLEARED: "Confirmada", VOID: "Anulada" } as const;

export const PAYMENT_METHOD_LABEL = {
  CASH: "Efectivo",
  DEBIT_CARD: "Tarjeta de débito",
  CREDIT_CARD: "Tarjeta de crédito",
  TRANSFER: "Transferencia / SPEI",
  DIRECT_DEBIT: "Domiciliación",
  CHECK: "Cheque",
  OTHER: "Otro",
} as const;

export const FREQUENCY_LABEL = {
  WEEKLY: "Semanal",
  BIWEEKLY: "Catorcenal",
  SEMIMONTHLY: "Quincenal (15 y fin de mes)",
  MONTHLY: "Mensual",
  BIMONTHLY: "Bimestral",
  QUARTERLY: "Trimestral",
  ANNUAL: "Anual",
} as const;

export const PAYMENT_FREQUENCY_LABEL = { WEEKLY: "Semanal", BIWEEKLY: "Catorcenal", MONTHLY: "Mensual" } as const;

export const DEBT_KIND_LABEL = {
  AUTO: "Crédito automotriz",
  PERSONAL: "Crédito personal",
  MORTGAGE: "Crédito hipotecario",
  BANK_LOAN: "Préstamo bancario",
  PERSONAL_DEBT: "Deuda personal",
  FINANCING: "Financiamiento",
} as const;

export const GOAL_KIND_LABEL = {
  HOME_DOWN_PAYMENT: "Enganche de vivienda",
  CAR: "Automóvil",
  EMERGENCY_FUND: "Fondo de emergencia",
  TRAVEL: "Viaje",
  INVESTMENT: "Fondo de inversión",
  RETIREMENT: "Retiro",
  OTHER: "Otra",
} as const;

export const PRIORITY_LABEL = { HIGH: "Alta", MEDIUM: "Media", LOW: "Baja" } as const;

export const NOTIFICATION_TYPE_LABEL = {
  UPCOMING_PAYMENT: "Próximos pagos recurrentes",
  UPCOMING_INCOME: "Próximos ingresos (nómina)",
  BUDGET_EXCEEDED: "Presupuesto excedido",
  BUDGET_THRESHOLD: "Presupuesto cerca del límite",
  CARD_DUE: "Vencimiento de tarjetas",
  LOAN_PAYMENT: "Pagos de préstamos",
  GOAL_ACHIEVED: "Metas alcanzadas",
  UNUSUAL_EXPENSE: "Gastos inusuales",
  LOW_BALANCE_PROJECTED: "Saldo insuficiente proyectado",
} as const;

export const GOAL_STATUS = {
  achieved: { label: "Lograda", className: "text-positive" },
  on_track: { label: "En camino", className: "text-positive" },
  behind: { label: "Atrasada", className: "text-warning" },
  overdue: { label: "Vencida", className: "text-negative" },
} as const;
