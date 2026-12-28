import { describe, expect, it } from "vitest";
import { detectBank, htmlToText, parseNotification } from "@/lib/email/parse-notification";
import { open, seal } from "@/lib/secret-box";

/**
 * Correos SINTÉTICOS con la estructura típica de notificaciones bancarias en español.
 * No son copias de plantillas reales de ningún banco.
 */
const received = new Date("2026-03-05T21:14:00Z"); // 15:14 en Ciudad de México

describe("lectura de notificaciones bancarias", () => {
  it("compra con tarjeta de crédito", () => {
    const r = parseNotification({
      from: "Notificaciones <alertas@bbva.mx>",
      subject: "Realizaste una compra con tu tarjeta",
      text: "Hola Ana,\nRealizaste una compra por $1,245.90 MXN en WALMART SUPERCENTER con tu tarjeta de crédito con terminación 4821.\nSaldo disponible: $38,754.10",
      receivedAt: received,
    });
    expect(r).toMatchObject({ kind: "transaction", bank: "BBVA", direction: "EXPENSE", amount: "1245.90", merchant: "WALMART SUPERCENTER", lastFour: "4821", date: "2026-03-05" });
    expect(r.confidence).toBe(100);
  });

  it("prefiere el monto del movimiento sobre el saldo disponible", () => {
    const r = parseNotification({ from: "avisos@banorte.com", subject: "Cargo a tu cuenta", text: "Saldo disponible: $52,000.00\nSe realizó un cargo por $349.00 a tu cuenta ****7788. Comercio: TELCEL", receivedAt: received });
    expect(r).toMatchObject({ amount: "349.00", lastFour: "7788", merchant: "TELCEL", bank: "Banorte" });
  });

  it("transferencia recibida (ingreso) con fecha en el texto", () => {
    const r = parseNotification({ from: "hola@nu.com.mx", subject: "Recibiste una transferencia", text: "Recibiste una transferencia de JUAN PÉREZ por $2,500.00 el 04/03/2026.", receivedAt: received });
    expect(r).toMatchObject({ direction: "INCOME", amount: "2500.00", merchant: "JUAN PÉREZ", date: "2026-03-04", bank: "Nu" });
  });

  it("transferencia enviada", () => {
    const r = parseNotification({ from: "x@santander.com.mx", subject: "Transferencia enviada", text: "Enviaste una transferencia SPEI a MARÍA LÓPEZ por $1,000.00 desde tu cuenta ****1122", receivedAt: received });
    expect(r).toMatchObject({ direction: "EXPENSE", amount: "1000.00", lastFour: "1122" });
  });

  it("descarta códigos de seguridad, accesos y promociones", () => {
    expect(parseNotification({ from: "a@bbva.mx", subject: "Tu código de seguridad", text: "Tu código es 482910. No compartas este código.", receivedAt: received })).toMatchObject({ kind: "ignore", ignoreReason: "Código de seguridad", snippet: "" });
    expect(parseNotification({ from: "a@nu.com.mx", subject: "Nuevo inicio de sesión", text: "Detectamos un inicio de sesión desde un nuevo dispositivo.", receivedAt: received }).kind).toBe("ignore");
    expect(parseNotification({ from: "a@banorte.com", subject: "¡Aprovecha esta promoción!", text: "Compra por $5,000.00 y obtén meses sin intereses en tiendas participantes.", receivedAt: received }).kind).toBe("ignore");
  });

  it("marca como baja confianza lo que no puede interpretar por completo", () => {
    const r = parseNotification({ from: "a@hsbc.com.mx", subject: "Movimiento en tu cuenta", text: "Se registró un cargo en tu cuenta. Consulta tu app.", receivedAt: received });
    expect(r).toMatchObject({ kind: "transaction", amount: null, confidence: 20 });
  });

  it("convierte HTML a texto y reconoce bancos por dominio", () => {
    expect(htmlToText("<style>x{}</style><p>Compra&nbsp;por <b>$99.00</b></p><p>Gracias</p>")).toBe("Compra por $99.00\nGracias");
    expect(detectBank("Notificaciones BBVA <notificaciones@info.bbva.mx>")).toBe("BBVA");
    expect(detectBank("phishing@bbva-mx.com")).toBeNull();
  });
});

describe("cifrado de tokens", () => {
  const key = Buffer.alloc(32, 7).toString("base64");
  it("cifra y descifra; detecta alteraciones y llaves incorrectas", () => {
    const sealed = seal("refresh-token-secreto", key);
    expect(sealed).not.toContain("refresh");
    expect(open(sealed, key)).toBe("refresh-token-secreto");
    const tampered = sealed.slice(0, -2) + (sealed.endsWith("A") ? "BB" : "AA");
    expect(() => open(tampered, key)).toThrow();
    expect(() => open(sealed, Buffer.alloc(32, 8).toString("base64"))).toThrow();
    expect(() => seal("x", "corta")).toThrow("32 bytes");
  });
});
