import { describe, expect, it } from "vitest";
import { analyzeDocument } from "@/lib/documents";
import { readLoan } from "@/lib/documents/loan";
import { readReceipt } from "@/lib/documents/receipt";
import { detectLanguage, parseDate, parseMoney, parsePercent } from "@/lib/documents/text";
import type { PdfLine } from "@/lib/statements/pdf";

/** Documentos SINTÉTICOS (no son contratos ni tickets reales). Incluyen errores típicos de OCR. */
const toLines = (text: string): PdfLine[] => text.trim().split("\n").map((t, i) => ({ page: 1, y: 1000 - i * 12, items: [{ text: t, x: 40, right: 400 }], text: t }));

const CONTRATO_AUTO = `
BANCO EJEMPLO, S.A. — Financiera Automotriz
CARÁTULA DE CRÉDITO AUTOMOTRIZ
Nombre comercial del producto: Crédito Auto Fácil
Vehículo: Marca Nissan Modelo Versa 2026
Monto del crédito: $250,000.OO MXN
Tasa de interés anual fija: 13.50 %
CAT (Costo Anual Total): 18.9% sin IVA
Plazo: 48 meses
Pago mensual: $6,768.75
Comisión por apertura: $5,000.00
Fecha de firma: 15 de enero de 2027
Fecha del primer pago: 15/02/2027
`;

const LOAN_EN = `
EXAMPLE AUTO FINANCE LLC
RETAIL INSTALLMENT CONTRACT — Loan Agreement
Amount Financed: $18,500.00
Annual Percentage Rate: 7.9 %
Number of Payments: 60 months
Monthly Payment: $374.24
First Payment Due Date: 03/01/2027
Date of Agreement: January 20, 2027
`;

const TICKET = `
SUPERMERCADO EJEMPLO
RFC EJE010101AB1
Av. Siempre Viva 742 C.P. 64000
TICKET 0012345
FECHA 28/12/2026 14:32
LECHE 1L 28.50
PAN 45.00
SUBTOTAL 63.36
IVA 10.14
TOTAL $ 73.50
TARJETA DEBITO ****4821
GRACIAS POR SU COMPRA
`;

describe("lectura de texto", () => {
  it("interpreta importes, porcentajes y fechas en español e inglés", () => {
    expect(parseMoney("$250,000.OO")).toBe("250000.00");
    expect(parseMoney("250.000,00")).toBe("250000.00");
    expect(parseMoney("$ 1 234.50")).toBe("1234.50");
    expect(parsePercent("Tasa 13,5 %")).toBe("13.50");
    expect(parseDate("15 de enero de 2027", "es")).toBe("2027-01-15");
    expect(parseDate("15/02/2027", "es")).toBe("2027-02-15");
    expect(parseDate("03/01/2027", "en")).toBe("2027-03-01");
    expect(parseDate("January 20, 2027", "en")).toBe("2027-01-20");
    expect(parseDate("31 FEB 2027", "es")).toBeNull();
    expect(detectLanguage(LOAN_EN)).toBe("en");
    expect(detectLanguage(CONTRATO_AUTO)).toBe("es");
  });
});

describe("contratos de crédito", () => {
  it("extrae un crédito automotriz en español y verifica que el pago cuadre", () => {
    const r = readLoan(CONTRATO_AUTO.trim().split("\n"), "es");
    expect(r.fields).toMatchObject({
      kind: "AUTO", amount: "250000.00", annualRate: "13.50", cat: "18.90", termPeriods: 48, frequency: "MONTHLY", payment: "6768.75",
      openingFee: "5000.00", startDate: "2027-01-15", firstPaymentDate: "2027-02-15",
    });
    expect(r.fields.asset).toContain("Nissan");
    expect(r.fields.lender).toBeNull(); // «anual» contiene «nu», pero no es la institución
    expect(readLoan(["Crédito de nómina Banorte", "Monto del crédito $10,000.00"], "es").fields.lender).toBe("Banorte");
    expect(r.warnings).toEqual([]);
    expect(r.evidence.find((e) => e.field === "annualRate")?.line).toContain("13.50");
  });

  it("extrae un contrato en inglés y avisa si el pago no cuadra con tasa y plazo", () => {
    const r = readLoan(LOAN_EN.trim().split("\n"), "en");
    expect(r.fields).toMatchObject({ kind: "AUTO", amount: "18500.00", annualRate: "7.90", termPeriods: 60, payment: "374.24", firstPaymentDate: "2027-03-01", startDate: "2027-01-20" });
    expect(r.warnings).toEqual([]);
    const bad = readLoan(LOAN_EN.replace("$374.24", "$520.00").trim().split("\n"), "en");
    expect(bad.warnings[0]).toMatch(/no coincide/);
  });

  it("no inventa la tasa: si sólo hay CAT, lo dice", () => {
    const r = readLoan(["Préstamo personal", "Monto del préstamo: $30,000.00", "CAT 65.2%", "Plazo 24 meses"], "es");
    expect(r.fields.annualRate).toBeNull();
    expect(r.warnings.join(" ")).toMatch(/Sólo se encontró el CAT/);
  });
});

describe("tickets", () => {
  it("toma el total (no el subtotal ni el IVA), la fecha, el comercio y la tarjeta", () => {
    const r = readReceipt(TICKET.trim().split("\n"), "es");
    expect(r.fields).toEqual({ merchant: "SUPERMERCADO EJEMPLO", date: "2026-12-28", total: "73.50", paymentMethod: "DEBIT_CARD", cardLastFour: "4821" });
    expect(r.warnings).toEqual([]);
  });
});

describe("clasificación", () => {
  it("distingue contrato, ticket y documento desconocido", () => {
    expect(analyzeDocument(toLines(CONTRATO_AUTO)).kind).toBe("loan");
    expect(analyzeDocument(toLines(LOAN_EN)).kind).toBe("loan");
    expect(analyzeDocument(toLines(TICKET)).kind).toBe("receipt");
    const other = analyzeDocument(toLines("Querida Ana:\nTe escribo para saludarte y contarte de mis vacaciones en la playa.\nUn abrazo"));
    expect(other.kind).toBe("unknown");
    expect(other.text).toHaveLength(3);
  });
});
