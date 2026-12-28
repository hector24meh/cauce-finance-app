"use client";

import Link from "next/link";
import { useState } from "react";
import { Archive, ArchiveRestore, Eye, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { AccountFormDialog } from "@/components/accounts/account-form-dialog";
import { deleteAccountAction, setAccountStatusAction } from "@/features/accounts/actions";
import type { AccountDTO } from "@/types/dto";

export function AccountActions({ account, today }: { account: AccountDTO; today: string }) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const archived = account.status === "ARCHIVED";
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Acciones de ${account.name}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem asChild>
            <Link href={`/cuentas/${account.id}`}><Eye /> Ver movimientos</Link>
          </DropdownMenuItem>
          <AccountFormDialog
            account={account}
            today={today}
            trigger={
              <DropdownMenuItem onSelect={(e) => e.preventDefault()}>
                <Pencil /> Editar
              </DropdownMenuItem>
            }
          />
          <DropdownMenuItem
            onSelect={async () => {
              const r = await setAccountStatusAction(account.id, archived ? "ACTIVE" : "ARCHIVED");
              if (r.ok) toast.success(r.message);
              else toast.error(r.error);
            }}
          >
            {archived ? <ArchiveRestore /> : <Archive />} {archived ? "Reactivar" : "Archivar"}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}>
            <Trash2 /> Eliminar
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`¿Eliminar "${account.name}"?`}
        description="Sólo pueden eliminarse cuentas sin movimientos. Si tiene historial, archívala para conservarlo."
        confirmLabel="Eliminar cuenta"
        onConfirm={async () => {
          const r = await deleteAccountAction(account.id);
          if (r.ok) toast.success(r.message);
          else toast.error(r.error);
          return r.ok;
        }}
      />
    </>
  );
}
