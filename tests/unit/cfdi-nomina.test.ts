import { describe, expect, it } from "vitest";
import { nominaDescription, nominaSummary, PAYROLL_SUBJECT, parseNominaCfdi } from "@/lib/email/cfdi-nomina";
import { cfdiNomina } from "../fixtures/cfdi-nomina";

describe("CFDI de nómina", () => {
  it("extrae neto, fecha de pago, periodo, patrón y deducciones", () => {
    const n = parseNominaCfdi(cfdiNomina())!;
    expect(n).toMatchObject({
      uuid: "11111111-2222-3333-4444-555555555555",
      net: "7866.20",
      perceptions: "9854.53",
      deductions: "1988.33",
      paymentDate: "2026-12-25",
      periodStart: "2026-12-17",
      periodEnd: "2026-12-23",
      employer: "EMPRESA EJEMPLO & ASOCIADOS",
      extraordinary: false,
      accountLastFour: "4567",
    });
    expect(n.deductionItems.map((d) => d.concept)).toEqual(["ISR", "IMSS", "Ajuste al neto"]);
    expect(nominaDescription(n)).toBe("Nómina EMPRESA EJEMPLO & ASOCIADOS · 17/12–23/12");
    expect(nominaSummary(n, (v) => `$${v}`)).toContain("Percepciones $9854.53 · ISR −$1707.09 · IMSS −$281.21");
  });

  it("marca la nómina extraordinaria (aguinaldo, PTU)", () => {
    const n = parseNominaCfdi(cfdiNomina({ tipo: "E" }))!;
    expect(n.extraordinary).toBe(true);
    expect(nominaDescription(n)).toBe("Nómina extraordinaria EMPRESA EJEMPLO & ASOCIADOS");
  });

  it("rechaza facturas que no son de nómina o sin timbre", () => {
    expect(parseNominaCfdi(cfdiNomina().replace('TipoDeComprobante="N"', 'TipoDeComprobante="I"'))).toBeNull();
    expect(parseNominaCfdi(cfdiNomina().replace(/<tfd:TimbreFiscalDigital[^>]*>/, ""))).toBeNull();
    expect(parseNominaCfdi("<html>no es xml</html>")).toBeNull();
  });

  it("reconoce asuntos de correos de recibos de nómina", () => {
    expect(PAYROLL_SUBJECT.test("CFDI de recibo electrónico periodo 52 Semanal")).toBe(true);
    expect(PAYROLL_SUBJECT.test("Tu recibo de nómina")).toBe(true);
    expect(PAYROLL_SUBJECT.test("Oferta de la semana")).toBe(false);
  });
});
