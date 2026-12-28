import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/layout/logo";

export default function NotFound() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 px-6 text-center">
      <Logo />
      <div>
        <h1 className="text-xl font-semibold">Página no encontrada</h1>
        <p className="mt-1 text-sm text-muted-foreground">El recurso no existe o no tienes acceso a él.</p>
      </div>
      <Button asChild><Link href="/">Ir al resumen</Link></Button>
    </main>
  );
}
