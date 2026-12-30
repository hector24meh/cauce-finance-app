"use client";

import Link from "next/link";
import { useTransition } from "react";
import { ArrowRight, Compass } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useTour } from "@/components/tour/tour-provider";
import { setTourStatusAction } from "@/features/onboarding/actions";

const LINKS = [
  { href: "/bienvenida?paso=ingresos&desde=configuracion", title: "Frecuencia de nómina, fechas y montos", text: "Tu nómina y otras fuentes de ingreso (bonos, comisiones)." },
  { href: "/bienvenida?paso=pagos&desde=configuracion", title: "Pagos fijos", text: "Renta, mensualidades, servicios y suscripciones, con su recordatorio." },
  { href: "/transacciones/recurrentes", title: "Todas las reglas recurrentes", text: "Vista completa para editar, pausar o eliminar cada regla." },
  { href: "/transacciones/importar", title: "Estados de cuenta", text: "Sube nuevos PDF o deshaz importaciones anteriores." },
  { href: "/transacciones/correos", title: "Correos conectados", text: "Conecta, pausa, reconecta o desconecta tus cuentas de correo." },
  { href: "/notificaciones", title: "Preferencias de notificaciones", text: "Qué avisos recibir y con cuánta anticipación." },
];

export function FinancialProfile({ tourSeen }: { tourSeen: boolean }) {
  const { startFull } = useTour();
  const [pending, start] = useTransition();
  return (
    <div className="space-y-6">
      <ul className="divide-y rounded-lg border">
        {LINKS.map((l) => (
          <li key={l.href}>
            <Link href={l.href} className="flex items-center gap-3 px-4 py-3 hover:bg-secondary/50">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{l.title}</span>
                <span className="block text-xs text-muted-foreground">{l.text}</span>
              </span>
              <ArrowRight className="size-4 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      <div className="space-y-2">
        <p className="text-sm font-medium">Tutorial</p>
        <p className="text-sm text-muted-foreground">{tourSeen ? "Ya viste (o cerraste) el recorrido guiado." : "Aún no has visto el recorrido guiado."}</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={startFull}><Compass /> Ver el recorrido ahora</Button>
          {tourSeen && (
            <Button
              variant="ghost"
              disabled={pending}
              onClick={() => start(async () => { const r = await setTourStatusAction("reset"); if (r.ok) toast.success("El recorrido se mostrará la próxima vez que abras el inicio"); else toast.error(r.error); })}
            >
              Mostrarlo de nuevo al entrar
            </Button>
          )}
          <Button asChild variant="ghost"><Link href="/bienvenida?paso=inicio">Abrir el asistente de configuración</Link></Button>
        </div>
      </div>
    </div>
  );
}
