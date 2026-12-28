"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Copy, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { deleteBudgetAction, duplicateBudgetAction } from "@/features/budgets/actions";

export function DuplicateBudgetButton({ sourceId, year, month, label }: { sourceId: string; year: number; month: number; label: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await duplicateBudgetAction(sourceId, year, month);
          if (r.ok) {
            toast.success(r.message);
            router.refresh();
          } else toast.error(r.error);
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" /> : <Copy />} {label}
    </Button>
  );
}

export function DeleteBudgetButton({ budgetId, name }: { budgetId: string; name: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" size="icon" aria-label="Eliminar presupuesto" onClick={() => setOpen(true)}><Trash2 /></Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`¿Eliminar "${name}"?`}
        description="Se eliminan los límites; tus movimientos no se modifican."
        confirmLabel="Eliminar"
        onConfirm={async () => {
          const r = await deleteBudgetAction(budgetId);
          if (r.ok) toast.success(r.message);
          else toast.error(r.error);
          return r.ok;
        }}
      />
    </>
  );
}
