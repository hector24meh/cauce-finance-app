"use client";

import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/layout/kbd";
import { TransactionFormDialog, type TransactionFormOptions } from "@/components/transactions/transaction-form-dialog";

/** Evento para abrir el registro rápido desde cualquier parte (p. ej. la barra inferior en móvil). */
export const QUICK_ADD_EVENT = "cauce:quick-add";

export function openQuickAdd() {
  window.dispatchEvent(new Event(QUICK_ADD_EVENT));
}

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || !!el.closest("[role=dialog],[role=menu],[role=listbox]"));
}

/** Registro de movimientos desde cualquier pantalla: botón en el encabezado y atajo de teclado N. */
export function QuickAdd({ options, today }: { options: TransactionFormOptions; today: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "n" || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      e.preventDefault();
      setOpen(true);
    };
    const onEvent = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(QUICK_ADD_EVENT, onEvent);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(QUICK_ADD_EVENT, onEvent);
    };
  }, []);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)} className="hidden gap-1.5 md:inline-flex" aria-keyshortcuts="N" data-tour="quick-add">
        <Plus aria-hidden /> Registrar <Kbd>N</Kbd>
      </Button>
      <TransactionFormDialog open={open} onOpenChange={setOpen} options={options} today={today} />
    </>
  );
}
