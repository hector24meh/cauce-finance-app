/**
 * Remitentes de notificaciones bancarias conocidos. Sólo se consultan correos de estos dominios,
 * así Cauce nunca lee correo personal. Los dominios son una lista de partida: verifica con tus
 * propios correos y amplíala si tu banco usa otro remitente.
 */
export interface BankSender {
  bank: string;
  domains: string[];
}

export const BANK_SENDERS: BankSender[] = [
  { bank: "BBVA", domains: ["bbva.mx", "bbva.com", "bbvanet.com.mx"] },
  { bank: "Nu", domains: ["nu.com.mx", "nubank.com.br", "nu.com"] },
  { bank: "Banorte", domains: ["banorte.com"] },
  { bank: "Santander", domains: ["santander.com.mx"] },
  { bank: "Banamex", domains: ["banamex.com", "citibanamex.com"] },
  { bank: "HSBC", domains: ["hsbc.com.mx"] },
  { bank: "American Express", domains: ["americanexpress.com", "aexp.com"] },
  { bank: "Mercado Pago", domains: ["mercadopago.com", "mercadopago.com.mx"] },
  { bank: "Banco Azteca", domains: ["bancoazteca.com.mx"] },
  { bank: "Hey Banco", domains: ["heybanco.com"] },
  { bank: "Klar", domains: ["klar.mx"] },
  { bank: "Stori", domains: ["storicard.com"] },
];

/** Consulta de Gmail limitada a los remitentes bancarios. */
export function gmailSenderQuery(): string {
  return `from:(${BANK_SENDERS.flatMap((b) => b.domains).join(" OR ")})`;
}

/** Remitentes bancarios, o correos con un XML adjunto cuyo asunto habla de nómina o CFDI (recibos de nómina). */
export function gmailCandidateQuery(): string {
  return `(${gmailSenderQuery()}) OR (filename:xml subject:(nomina OR nómina OR cfdi OR recibo))`;
}
