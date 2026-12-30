import type { Metadata } from "next";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { Section } from "@/components/shared/kpi";
import { gmailConfigured, outlookConfigured } from "@/config/env";
import { SUPPORTED_STATEMENT_NAMES } from "@/config/statements";

export const metadata: Metadata = { title: "Ayuda" };

const FAQ: { q: string; a: React.ReactNode }[] = [
  {
    q: "¿Qué significa «Libre para gastar»?",
    a: "Es el dinero de tus cuentas de uso diario (banco, efectivo, cuentas digitales) menos los pagos que vencen antes de tu próxima nómina: tarjetas, préstamos y pagos fijos. No incluye tu ahorro ni el crédito disponible de tus tarjetas, porque no es dinero para gastar.",
  },
  {
    q: "¿Por qué mi nómina aparece como «pendiente»?",
    a: "Cauce anota tu nómina en la fecha en que la esperas, pero no la cuenta como dinero disponible hasta que confirmes que llegó (o hasta que aparezca en tu estado de cuenta o en un correo del banco). Así nunca gastas dinero que todavía no tienes.",
  },
  {
    q: "¿Un pago de tarjeta o una transferencia entre mis cuentas cuenta como gasto?",
    a: "No. El gasto se registra cuando compras con la tarjeta; pagarla sólo reduce tu deuda. Las transferencias entre tus propias cuentas tampoco son ingreso ni gasto.",
  },
  {
    q: "¿Qué pasa si registro un pago fijo y luego llega por correo o en el estado de cuenta?",
    a: "Al importar el estado de cuenta, Cauce confirma el pendiente que ya existía en lugar de crear otro. En la bandeja de correos, si un aviso coincide con un movimiento existente, puedes marcarlo como «Es el mismo movimiento».",
  },
  {
    q: "¿Puedo importar el mismo estado de cuenta dos veces?",
    a: "No: Cauce reconoce el archivo y el periodo, y te avisa que ya está importado. Los movimientos que ya registraste por correo o a mano se reconocen y no se duplican.",
  },
  {
    q: "¿Qué hago si mi PDF tiene contraseña o es una foto?",
    a: "Si tiene contraseña, Cauce te la pide sólo para abrirlo y no la guarda. Las fotos y los PDF escaneados también se leen: Cauce reconoce el texto (en español o inglés) en su propio servidor, sin enviarlo a ningún servicio externo. Para mejores resultados toma la foto de frente, con buena luz y la hoja completa.",
  },
  {
    q: "¿Puedo tomarle foto a mi contrato de crédito o a un ticket?",
    a: (
      <>
        Sí. En <Link href="/transacciones/importar#documento" className="underline underline-offset-4">Movimientos › Importar › Foto o documento escaneado</Link> toma la foto: Cauce identifica si es un contrato de crédito (monto, tasa, plazo, pago, fechas), un ticket (total, fecha, comercio) o un estado de cuenta, te muestra de qué renglón salió cada dato y abre el formulario prellenado para que lo confirmes. Si el pago del contrato no cuadra con la tasa y el plazo, te lo advierte.
      </>
    ),
  },
  {
    q: "¿Cauce puede ver mi contraseña del correo o del banco?",
    a: "No. El correo se conecta con el inicio de sesión oficial de Google o Microsoft, con permiso de sólo lectura, y el acceso se guarda cifrado. Cauce nunca pide contraseñas bancarias ni números completos de tarjeta.",
  },
  {
    q: "¿Cómo borro lo que importé?",
    a: (
      <>
        Las importaciones de estados de cuenta y archivos se deshacen desde <Link href="/transacciones/importar" className="underline underline-offset-4">Movimientos › Importar</Link>. Al desconectar un correo puedes elegir borrar también los avisos descargados.
      </>
    ),
  },
  {
    q: "¿Cómo registro un gasto rápido?",
    a: "Presiona N en tu teclado (o el botón + en el celular). Tus movimientos frecuentes aparecen como accesos rápidos: un toque llena la descripción, el monto, la cuenta y la categoría.",
  },
];

export default function HelpPage() {
  return (
    <>
      <PageHeader title="Ayuda" description="Preguntas frecuentes e instrucciones de configuración. Para un recorrido guiado usa «Ayuda y tutorial» en la barra lateral." />
      <div className="space-y-6">
        <Section title="Preguntas frecuentes" className="scroll-mt-20">
          <div id="preguntas" className="-my-2 divide-y">
            {FAQ.map((f) => (
              <details key={f.q} className="group py-3">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-medium [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
                </summary>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{f.a}</p>
              </details>
            ))}
          </div>
        </Section>

        <Section title="Instrucciones de configuración" className="scroll-mt-20">
          <div id="configuracion" className="space-y-5 text-sm leading-relaxed">
            <div>
              <h3 className="font-medium">1. Tu perfil financiero</h3>
              <p className="text-muted-foreground">El <Link href="/bienvenida?paso=ingresos" className="text-foreground underline underline-offset-4">asistente de configuración</Link> te guía para registrar tus cuentas, tu nómina, tus pagos fijos y tu correo. Puedes volver a abrirlo cuando quieras; lo ya registrado se conserva.</p>
            </div>
            <div>
              <h3 className="font-medium">2. Nómina y pagos fijos</h3>
              <p className="text-muted-foreground">Se administran en <Link href="/transacciones/recurrentes" className="text-foreground underline underline-offset-4">Movimientos › Recurrentes</Link>: frecuencia (semanal, catorcenal, quincenal con días propios, mensual…), monto, cuenta y recordatorio de cada pago.</p>
            </div>
            <div>
              <h3 className="font-medium">3. Estados de cuenta</h3>
              <p className="text-muted-foreground">Formatos que se leen hoy: {SUPPORTED_STATEMENT_NAMES.join(" y ")}. Se suben en <Link href="/transacciones/importar" className="text-foreground underline underline-offset-4">Movimientos › Importar</Link>. Para otros bancos usa el CSV o Excel que exporta tu banca en línea.</p>
            </div>
            <div>
              <h3 className="font-medium">4. Correo electrónico</h3>
              <p className="text-muted-foreground">
                En <Link href="/transacciones/correos" className="text-foreground underline underline-offset-4">Movimientos › Correos bancarios</Link> conectas una o varias cuentas. Disponibles en este servidor: {[outlookConfigured && "Outlook / Hotmail", gmailConfigured && "Gmail"].filter(Boolean).join(" y ") || "ninguna (el administrador debe configurar las credenciales de Google o Microsoft)"}. Para otros proveedores puedes subir los correos (.eml) o pegar su texto.
              </p>
            </div>
            <div>
              <h3 className="font-medium">5. Avisos</h3>
              <p className="text-muted-foreground">En <Link href="/notificaciones" className="text-foreground underline underline-offset-4">Notificaciones</Link> eliges qué avisos recibir (próximos pagos, nómina, presupuestos, tarjetas) y con cuántos días de anticipación.</p>
            </div>
          </div>
        </Section>
      </div>
    </>
  );
}
