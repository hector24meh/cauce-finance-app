/**
 * Recorridos guiados. Cada paso resalta el elemento con `data-tour="<target>"`; si no está visible
 * (p. ej. la barra lateral en móvil), el paso se muestra centrado sin resaltar nada.
 * Sólo describen funciones que existen en la aplicación.
 */
export interface TourStep {
  target?: string;
  title: string;
  body: string;
}

export const FULL_TOUR: TourStep[] = [
  { title: "Bienvenido a Cauce", body: "Te mostramos en un minuto dónde está cada cosa. Puedes cerrar el recorrido cuando quieras y repetirlo desde «Ayuda y tutorial»." },
  { target: "inicio-hero", title: "Tu dinero disponible", body: "Aquí ves cuánto tienes libre para gastar hasta tu próxima nómina, después de apartar tus pagos. El ahorro y el crédito se muestran aparte porque no son dinero para gastar." },
  { target: "quick-add", title: "Registra en segundos", body: "Con este botón (o la tecla N) registras un gasto, un ingreso o una transferencia desde cualquier pantalla. Tus movimientos frecuentes aparecen listos para usarse con un toque." },
  { target: "nav-transacciones", title: "Movimientos", body: "Consulta, busca y clasifica tus ingresos y gastos. Ahí también están tus pagos fijos (Recurrentes), los correos bancarios por revisar y la importación de estados de cuenta." },
  { target: "nav-presupuestos", title: "Presupuestos", body: "Pon un límite de gasto por categoría y revisa tu avance durante el mes. Te avisamos cuando te acerques al límite." },
  { target: "upcoming", title: "Próximos pagos", body: "Tus pagos fijos, tarjetas y créditos con su fecha. Los que vencen antes de tu nómina ya se descuentan de lo que puedes gastar." },
  { target: "nav-flujo", title: "Calendario y flujo de efectivo", body: "Mira día por día cuándo recibes ingresos y cuándo debes pagar, y cómo cambia tu saldo cada mes." },
  { target: "nav-proyecciones", title: "Proyecciones", body: "Conoce cómo podrían evolucionar tus finanzas en las próximas semanas y simula decisiones, como una compra o un nuevo crédito." },
  { target: "nav-metas", title: "Metas de ahorro", body: "Define cuánto quieres juntar y para cuándo; Cauce calcula cuánto apartar al mes y si vas a tiempo." },
  { target: "help", title: "Ayuda siempre a la mano", body: "Desde aquí repites este recorrido, aprendes a usar el módulo en el que estás o consultas las preguntas frecuentes." },
  { target: "nav-configuracion", title: "Configuración", body: "Personaliza tu perfil financiero (nómina, pagos fijos, correos, estados de cuenta), tus categorías y tus avisos." },
];

/** Recorrido corto por módulo; la clave es la ruta de la página. */
export const MODULE_TOURS: Record<string, { name: string; steps: TourStep[] }> = {
  "/": {
    name: "Inicio",
    steps: [
      { target: "inicio-hero", title: "Libre para gastar", body: "Dinero en tus cuentas de uso diario, menos los pagos que vencen antes de tu nómina. También ves cuánto te toca por día." },
      { target: "upcoming", title: "Próximos pagos", body: "Separados en antes y después de tu nómina. Para agregar uno, usa «Programar»." },
      { target: "analysis", title: "Análisis del periodo", body: "Ingresos, gastos, patrimonio y gráficas del mes que elijas con los filtros." },
    ],
  },
  "/transacciones": {
    name: "Movimientos",
    steps: [
      { target: "page-title", title: "Todos tus movimientos", body: "Filtra por fecha, cuenta, categoría o estado. Los pendientes son movimientos que aún no confirmas con tu banco." },
      { target: "page-actions", title: "Registrar, importar y más", body: "Desde aquí registras movimientos, revisas tus pagos recurrentes, los correos bancarios y la importación de estados de cuenta." },
    ],
  },
  "/transacciones/recurrentes": {
    name: "Pagos fijos e ingresos recurrentes",
    steps: [
      { target: "page-title", title: "Pagos fijos e ingresos", body: "Tu nómina, renta, servicios y suscripciones. Cada uno se anota como pendiente en su fecha para que lo confirmes cuando ocurra." },
      { target: "page-actions", title: "Agregar o generar", body: "Crea una regla nueva o genera los pendientes que ya vencieron." },
    ],
  },
  "/transacciones/correos": {
    name: "Correos bancarios",
    steps: [
      { target: "page-title", title: "Bandeja de avisos", body: "Las notificaciones de tu banco llegan aquí. Confirma, corrige la categoría, márcalas como duplicadas o descártalas." },
    ],
  },
  "/transacciones/importar": {
    name: "Importar",
    steps: [
      { target: "page-title", title: "Importa tu historial", body: "Toma foto a un contrato de crédito, un ticket o un estado de cuenta impreso, o sube PDF (Nu y BBVA) y archivos CSV/Excel. Siempre verás una vista previa antes de guardar, y puedes deshacer una importación." },
    ],
  },
  "/cuentas": {
    name: "Cuentas",
    steps: [
      { target: "page-title", title: "Tus cuentas", body: "Bancos, efectivo, ahorro, inversiones y tarjetas. Los saldos se calculan con tus movimientos confirmados." },
      { target: "page-actions", title: "Agregar una cuenta", body: "Registra cada cuenta con el saldo que tiene hoy." },
    ],
  },
  "/presupuestos": {
    name: "Presupuestos",
    steps: [
      { target: "page-title", title: "Presupuestos", body: "Define cuánto quieres gastar por categoría cada mes y sigue tu avance. Las barras cambian de color al acercarte al límite." },
      { target: "page-actions", title: "Crear un presupuesto", body: "Puedes copiar el del mes anterior o empezar con tu gasto real como referencia." },
    ],
  },
  "/tarjetas": {
    name: "Tarjetas de crédito",
    steps: [
      { target: "page-title", title: "Tarjetas", body: "Fecha de corte, fecha límite, pago para no generar intereses y tus compras a meses." },
    ],
  },
  "/deudas": {
    name: "Deudas y préstamos",
    steps: [
      { target: "page-title", title: "Deudas y préstamos", body: "Créditos con tabla de amortización: cuánto debes, cuánto pagas de intereses y simulaciones de pagos anticipados." },
      { target: "page-actions", title: "Agregar una deuda", body: "Registra un crédito con su tasa y plazo para ver su calendario de pagos." },
    ],
  },
  "/metas": {
    name: "Metas de ahorro",
    steps: [
      { target: "page-title", title: "Metas de ahorro", body: "Fondo de emergencia, viaje, enganche… Cauce calcula la aportación mensual necesaria y si vas a tiempo." },
      { target: "page-actions", title: "Nueva meta", body: "Define el monto, la fecha y, si quieres, la cuenta donde guardas ese dinero." },
    ],
  },
  "/flujo": {
    name: "Flujo de efectivo",
    steps: [
      { target: "page-title", title: "Flujo de efectivo", body: "Cuánto entra y sale de tus cuentas cada mes." },
      { target: "calendar", title: "Calendario financiero", body: "Tus próximos ingresos y pagos, día por día." },
    ],
  },
  "/analisis": { name: "Análisis financiero", steps: [{ target: "page-title", title: "Análisis", body: "Tendencias por categoría, gastos inusuales y tu indicador de salud financiera, con la explicación de cada cálculo." }] },
  "/proyecciones": { name: "Proyecciones", steps: [{ target: "page-title", title: "Proyecciones y simulador", body: "Proyecta tu saldo en distintos escenarios y simula una compra, un crédito nuevo o un cambio de ingreso." }] },
  "/reportes": { name: "Reportes", steps: [{ target: "page-title", title: "Reportes", body: "Descarga tus datos en PDF, Excel o CSV." }] },
  "/configuracion": {
    name: "Configuración",
    steps: [
      { target: "page-title", title: "Configuración", body: "Perfil financiero, categorías, indicador de salud, avisos y seguridad. En «Perfil financiero» cambias tu nómina, pagos fijos, correos y estados de cuenta." },
    ],
  },
};

export function moduleTourFor(pathname: string) {
  if (MODULE_TOURS[pathname]) return { key: pathname, ...MODULE_TOURS[pathname] };
  const key = Object.keys(MODULE_TOURS)
    .filter((k) => k !== "/" && pathname.startsWith(`${k}/`))
    .sort((a, b) => b.length - a.length)[0];
  return key ? { key, ...MODULE_TOURS[key] } : null;
}
