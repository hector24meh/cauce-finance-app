"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, CheckCircle2, Copy, MoreHorizontal, Pencil, Repeat, Tag, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Money } from "@/components/shared/money";
import { TransactionFormDialog, type TransactionFormInitial, type TransactionFormOptions } from "@/components/transactions/transaction-form-dialog";
import { TRANSACTION_STATUS_LABEL, TRANSACTION_TYPE_LABEL } from "@/config/labels";
import { bulkTransactionAction } from "@/features/transactions/actions";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface TransactionRowDTO {
  id: string;
  date: string;
  description: string;
  amount: string;
  type: keyof typeof TRANSACTION_TYPE_LABEL;
  status: keyof typeof TRANSACTION_STATUS_LABEL;
  paymentMethod: string;
  notes: string | null;
  isExtraordinary: boolean;
  accountId: string;
  accountName: string;
  accountColor: string;
  destinationAccountId: string | null;
  destinationName: string | null;
  categoryId: string | null;
  categoryName: string | null;
  categoryColor: string | null;
  subcategoryId: string | null;
  subcategoryName: string | null;
  goalId: string | null;
  installmentMonths: number | null;
  locked: boolean;
  recurring: boolean;
}

/** Signo con el que se muestra el importe en la lista general. */
function displaySign(t: TransactionRowDTO): "in" | "out" | "neutral" {
  if (t.type === "INCOME" || t.type === "REFUND") return "in";
  if (t.type === "EXPENSE") return "out";
  if (t.type === "ADJUSTMENT") return t.amount.startsWith("-") ? "out" : "in";
  return "neutral";
}

function SortHeader({ field, label, className }: { field: string; label: string; className?: string }) {
  const params = useSearchParams();
  const pathname = usePathname();
  const current = params.get("sort") ?? "date";
  const dir = params.get("dir") ?? "desc";
  const active = current === field;
  const sp = new URLSearchParams(params.toString());
  sp.set("sort", field);
  sp.set("dir", active && dir === "desc" ? "asc" : "desc");
  sp.delete("page");
  const Icon = active ? (dir === "desc" ? ArrowDown : ArrowUp) : ArrowUpDown;
  return (
    <TableHead className={className} aria-sort={active ? (dir === "desc" ? "descending" : "ascending") : "none"}>
      <Link href={`${pathname}?${sp.toString()}`} scroll={false} className="inline-flex items-center gap-1 hover:text-foreground">
        {label}
        <Icon className={cn("size-3.5", !active && "opacity-40")} aria-hidden />
      </Link>
    </TableHead>
  );
}

function toInitial(t: TransactionRowDTO, today?: string): TransactionFormInitial {
  return {
    date: today ?? t.date,
    description: t.description,
    amount: t.amount,
    type: t.type,
    status: today ? "CLEARED" : t.status,
    accountId: t.accountId,
    destinationAccountId: t.destinationAccountId,
    categoryId: t.categoryId,
    subcategoryId: t.subcategoryId,
    paymentMethod: t.paymentMethod as TransactionFormInitial["paymentMethod"],
    notes: t.notes,
    isExtraordinary: t.isExtraordinary,
    goalId: t.goalId,
    installmentMonths: today ? null : t.installmentMonths,
  };
}

export function TransactionTable({ rows, options, today }: { rows: TransactionRowDTO[]; options: TransactionFormOptions; today: string }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<{ id: string | null; initial: TransactionFormInitial } | null>(null);
  const [confirm, setConfirm] = useState<string[] | null>(null);
  const [pending, start] = useTransition();

  const selectable = rows.filter((r) => !r.locked);
  const allSelected = selectable.length > 0 && selectable.every((r) => selected.has(r.id));
  const toggle = (id: string) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  function bulk(payload: Record<string, unknown>) {
    start(async () => {
      const r = await bulkTransactionAction({ ...payload, ids: [...selected] });
      if (r.ok) {
        toast.success(r.message);
        setSelected(new Set());
      } else toast.error(r.error);
    });
  }

  const expenseCategories = options.categories.filter((c) => c.kind === "EXPENSE");
  const incomeCategories = options.categories.filter((c) => c.kind === "INCOME");

  return (
    <>
      {selected.size > 0 && (
        <div className="sticky top-14 z-10 mb-2 flex flex-wrap items-center gap-2 rounded-md border bg-popover px-3 py-2 text-sm shadow-sm" role="region" aria-label="Acciones en lote">
          <span className="font-medium tabular">{selected.size} seleccionado(s)</span>
          <div className="flex-1" />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline" disabled={pending}><Tag /> Categorizar</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-80 overflow-y-auto">
              {[...expenseCategories, ...incomeCategories].map((c) => (
                <DropdownMenuItem key={c.id} onSelect={() => bulk({ action: "categorize", categoryId: c.id })}>
                  <span className="size-2 rounded-full" style={{ backgroundColor: c.color }} /> {c.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline" disabled={pending}><CheckCircle2 /> Estado</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {(["CLEARED", "PENDING", "VOID"] as const).map((s) => (
                <DropdownMenuItem key={s} onSelect={() => bulk({ action: "status", status: s })}>{TRANSACTION_STATUS_LABEL[s]}</DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button size="sm" variant="outline" className="text-negative" disabled={pending} onClick={() => setConfirm([...selected])}>
            <Trash2 /> Eliminar
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label="Limpiar selección" onClick={() => setSelected(new Set())}><X /></Button>
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-10 pl-4">
                <Checkbox
                  checked={allSelected ? true : selected.size > 0 ? "indeterminate" : false}
                  onCheckedChange={(c) => setSelected(c ? new Set(selectable.map((r) => r.id)) : new Set())}
                  aria-label="Seleccionar todos"
                />
              </TableHead>
              <SortHeader field="date" label="Fecha" className="w-[110px]" />
              <SortHeader field="description" label="Descripción" />
              <TableHead className="hidden lg:table-cell">Categoría</TableHead>
              <TableHead className="hidden md:table-cell">Cuenta</TableHead>
              <TableHead className="hidden xl:table-cell">Tipo</TableHead>
              <SortHeader field="amount" label="Monto" className="text-right [&>a]:justify-end" />
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((t) => {
              const sign = displaySign(t);
              const amount = sign === "out" ? `-${t.amount.replace(/^-/, "")}` : t.amount.replace(/^-/, "");
              return (
                <TableRow key={t.id} data-state={selected.has(t.id) ? "selected" : undefined} className={cn(t.status === "VOID" && "opacity-55")}>
                  <TableCell className="pl-4">
                    <Checkbox checked={selected.has(t.id)} disabled={t.locked} onCheckedChange={() => toggle(t.id)} aria-label={`Seleccionar ${t.description}`} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground tabular">{formatDate(t.date)}</TableCell>
                  <TableCell className="max-w-[280px]">
                    <div className="flex items-center gap-1.5">
                      <span className={cn("truncate font-medium", t.status === "VOID" && "line-through")}>{t.description}</span>
                      {t.recurring && <Repeat className="size-3.5 shrink-0 text-muted-foreground" aria-label="Recurrente" />}
                      {t.installmentMonths && <Badge variant="outline" className="shrink-0">{t.installmentMonths} MSI</Badge>}
                      {t.isExtraordinary && <Badge variant="outline" className="shrink-0">Extra</Badge>}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {t.status !== "CLEARED" && <span className={t.status === "PENDING" ? "text-warning" : ""}>{TRANSACTION_STATUS_LABEL[t.status]} · </span>}
                      <span className="lg:hidden">{t.categoryName ?? TRANSACTION_TYPE_LABEL[t.type]}</span>
                      <span className="hidden lg:inline">{t.subcategoryName ?? ""}</span>
                    </div>
                  </TableCell>
                  <TableCell className="hidden lg:table-cell">
                    {t.categoryName ? (
                      <span className="flex items-center gap-2"><span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: t.categoryColor ?? undefined }} />{t.categoryName}</span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="hidden max-w-[220px] md:table-cell">
                    <span className="flex items-center gap-2 truncate">
                      <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: t.accountColor }} />
                      <span className="truncate">{t.accountName}{t.destinationName ? ` → ${t.destinationName}` : ""}</span>
                    </span>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground xl:table-cell">{TRANSACTION_TYPE_LABEL[t.type]}</TableCell>
                  <TableCell className="text-right font-medium">
                    <Money value={amount} signed={sign === "in"} tone={sign === "in" ? "auto" : "none"} />
                  </TableCell>
                  <TableCell className="pr-3">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={`Acciones de ${t.description}`}><MoreHorizontal /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-48">
                        {t.locked ? (
                          <DropdownMenuItem asChild><Link href="/deudas"><Pencil /> Editar en Deudas</Link></DropdownMenuItem>
                        ) : (
                          <>
                            <DropdownMenuItem onSelect={() => setEditing({ id: t.id, initial: toInitial(t) })}><Pencil /> Editar</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => setEditing({ id: null, initial: toInitial(t, today) })}><Copy /> Duplicar con fecha de hoy</DropdownMenuItem>
                            <DropdownMenuSub>
                              <DropdownMenuSubTrigger><CheckCircle2 /> Cambiar estado</DropdownMenuSubTrigger>
                              <DropdownMenuSubContent>
                                {(["CLEARED", "PENDING", "VOID"] as const).filter((s) => s !== t.status).map((s) => (
                                  <DropdownMenuItem
                                    key={s}
                                    onSelect={() =>
                                      start(async () => {
                                        const r = await bulkTransactionAction({ action: "status", status: s, ids: [t.id] });
                                        if (r.ok) toast.success(r.message);
                                        else toast.error(r.error);
                                      })
                                    }
                                  >
                                    {TRANSACTION_STATUS_LABEL[s]}
                                  </DropdownMenuItem>
                                ))}
                              </DropdownMenuSubContent>
                            </DropdownMenuSub>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="destructive" onSelect={() => setConfirm([t.id])}><Trash2 /> Eliminar</DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <TransactionFormDialog
        open={!!editing}
        onOpenChange={(o) => !o && setEditing(null)}
        transactionId={editing?.id}
        initial={editing?.initial}
        options={options}
        today={today}
      />
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm && confirm.length > 1 ? `¿Eliminar ${confirm.length} movimientos?` : "¿Eliminar este movimiento?"}
        description="Los saldos de las cuentas se recalcularán. Esta acción no se puede deshacer."
        confirmLabel="Eliminar"
        onConfirm={async () => {
          const r = await bulkTransactionAction({ action: "delete", ids: confirm ?? [] });
          if (r.ok) {
            toast.success(r.message);
            setSelected(new Set());
          } else toast.error(r.error);
          return r.ok;
        }}
      />
    </>
  );
}

export function NewTransactionButton({ options, today, label = "Nuevo movimiento" }: { options: TransactionFormOptions; today: string; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>{label}</Button>
      <TransactionFormDialog open={open} onOpenChange={setOpen} options={options} today={today} />
    </>
  );
}
