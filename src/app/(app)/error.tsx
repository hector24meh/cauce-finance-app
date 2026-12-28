"use client";

import { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Estado de error: mensaje claro sin exponer detalles internos; permite reintentar. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error.digest ?? "error");
  }, [error]);
  return (
    <div role="alert" className="mx-auto flex max-w-md flex-col items-center py-20 text-center">
      <div className="mb-4 flex size-10 items-center justify-center rounded-full bg-secondary"><AlertTriangle className="size-5 text-warning" /></div>
      <h1 className="text-lg font-semibold">No pudimos cargar esta sección</h1>
      <p className="mt-1 text-sm text-muted-foreground">Tus datos están a salvo. Intenta de nuevo; si el problema persiste, recarga la página.{error.digest && ` (ref. ${error.digest})`}</p>
      <Button className="mt-6" onClick={reset}><RotateCcw /> Reintentar</Button>
    </div>
  );
}
