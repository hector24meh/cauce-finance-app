import { createCanvas } from "@napi-rs/canvas";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { analyzeDocument } from "@/lib/documents";
import { readDocument, sniffFormat, UnsupportedFileError } from "@/lib/ocr/document";

/** Genera una "foto" SINTÉTICA de un documento impreso (texto ficticio). */
function photo(lines: string[], opts: { width?: number; font?: number } = {}) {
  const width = opts.width ?? 1240;
  const font = opts.font ?? 30;
  const c = createCanvas(width, 120 + lines.length * font * 2);
  const g = c.getContext("2d");
  g.fillStyle = "#f4f1ea";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#1d1d1d";
  g.font = `${font}px sans-serif`;
  lines.forEach((t, i) => g.fillText(t, 70, 90 + i * font * 2));
  return c.toBuffer("image/png");
}

describe("OCR local (fotos y escaneos)", { timeout: 120_000 }, () => {
  it("lee una foto de un contrato de crédito automotriz en español y lo interpreta", async () => {
    // Como la guarda un celular: píxeles de lado + etiqueta EXIF de orientación, JPEG y poca resolución.
    const png = photo([
      "FINANCIERA EJEMPLO S.A. DE C.V.",
      "CARÁTULA DEL CRÉDITO AUTOMOTRIZ",
      "Monto del crédito: $250,000.00",
      "Tasa de interés anual fija: 13.50%",
      "Plazo: 48 meses",
      "Pago mensual: $6,768.75",
      "Fecha de firma: 15/01/2027",
      "Fecha del primer pago: 15/02/2027",
    ]);
    const sideways = await sharp(png).resize({ width: 900 }).rotate(-90).toBuffer();
    const tagged = await sharp(sideways).withMetadata({ orientation: 6 }).jpeg({ quality: 70 }).toBuffer();
    expect((await sharp(tagged).metadata()).orientation).toBe(6);
    expect(sniffFormat(tagged)).toBe("jpeg");
    const doc = await readDocument(tagged);
    expect(doc.source).toBe("ocr");
    const a = analyzeDocument(doc.lines);
    expect(a.kind).toBe("loan");
    expect(a.loan?.fields).toMatchObject({ kind: "AUTO", amount: "250000.00", annualRate: "13.50", termPeriods: 48, payment: "6768.75", firstPaymentDate: "2027-02-15" });
    expect(a.loan?.warnings).toEqual([]);
  });

  it("lee un ticket y un contrato en inglés", async () => {
    const ticket = analyzeDocument((await readDocument(photo(["TIENDA DE EJEMPLO", "FECHA 28/12/2026", "SUBTOTAL 63.36", "IVA 10.14", "TOTAL $73.50", "EFECTIVO 100.00", "CAMBIO 26.50", "GRACIAS POR SU COMPRA"]))).lines);
    expect(ticket.kind).toBe("receipt");
    expect(ticket.receipt?.fields).toMatchObject({ total: "73.50", date: "2026-12-28", paymentMethod: "CASH" });

    const en = analyzeDocument((await readDocument(photo(["EXAMPLE AUTO FINANCE", "Loan Agreement", "Amount Financed: $18,500.00", "Annual Percentage Rate: 7.9%", "Term: 60 months", "Monthly Payment: $374.24", "First Payment Due: 03/01/2027"]))).lines);
    expect(en.language).toBe("en");
    expect(en.loan?.fields).toMatchObject({ amount: "18500.00", annualRate: "7.90", termPeriods: 60, payment: "374.24", firstPaymentDate: "2027-03-01" });
  });

  it("rechaza archivos que no son PDF ni imagen y avisa de HEIC", async () => {
    await expect(readDocument(new TextEncoder().encode("hola"))).rejects.toThrow(UnsupportedFileError);
    const heic = new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode("ftypheic"), 0, 0, 0, 0]);
    await expect(readDocument(heic)).rejects.toThrow(/HEIC/);
  });
});
