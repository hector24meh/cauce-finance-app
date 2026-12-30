import { describe, expect, it } from "vitest";
import { detectCurrency, parseStatementLines, ScannedStatementError, UnsupportedStatementError } from "@/lib/statements";
import { inferYear, parseAmount } from "@/lib/statements/types";
import { bbvaDebitLines, nuCreditLines } from "../fixtures/statements";

describe("lectura de estados de cuenta", () => {
  it("Nu: resumen, movimientos, compras a meses y verificación contra los totales", () => {
    const s = parseStatementLines(nuCreditLines());
    expect(s).toMatchObject({ bank: "Nu", kind: "CREDIT_CARD", lastFour: "4321", periodStart: "2025-12-14", periodEnd: "2026-01-13", dueDate: "2026-01-26", holderName: "JUAN CARLOS RAMÍREZ SOTO" });
    expect(s.card).toMatchObject({ creditLimit: "20000.00", noInterestPayment: "1100.00", minimumPayment: "600.00", pendingInstallments: "3100.00", annualRate: "99.900", purchases: "500.00", payments: "2000.00" });
    expect(s.closingBalance).toBe("4200.00"); // 1,100 del periodo + 3,100 a meses
    expect(s.movements.map((m) => [m.date, m.kind, m.amount, m.direction, m.categoryHint])).toEqual([
      ["2025-12-15", "card_payment", "2000.00", "credit", null],
      ["2025-12-20", "purchase", "500.00", "debit", "Restaurante"],
      ["2025-12-22", "installment", "500.00", "debit", "Servicio"],
      ["2025-08-10", "installment", "100.00", "debit", "Servicio"], // compra de agosto: año anterior al corte
    ]);
    expect(s.installmentPlans).toEqual([
      { date: "2025-12-22", description: "Tienda A Meses", originalAmount: "3000.00", annualRate: "0.00", current: 1, of: 6, monthly: "500.00", remaining: "2500.00" },
      { date: "2025-08-10", description: "Electro A Meses", originalAmount: "1200.00", annualRate: "0.00", current: 6, of: 12, monthly: "100.00", remaining: "600.00" },
    ]);
    expect(s.warnings).toEqual([]);
  });

  it("BBVA: columnas de cargo y abono por posición, contraparte, nómina y totales", () => {
    const s = parseStatementLines(bbvaDebitLines());
    expect(s).toMatchObject({ bank: "BBVA", kind: "DEPOSIT", lastFour: "6789", periodStart: "2025-12-11", periodEnd: "2026-01-10", openingBalance: "10000.00", closingBalance: "12650.00", reported: { debits: "5850.00", credits: "8500.00", debitCount: 4, creditCount: 2 } });
    expect(s.movements.map((m) => [m.date, m.kind, m.direction, m.amount, m.description, m.counterpartyBank])).toEqual([
      ["2025-12-12", "payroll", "credit", "8000.00", "Nómina Empresa Ejemplo Sa De Cv", "BANORTE"],
      ["2025-12-13", "purchase", "debit", "350.00", "OXXO EJEMPLO MTY", null], // la fecha de la compra, no la de aplicación
      ["2025-12-16", "transfer_out", "debit", "3000.00", "Transferencia a Juan Carlos Ramirez Soto", "NU MEXICO"],
      ["2025-12-17", "transfer_out", "debit", "500.00", "Transferencia a Maria Lopez Perez", "SANTANDER"],
      ["2025-12-18", "transfer_in", "credit", "500.00", "Transferencia de Maria Lopez Perez", "SANTANDER"],
      ["2025-12-21", "cash_withdrawal", "debit", "2000.00", "Retiro de efectivo en cajero", null],
    ]);
    expect(s.movements[2].detail).toBe("ahorro");
    expect(s.warnings).toEqual([]);
  });

  it("avisa cuando lo leído no cuadra con el banco", () => {
    const lines = bbvaDebitLines().filter((l) => !l.text.startsWith("17/DIC"));
    expect(parseStatementLines(lines).warnings[0]).toMatch(/Se leyeron 3 cargos por 5350.00; el banco reporta 4 por 5850.00/);
  });

  it("rechaza formatos desconocidos y PDF escaneados (sin texto)", () => {
    const text = "Comisión Federal de Electricidad · Aviso recibo de luz · Periodo facturado noviembre a diciembre · Total a pagar $512.00";
    expect(() => parseStatementLines([{ page: 1, y: 1, items: [], text }])).toThrow(UnsupportedStatementError);
    expect(() => parseStatementLines([{ page: 1, y: 1, items: [], text: "  " }, { page: 2, y: 1, items: [], text: "1" }])).toThrow(ScannedStatementError);
  });

  it("identifica la moneda del estado de cuenta", () => {
    expect(detectCurrency("Saldo en moneda nacional $1,000.00 MXN")).toBe("MXN");
    expect(detectCurrency("Cuenta en DÓLARES AMERICANOS · saldo USD 1,000.00")).toBe("USD");
    expect(parseStatementLines(bbvaDebitLines()).currency).toBe("MXN");
  });

  it("utilidades: años e importes", () => {
    expect(inferYear(31, 12, "2026-01-13")).toBe("2025-12-31");
    expect(inferYear(4, 1, "2026-01-13")).toBe("2026-01-04");
    expect(parseAmount("- $1,234.5")).toBe("1234.50");
  });
});

describe("lista pública de formatos", () => {
  it("coincide con los lectores registrados", async () => {
    const { SUPPORTED_STATEMENTS } = await import("@/lib/statements");
    const { SUPPORTED_STATEMENT_NAMES } = await import("@/config/statements");
    expect([...SUPPORTED_STATEMENT_NAMES]).toEqual(SUPPORTED_STATEMENTS);
  });
});
