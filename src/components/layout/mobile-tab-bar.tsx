"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeftRight, Home, Menu, Plus, Wallet } from "lucide-react";
import { useSidebar } from "@/components/ui/sidebar";
import { openQuickAdd } from "@/components/layout/quick-add";
import { cn } from "@/lib/utils";

const TABS = [
  { title: "Inicio", href: "/", icon: Home },
  { title: "Movimientos", href: "/transacciones", icon: ArrowLeftRight },
] as const;
const TABS_RIGHT = [{ title: "Cuentas", href: "/cuentas", icon: Wallet }] as const;

function active(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/** Navegación inferior en móvil: lo de uso diario a un toque y el botón de registrar al centro. */
export function MobileTabBar() {
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const item = (t: { title: string; href: string; icon: typeof Home }) => {
    const on = active(pathname, t.href);
    return (
      <Link key={t.href} href={t.href} data-tour={`nav-${t.href === "/" ? "inicio" : t.href.slice(1)}`} aria-current={on ? "page" : undefined} className={cn("flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px]", on ? "text-foreground" : "text-muted-foreground")}>
        <t.icon className="size-5" aria-hidden />
        {t.title}
      </Link>
    );
  };
  return (
    <nav aria-label="Navegación principal" className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      <div className="mx-auto flex max-w-md items-stretch">
        {TABS.map(item)}
        <div className="flex flex-1 items-center justify-center">
          <button type="button" onClick={openQuickAdd} aria-label="Registrar movimiento" data-tour="quick-add" className="-mt-5 flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md ring-4 ring-background focus-visible:ring-ring focus-visible:outline-none">
            <Plus className="size-6" aria-hidden />
          </button>
        </div>
        {TABS_RIGHT.map(item)}
        <button type="button" onClick={() => setOpenMobile(true)} data-tour="help" className="flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] text-muted-foreground">
          <Menu className="size-5" aria-hidden />
          Más
        </button>
      </div>
    </nav>
  );
}
