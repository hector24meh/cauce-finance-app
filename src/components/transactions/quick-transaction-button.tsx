"use client";

import { useState, type ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import { TransactionFormDialog, type TransactionFormInitial, type TransactionFormOptions } from "@/components/transactions/transaction-form-dialog";

/** Botón que abre el formulario de movimientos con valores prellenados (compra, pago, etc.). */
export function QuickTransactionButton({
  label,
  initial,
  options,
  today,
  variant = "outline",
  size,
}: {
  label: React.ReactNode;
  initial: TransactionFormInitial;
  options: TransactionFormOptions;
  today: string;
  variant?: ComponentProps<typeof Button>["variant"];
  size?: ComponentProps<typeof Button>["size"];
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} size={size} onClick={() => setOpen(true)}>{label}</Button>
      <TransactionFormDialog open={open} onOpenChange={setOpen} initial={initial} options={options} today={today} />
    </>
  );
}
