import { isBbvaDebit, parseBbvaDebit } from "./bbva-debit";
import { isNuCredit, parseNuCredit } from "./nu-credit";
import { extractPdfLines, type PdfLine } from "./pdf";
import type { ParsedStatement } from "./types";

export { PdfPasswordError } from "./pdf";
export type * from "./types";

/** Formatos soportados. Para agregar un banco: un detector y un lector que devuelva `ParsedStatement`. */
const PARSERS: { name: string; detect: (text: string) => boolean; parse: (lines: PdfLine[]) => ParsedStatement }[] = [
  { name: "Tarjeta de Crédito Nu", detect: isNuCredit, parse: parseNuCredit },
  { name: "Cuenta de débito BBVA", detect: isBbvaDebit, parse: parseBbvaDebit },
];

export const SUPPORTED_STATEMENTS = PARSERS.map((p) => p.name);

/** PDF sin texto (imagen escaneada o foto): no se puede leer sin OCR. */
export class ScannedStatementError extends Error {
  constructor() {
    super("Este PDF parece escaneado o es una imagen: no contiene texto que Cauce pueda leer. Descarga el estado de cuenta original desde la app o el portal de tu banco (no una foto ni un escaneo).");
  }
}

export class UnsupportedStatementError extends Error {
  constructor() {
    super(`Este PDF no corresponde a un formato soportado (${SUPPORTED_STATEMENTS.join(", ")}). Puedes importar el CSV o Excel de tu banco.`);
  }
}

/** Moneda del estado de cuenta: los bancos mexicanos rotulan las cuentas en dólares de forma explícita. */
export function detectCurrency(text: string): string {
  return /\b(USD|D[OÓ]LARES(?: AMERICANOS)?|MONEDA:\s*D[OÓ]LAR)\b/i.test(text) && !/\b(MXN|MONEDA NACIONAL|PESOS)\b/i.test(text) ? "USD" : "MXN";
}

export function parseStatementLines(lines: PdfLine[]): ParsedStatement {
  const text = lines.map((l) => l.text).join("\n");
  if (text.replace(/\s+/g, "").length < 80) throw new ScannedStatementError();
  const parser = PARSERS.find((p) => p.detect(text));
  if (!parser) throw new UnsupportedStatementError();
  const parsed = parser.parse(lines);
  const currency = detectCurrency(text);
  return { ...parsed, currency, warnings: currency === "MXN" ? parsed.warnings : [...parsed.warnings, `El estado de cuenta está en ${currency}; Cauce sólo registra movimientos en pesos (MXN).`] };
}

export async function parseStatementPdf(bytes: ArrayBuffer | Uint8Array, password?: string): Promise<ParsedStatement> {
  return parseStatementLines(await extractPdfLines(bytes, password));
}
