"use client";

import { Eye, EyeOff } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PRIVACY_KEY } from "@/config/privacy";


/** Oculta montos en pantalla (p. ej. en público o al compartir pantalla). Se recuerda en este dispositivo. */
export function PrivacyToggle() {
  const [on, setOn] = useState(false);
  useEffect(() => setOn(document.documentElement.dataset.privacy === "on"), []);
  function toggle() {
    const next = !on;
    setOn(next);
    if (next) document.documentElement.dataset.privacy = "on";
    else delete document.documentElement.dataset.privacy;
    try {
      localStorage.setItem(PRIVACY_KEY, next ? "on" : "off");
    } catch {
      /* sin almacenamiento: aplica sólo a esta visita */
    }
  }
  const label = on ? "Mostrar cantidades" : "Ocultar cantidades";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={label} aria-pressed={on} onClick={toggle}>
          {on ? <EyeOff /> : <Eye />}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
