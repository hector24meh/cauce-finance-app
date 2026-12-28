import type { NextRequest } from "next/server";
import { PAYMENT_METHOD_LABEL, TRANSACTION_STATUS_LABEL, TRANSACTION_TYPE_LABEL } from "@/config/labels";
import { apiUser } from "@/lib/auth/api";
import { db } from "@/lib/db";
import { toISODate } from "@/lib/dates";
import { type ExportColumn, fileResponse, MONEY_FMT, toCSV, toXLSX } from "@/lib/export";
import { transactionQuerySchema } from "@/schemas/transaction";
import { audit } from "@/services/audit-service";
import { buildTransactionWhere, transactionListSelect } from "@/services/transaction-service";

const MAX_ROWS = 50_000;

export async function GET(request: NextRequest) {
  const user = await apiUser();
  if (user instanceof Response) return user;
  const params = Object.fromEntries(request.nextUrl.searchParams);
  const format = params.format === "xlsx" ? "xlsx" : "csv";
  const parsed = transactionQuerySchema.safeParse(params);
  if (!parsed.success) return Response.json({ error: "Filtros inválidos" }, { status: 400 });

  const rows = await db.transaction.findMany({
    where: buildTransactionWhere(user.id, parsed.data),
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: MAX_ROWS,
    select: transactionListSelect,
  });
  type Row = (typeof rows)[number];
  const columns: ExportColumn<Row>[] = [
    { header: "ID", value: (r) => r.id, width: 28 },
    { header: "Fecha", value: (r) => toISODate(r.date), width: 12 },
    { header: "Descripción", value: (r) => r.description, width: 36 },
    { header: "Monto", value: (r) => (format === "xlsx" ? r.amount.toNumber() : r.amount.toFixed(2)), numFmt: MONEY_FMT },
    { header: "Tipo", value: (r) => TRANSACTION_TYPE_LABEL[r.type] },
    { header: "Estado", value: (r) => TRANSACTION_STATUS_LABEL[r.status] },
    { header: "Categoría", value: (r) => r.category?.name ?? "" },
    { header: "Subcategoría", value: (r) => r.subcategory?.name ?? "" },
    { header: "Cuenta origen", value: (r) => r.account.name, width: 22 },
    { header: "Cuenta destino", value: (r) => r.destinationAccount?.name ?? "", width: 22 },
    { header: "Método de pago", value: (r) => PAYMENT_METHOD_LABEL[r.paymentMethod] },
    { header: "Notas", value: (r) => r.notes ?? "", width: 30 },
    { header: "Creado", value: (r) => r.createdAt.toISOString() },
    { header: "Modificado", value: (r) => r.updatedAt.toISOString() },
  ];
  await audit({ userId: user.id, action: "export", entity: "Transaction", metadata: { format, count: rows.length } });
  const stamp = new Date().toISOString().slice(0, 10);
  if (format === "csv") return fileResponse(toCSV(rows, columns), `transacciones-${stamp}.csv`, "csv");
  return fileResponse(await toXLSX([{ name: "Transacciones", rows, columns: columns as ExportColumn<never>[] }]), `transacciones-${stamp}.xlsx`, "xlsx");
}
