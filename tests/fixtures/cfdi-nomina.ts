/** CFDI de nómina SINTÉTICO (estructura del SAT, datos inventados). */
export function cfdiNomina(opts: { uuid?: string; total?: string; fechaPago?: string; tipo?: "O" | "E"; nombre?: string; cuenta?: string } = {}) {
  const { uuid = "11111111-2222-3333-4444-555555555555", total = "7866.20", fechaPago = "2026-12-25", tipo = "O", nombre = "RAMIREZ SOTO JUAN CARLOS", cuenta = "012345678901234567" } = opts;
  return `<?xml version="1.0" encoding="UTF-8"?>
<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" xmlns:nomina12="http://www.sat.gob.mx/nomina12" xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" Version="4.0" Fecha="2026-12-29T11:32:38" Moneda="MXN" TipoDeComprobante="N" MetodoPago="PUE" SubTotal="9854.53" Descuento="1988.33" Total="${total}">
  <cfdi:Emisor Rfc="EKU9003173C9" Nombre="EMPRESA EJEMPLO &amp; ASOCIADOS" RegimenFiscal="601"/>
  <cfdi:Receptor Rfc="XAXX010101000" Nombre="${nombre}" UsoCFDI="CN01"/>
  <cfdi:Conceptos><cfdi:Concepto ClaveProdServ="84111505" Cantidad="1" ClaveUnidad="ACT" Descripcion="Pago de nómina" ValorUnitario="9854.53" Importe="9854.53" Descuento="1988.33"/></cfdi:Conceptos>
  <cfdi:Complemento>
    <nomina12:Nomina Version="1.2" TipoNomina="${tipo}" FechaPago="${fechaPago}" FechaInicialPago="2026-12-17" FechaFinalPago="2026-12-23" NumDiasPagados="7.000" TotalPercepciones="9854.53" TotalDeducciones="1988.33" TotalOtrosPagos="0.00">
      <nomina12:Receptor Curp="XEXX010101HNEXXXA4" NumEmpleado="000" PeriodicidadPago="02" CuentaBancaria="${cuenta}"/>
      <nomina12:Percepciones TotalSueldos="9854.53"><nomina12:Percepcion TipoPercepcion="001" Clave="001" Concepto="Sueldo" ImporteGravado="9854.53" ImporteExento="0.00"/></nomina12:Percepciones>
      <nomina12:Deducciones TotalOtrasDeducciones="281.24" TotalImpuestosRetenidos="1707.09">
        <nomina12:Deduccion TipoDeduccion="004" Clave="099" Concepto="Ajuste al neto" Importe="0.03"/>
        <nomina12:Deduccion TipoDeduccion="001" Clave="052" Concepto="IMSS" Importe="281.21"/>
        <nomina12:Deduccion TipoDeduccion="002" Clave="045" Concepto="ISR" Importe="1707.09"/>
      </nomina12:Deducciones>
    </nomina12:Nomina>
    <tfd:TimbreFiscalDigital Version="1.1" UUID="${uuid.toUpperCase()}" FechaTimbrado="2026-12-29T11:32:46"/>
  </cfdi:Complemento>
</cfdi:Comprobante>`;
}

/** Correo RFC 822 con el CFDI (XML) y un PDF adjuntos, como lo envían los servicios de nómina. */
export function payrollEml(opts: { id: string; from?: string; subject?: string; xml: string }) {
  const b = "BOUNDARY42";
  return [
    `From: <${opts.from ?? "recibos@nomina-ejemplo.mx"}>`,
    "To: juan@example.com",
    `Subject: ${opts.subject ?? "CFDI de recibo electrónico periodo 52 Semanal"}`,
    "Date: Tue, 29 Dec 2026 18:51:50 +0000",
    `Message-ID: <${opts.id}@example.com>`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${b}"`,
    "",
    `--${b}`,
    "Content-Type: text/html; charset=utf-8",
    "",
    "<p>Buen día. Se adjunta el archivo del CFDI correspondiente.</p>",
    `--${b}`,
    'Content-Type: application/octet-stream; name="recibo.xml"',
    'Content-Disposition: attachment; filename="recibo.xml"',
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(opts.xml).toString("base64"),
    `--${b}`,
    'Content-Type: application/octet-stream; name="recibo.pdf"',
    'Content-Disposition: attachment; filename="recibo.pdf"',
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from("%PDF-1.4 sintetico").toString("base64"),
    `--${b}--`,
    "",
  ].join("\r\n");
}
