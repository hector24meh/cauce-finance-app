"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { SETTINGS_RETURN } from "@/config/onboarding";

/** Enlace de salida del encabezado: vuelve a Configuración si se entró desde ahí. */
export function OnboardingExitLink() {
  const fromSettings = useSearchParams().get("desde") === "configuracion";
  return (
    <Link href={fromSettings ? SETTINGS_RETURN : "/"} className="mr-2 text-sm text-muted-foreground hover:text-foreground">
      {fromSettings ? "Volver a Configuración" : "Terminar después"}
    </Link>
  );
}
