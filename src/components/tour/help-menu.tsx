"use client";

import Link from "next/link";
import { BookOpen, CircleHelp, Compass, GraduationCap, ListChecks, Settings2 } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import { useTour } from "@/components/tour/tour-provider";

/** Botón permanente «Ayuda y tutorial» de la barra lateral. */
export function HelpMenu() {
  const { startFull, startModule, hasModuleTour, moduleName, fullTourSeen } = useTour();
  const { setOpenMobile } = useSidebar();
  const run = (fn: () => void) => () => {
    setOpenMobile(false);
    fn();
  };
  return (
    <SidebarMenuItem>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <SidebarMenuButton tooltip="Ayuda y tutorial" data-tour="help">
            <CircleHelp aria-hidden />
            <span>Ayuda y tutorial</span>
          </SidebarMenuButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="end" className="w-64">
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Aprende a usar Cauce</DropdownMenuLabel>
          <DropdownMenuItem onSelect={run(startFull)}><Compass /> {fullTourSeen ? "Volver a ver el tutorial" : "Iniciar recorrido completo"}</DropdownMenuItem>
          {hasModuleTour && <DropdownMenuItem onSelect={run(startModule)}><GraduationCap /> Aprender a usar «{moduleName}»</DropdownMenuItem>}
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild><Link href="/ayuda#preguntas" onClick={() => setOpenMobile(false)}><BookOpen /> Preguntas frecuentes</Link></DropdownMenuItem>
          <DropdownMenuItem asChild><Link href="/ayuda#configuracion" onClick={() => setOpenMobile(false)}><Settings2 /> Instrucciones de configuración</Link></DropdownMenuItem>
          <DropdownMenuItem asChild><Link href="/bienvenida?paso=ingresos" onClick={() => setOpenMobile(false)}><ListChecks /> Asistente de configuración inicial</Link></DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  );
}

/** Icono de ayuda junto al título de cada página: inicia el recorrido de ese módulo. */
export function ModuleHelpButton() {
  const { startModule, hasModuleTour, moduleName } = useTour();
  if (!hasModuleTour) return null;
  return (
    <button
      type="button"
      onClick={startModule}
      aria-label={`Cómo usar ${moduleName}`}
      title={`Cómo usar ${moduleName}`}
      className="inline-flex size-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <CircleHelp className="size-4" aria-hidden />
    </button>
  );
}
