"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { deleteContributionAction } from "@/features/goals/actions";

export function DeleteContributionButton({ id, linked }: { id: string; linked: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="icon-sm" variant="ghost" aria-label="Eliminar aportación" onClick={() => setOpen(true)}><Trash2 /></Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="¿Eliminar esta aportación?"
        description={linked ? "También se eliminará la transferencia asociada y se recalcularán los saldos de ambas cuentas." : "Se elimina la asignación; no hay saldos que recalcular."}
        confirmLabel="Eliminar"
        onConfirm={async () => {
          const r = await deleteContributionAction(id);
          if (r.ok) toast.success(r.message);
          else toast.error(r.error);
          return r.ok;
        }}
      />
    </>
  );
}
