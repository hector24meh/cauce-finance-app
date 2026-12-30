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

/**
 * Estructura de avisos reales de BBVA y Nu (México), con NOMBRES, MONTOS Y DATOS INVENTADOS.
 * El titular ficticio es "Juan Carlos Ramírez Soto".
 */
describe("formatos de BBVA y Nu", () => {
  const owner = "Juan Carlos Ramírez Soto";
  const at = new Date("2026-12-26T23:40:00Z");

  it("BBVA: transferencia a cuenta de débito de un tercero es egreso con destinatario", () => {
    const r = parseNotification({
      from: "BBVA <notificaciones@bbva.mx>",
      subject: "La transferencia a cuenta de débito fue exitosa",
      text: "#tableForOutlook{width:600px} Notificación BBVA Transferencia exitosa a cuenta de débito BBVA Ramírez Soto Juan Carlos, te compartimos los detalles de tu transferencia. Nombre del destinatario: GARCIA LUNA MARTA ELENA Monto: $ 1,234.50 Cuenta destino: 1234567890 Detalles de operación Concepto: renta Fecha: 26 de diciembre de 2026 Hora: 17:36:12 h Folio de internet: 0000000000 Saludos, Equipo BBVA. &iquest;No reconoces esta operación?",
      receivedAt: at,
      ownerName: owner,
    });
    expect(r).toMatchObject({ kind: "transaction", direction: "EXPENSE", flow: "out", amount: "1234.50", merchant: "GARCIA LUNA MARTA ELENA", date: "2026-12-26" });
    expect(r.snippet).not.toContain("{");
    expect(r.snippet).toContain("¿No reconoces");
  });

  it("BBVA: transferencia al propio titular se propone como transferencia entre cuentas", () => {
    const r = parseNotification({
      from: "notificaciones@bbva.mx",
      subject: "La transferencia a cuenta de débito fue exitosa",
      text: "Notificación BBVA Transferencia exitosa a cuenta de débito BBVA Ramírez Soto Juan Carlos, te compartimos los detalles de tu transferencia. Nombre del destinatario: JUAN CARLOS RAMIREZ SOTO Monto: $ 5,000.00 Cuenta destino: 1234 Fecha: 26 de diciembre de 2026",
      receivedAt: at,
      ownerName: owner,
    });
    expect(r).toMatchObject({ direction: "TRANSFER", flow: "out", amount: "5000.00" });
  });

  it("Nu: transferencia recibida del propio titular es transferencia entre cuentas (no ingreso)", () => {
    const r = parseNotification({
      from: "Nu México <hola@nu.com.mx>",
      subject: "¡Recibiste una transferencia!",
      text: "Esta cantidad ya está disponible en tu cuenta ‌ ‌ ‌ ‌ Transferencia recibida Hola, Juan Carlos: JUAN CARLOS RAMIREZ SOTO hizo una transferencia a tu Cuenta Nu por: Monto: $9,000.00 Fecha: 26/DIC/2026",
      receivedAt: at,
    });
    expect(r).toMatchObject({ direction: "TRANSFER", flow: "in", amount: "9000.00", merchant: "JUAN CARLOS RAMIREZ SOTO", date: "2026-12-26" });
    expect(r.snippet).not.toMatch(/‌/);
  });

  it("Nu: transferencia recibida de un tercero es ingreso", () => {
    const r = parseNotification({ from: "hola@nu.com.mx", subject: "¡Recibiste una transferencia!", text: "Hola, Juan Carlos: PEDRO MORALES DIAZ hizo una transferencia a tu Cuenta Nu por: Monto: $750.00", receivedAt: at });
    expect(r).toMatchObject({ direction: "INCOME", flow: "in", merchant: "PEDRO MORALES DIAZ" });
  });

  it("Nu: transferencia enviada al propio titular en otro banco, con banco destino", () => {
    const r = parseNotification({
      from: "hola@nu.com.mx",
      subject: "Tu transferencia fue exitosa",
      text: "Te confirmamos que tu transferencia fue realizada Juan Carlos Transferencia exitosa Hola, Juan Carlos Nos da gusto confirmarte que tu transferencia para Juan Carlos Ramírez Soto se envió correctamente. Detalles de la transferencia: Monto: $2,000.00 Fecha: 03/DIC/2026 Hora: 05:34 Concepto: Transferencia Nombre: Juan Carlos Ramírez Soto Entidad: BBVA MEXICO Tarjeta de débito: 12345678 Estatus: Completada",
      receivedAt: new Date("2026-12-03T11:40:00Z"),
    });
    expect(r).toMatchObject({ direction: "TRANSFER", flow: "out", amount: "2000.00", counterpartyBank: "BBVA MEXICO", date: "2026-12-03" });
  });

  it("Nu: pago recibido en la tarjeta de crédito es pago de tarjeta (no gasto)", () => {
    const r = parseNotification({
      from: "hola@nu.com.mx",
      subject: "¡Recibimos tu pago!",
      text: "Ya lo puedes ver en tu app; ¡Gracias por tu pago! Hola, Juan Carlos: Recibimos el pago que hiciste a tu tarjeta de crédito Nu por: $1,500.75 Esta cantidad ya está disponible en tu línea de crédito. Aviso de Privacidad ® Nubank",
      receivedAt: at,
    });
    expect(r).toMatchObject({ kind: "transaction", direction: "CARD_PAYMENT", flow: "in", amount: "1500.75" });
  });

  it("un pie de correo con 'token' o 'aviso de privacidad' no descarta un movimiento real", () => {
    const r = parseNotification({
      from: "alertas@bbva.mx",
      subject: "Compra con tu tarjeta",
      text: "Realizaste una compra por $99.00 en OXXO. BBVA nunca te pedirá tu token ni contraseñas. Consulta nuestro aviso de privacidad.",
      receivedAt: at,
    });
    expect(r).toMatchObject({ kind: "transaction", direction: "EXPENSE", amount: "99.00" });
  });
});

describe("aviso incompleto", () => {
  it("clasifica tipo y contraparte aunque falte el monto", () => {
    const r = parseNotification({ from: "hola@nu.com.mx", subject: "¡Recibiste una transferencia!", text: "Hola, Juan Carlos: JUAN CARLOS RAMIREZ SOTO hizo una transferencia a tu Cuenta Nu por: Monto:", receivedAt: new Date("2026-12-26T12:00:00Z") });
    expect(r).toMatchObject({ kind: "transaction", direction: "TRANSFER", flow: "in", amount: null, confidence: 20 });
  });
});

describe("avisos que no son movimientos", () => {
  const at = new Date("2026-12-29T15:18:00Z");
  it("descarta cambios de límite de crédito", () => {
    const r = parseNotification({ from: "hola@nu.com.mx", subject: "Cambiaste el límite de tu tarjeta", text: "Hola, Juan Carlos: Aumentaste tu línea de crédito el 29/12/2026 a las 09:18, por lo que el nuevo límite de tu tarjeta con terminación 1234 es de $28,000.00.", receivedAt: at });
    expect(r).toMatchObject({ kind: "ignore", ignoreReason: "Cambio de límite de crédito", snippet: "" });
    const body = parseNotification({ from: "hola@nu.com.mx", subject: "Aviso", text: "Disminuiste tu línea de crédito; el nuevo límite es de $20,000.00.", receivedAt: at });
    expect(body.kind).toBe("ignore");
  });
  it("descarta boletines publicitarios sin monto, pero no avisos reales con pie de baja", () => {
    expect(parseNotification({ from: "avisos@bbva.mx", subject: "Tap to Pay en iPhone", text: "¿No puedes ver bien este correo? Haz clic aquí. Haz tus compras con tu iPhone en cualquier terminal. Darte de baja.", receivedAt: at })).toMatchObject({ kind: "ignore", ignoreReason: "Promoción" });
    expect(parseNotification({ from: "avisos@bbva.mx", subject: "Compra con tu tarjeta", text: "Realizaste una compra por $250.00 en FARMACIA. Si quieres dejar de recibir estos avisos, configúralos en tu app.", receivedAt: at })).toMatchObject({ kind: "transaction", amount: "250.00" });
  });
  it("el pago a tarjeta sigue detectándose aunque mencione la línea de crédito", () => {
    expect(parseNotification({ from: "hola@nu.com.mx", subject: "¡Recibimos tu pago!", text: "Recibimos el pago que hiciste a tu tarjeta de crédito Nu por: $500.00 Esta cantidad ya está disponible en tu línea de crédito.", receivedAt: at }).direction).toBe("CARD_PAYMENT");
  });
});
