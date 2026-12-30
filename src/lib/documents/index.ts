import { parseStatementLines } from "@/lib/statements";
import type { PdfLine } from "@/lib/statements/pdf";
import { loanScore, readLoan, type LoanReading } from "@/lib/documents/loan";
import { readReceipt, receiptScore, type ReceiptReading } from "@/lib/documents/receipt";
import { detectLanguage, type Language } from "@/lib/documents/text";

export type DocumentKind = "statement" | "loan" | "receipt" | "unknown";

export interface DocumentAnalysis {
  kind: DocumentKind;
  language: Language;
  /** Banco y producto si es un estado de cuenta reconocido. */
  statement: { bank: string; product: string; periodEnd: string } | null;
  loan: LoanReading | null;
  receipt: ReceiptReading | null;
  /** Texto leído (para que el usuario lo revise); no se guarda en la base de datos. */
  text: string[];
}

/**
 * Decide qué es el documento y extrae sus datos:
 *  1. Estado de cuenta de un formato soportado (sus totales verifican la lectura).
 *  2. Contrato o carátula de crédito → datos para registrar la deuda.
 *  3. Ticket, factura o recibo → datos para registrar el gasto.
 * Si nada coincide con suficiente certeza, se devuelve "unknown" con el texto leído.
 */
export function analyzeDocument(lines: PdfLine[]): DocumentAnalysis {
  const text = lines.map((l) => l.text.trim()).filter(Boolean);
  const joined = text.join("\n");
  const language = detectLanguage(joined);
  const base = { language, text: text.slice(0, 400), statement: null, loan: null, receipt: null };

  try {
    const s = parseStatementLines(lines);
    return { ...base, kind: "statement", statement: { bank: s.bank, product: s.product, periodEnd: s.periodEnd } };
  } catch {
    // Formato desconocido o sin texto: se intenta como contrato o ticket. Si el formato se reconoció pero
    // la lectura falló (p. ej. una foto incompleta del estado de cuenta), también se sigue con el resto.
  }

  const loan = loanScore(joined);
  const receipt = receiptScore(joined);
  if (loan >= 0.5 && loan >= receipt) return { ...base, kind: "loan", loan: readLoan(text, language) };
  if (receipt >= 0.34) return { ...base, kind: "receipt", receipt: readReceipt(text, language) };
  if (loan >= 0.34) return { ...base, kind: "loan", loan: readLoan(text, language) };
  return { ...base, kind: "unknown" };
}
