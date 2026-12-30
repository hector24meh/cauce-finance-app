import type { PdfLine } from "@/lib/statements/pdf";

/** Renglones SINTÉTICOS con la estructura de los PDF de cada banco (datos inventados). */
type Cell = [text: string, right: number];
let y = 800;
function line(page: number, cells: Cell[]): PdfLine {
  y -= 12;
  const items = cells.map(([text, right]) => ({ text, x: right - text.length * 4, right }));
  return { page, y, items, text: items.map((i) => i.text).join(" ") };
}

export function nuCreditLines(): PdfLine[] {
  y = 800;
  const head = (p: number) => [line(p, [["JUAN CARLOS RAMÍREZ SOTO", 306]]), line(p, [["TARJETA:", 161], ["5555 •••• •••• 4321", 251]]), line(p, [["NÚMERO DE CUENTA:", 214], ["ABCDEFGHIJ0123456789", 336]])];
  return [
    line(1, [["¡Hola, Juan Carlos!", 377]]),
    line(1, [["Periodo:", 164], ["14 DIC 2025 - 13 ENE 2026 (31 días)", 364]]),
    line(1, [["Fecha de corte:", 202], ["13 ENE 2026", 281]]),
    line(1, [["Fecha límite de pago:", 235], ["26 ENE 2026", 316]]),
    line(1, [["Saldo total del periodo:", 258], ["$1,100.00", 520]]),
    line(1, [["Pago para no generar intereses:", 306], ["$1,100.00", 520]]),
    line(1, [["Pago mínimo requerido:", 261], ["$0", 520]]),
    line(1, [["Pago mínimo + meses sin intereses:", 327], ["$600.00", 520]]),
    ...head(2),
    line(2, [["USO DE TU TARJETA DE CRÉDITO", 224], ["Límite de crédito", 509], ["$20,000", 557]]),
    line(2, [["Saldo total pendiente a meses", 303], ["$3,100.00", 361]]),
    line(2, [["Límite disponible", 234], ["$14,400.00", 295]]),
    line(2, [["Saldo inicial del periodo (DIC 2025)", 283], ["$2,000.00", 557]]),
    line(2, [["Pagos a tu tarjeta en el periodo", 260], ["- $2,000.00", 557]]),
    line(2, [["Compras", 142], ["$500.00", 557]]),
    line(2, [["Abonos y devoluciones", 217], ["$0.00", 557]]),
    line(2, [["Retiros de efectivo", 194], ["$0.00", 557]]),
    line(2, [["Comisiones", 155], ["$0.00", 557]]),
    line(2, [["Intereses de saldo revolvente", 249], ["$0.00", 557]]),
    line(2, [["Intereses de saldo a meses", 236], ["$0.00", 557]]),
    line(2, [["Intereses de disposiciones de saldo", 281], ["$0.00", 557]]),
    line(2, [["Disposiciones de Saldo", 216], ["$0.00", 557]]),
    line(2, [["IVA", 114], ["$0.00", 557]]),
    line(2, [["Saldo a meses con o sin intereses de este periodo", 357], ["$600.00", 557]]),
    line(2, [["Saldo total del periodo", 218], ["$1,100.00", 557]]),
    ...head(3),
    line(3, [["TRANSACCIONES", 136], ["DE 14 DIC 2025 A 13 ENE 2026 (31 DÍAS)", 365], ["MONTOS EN PESOS MEXICANOS", 555]]),
    line(3, [["15 DIC", 131], ["¡Muchas gracias!", 240], ["Pago a tu tarjeta de crédito", 407], ["- $2,000.00", 553]]),
    line(3, [["20 DIC", 130], ["Restaurante", 204], ["Tacos El Ejemplo", 346], ["$500.00", 553]]),
    line(3, [["22 DIC", 133], ["Servicio", 204], ["Tienda A Meses - 1/6", 379], ["$500.00", 553]]),
    line(3, [["10 AGO", 133], ["Servicio", 204], ["Electro A Meses - 6/12", 379], ["$100.00", 553]]),
    line(3, [["Saldo final del periodo", 384], ["$1,100.00", 553]]),
    ...head(4),
    line(4, [["SALDO A MESES CON O SIN INTERESES", 256], ["MONTOS EN PESOS MEXICANOS", 555]]),
    line(4, [["22 DIC", 81], ["Tienda A Meses", 194], ["$3,000.00", 301], ["0%", 349], ["1/6", 389], ["$500.00", 459], ["$2,500.00", 553]]),
    line(4, [["10 AGO", 81], ["Electro A Meses", 194], ["$1,200.00", 301], ["0%", 349], ["6/12", 389], ["$100.00", 459], ["$600.00", 553]]),
    line(4, [["Saldo total pendiente a meses", 404], ["$3,100.00", 553]]),
    line(5, [["Nu México Financiera S.A. de C.V., S.F.P.", 400]]),
    line(5, [["Tasa de interés anual ordinaria 99.900%", 300]]),
  ];
}

export function bbvaDebitLines(opts: { owner?: string } = {}): PdfLine[] {
  y = 800;
  const owner = opts.owner ?? "JUAN CARLOS RAMIREZ SOTO";
  return [
    line(1, [["Estado de Cuenta", 598]]),
    line(1, [["Libretón Básico Cuenta Digital", 598]]),
    line(1, [["Periodo", 347], ["DEL 11/12/2025 AL 10/01/2026", 596]]),
    line(1, [["Fecha de Corte", 375], ["10/01/2026", 596]]),
    line(1, [["No. de Cuenta", 371], ["0123456789", 596]]),
    line(1, [["JUAN CARLOS RAMÍREZ SOTO", 178]]),
    line(1, [["Información Financiera", 125], ["MONEDA NACIONAL", 569]]),
    line(1, [["Saldo Anterior", 368], ["10,000.00", 582]]),
    line(1, [["Depósitos / Abonos (+)", 404], ["2", 476], ["8,500.00", 582]]),
    line(1, [["Retiros / Cargos (-)", 385], ["4", 476], ["5,850.00", 582]]),
    line(1, [["Saldo Final", 354], ["12,650.00", 582]]),
    line(1, [["Detalle de Movimientos Realizados", 183]]),
    line(1, [["OPER", 44], ["LIQ", 84], ["DESCRIPCION", 162], ["REFERENCIA", 372], ["CARGOS", 417], ["ABONOS OPERACION", 520], ["LIQUIDACION", 594]]),
    line(1, [["12/DIC", 48], ["12/DIC", 93], ["SPEI RECIBIDOBANORTE", 223], ["8,000.00", 458]]),
    line(1, [["0001234DEPOSITO NOMINA LINEA 12345", 282], ["Referencia 0123456789 072", 438]]),
    line(1, [["EMPRESA EJEMPLO SA DE CV", 230]]),
    line(1, [["15/DIC", 48], ["13/DIC", 93], ["OXXO EJEMPLO MTY", 216], ["350.00", 417], ["17,650.00", 513], ["17,650.00", 595]]),
    line(1, [["RFC: XXX 000000XXX 07:51 AUT: 123456", 280], ["Referencia ******1234", 410]]),
    line(1, [["BBVA MEXICO, S.A., INSTITUCION DE BANCA MULTIPLE, GRUPO FINANCIERO BBVA MEXICO", 381]]),
    line(2, [["Estado de Cuenta", 587]]),
    line(2, [["PAGINA 2 / 3", 588]]),
    line(2, [["16/DIC", 48], ["16/DIC", 93], ["SPEI ENVIADO NU MEXICO", 230], ["3,000.00", 417]]),
    line(2, [["0001234ahorro", 167], ["Referencia 0123456789 638", 438]]),
    line(2, [[owner, 237]]),
    line(2, [["17/DIC", 48], ["17/DIC", 93], ["SPEI ENVIADO SANTANDER", 235], ["500.00", 417]]),
    line(2, [["0001234cena", 167], ["Referencia 0123456789 014", 438]]),
    line(2, [["MARIA LOPEZ PEREZ", 271]]),
    line(2, [["18/DIC", 48], ["18/DIC", 93], ["SPEI RECIBIDOSANTANDER", 227], ["500.00", 458]]),
    line(2, [["0001234regalo", 166], ["Referencia 0123456789 014", 438]]),
    line(2, [["MARIA LOPEZ PEREZ", 250]]),
    line(2, [["21/DIC", 48], ["22/DIC", 93], ["RETIRO CAJERO AUTOMATICO", 223], ["2,000.00", 417], ["12,650.00", 513], ["12,650.00", 595]]),
    line(2, [["Total de Movimientos", 100]]),
    line(2, [["TOTAL IMPORTE CARGOS 5,850.00 TOTAL MOVIMIENTOS CARGOS 4", 400]]),
    line(2, [["TOTAL IMPORTE ABONOS 8,500.00 TOTAL MOVIMIENTOS ABONOS 2", 400]]),
  ];
}
