"use client";

import { useTransition } from "react";
import { Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { undoImportAction } from "@/features/import/actions";

export function UndoImportButton({ batchId }: { batchId: string }) {
  const [pending, start] = useTransition();
  return (
    <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => { const r = await undoImportAction(batchId); if (r.ok) toast.success(r.message); else toast.error(r.error); })}>
      <Undo2 /> Deshacer
    </Button>
  );
}
