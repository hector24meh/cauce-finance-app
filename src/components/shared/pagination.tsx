import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";

/** Paginación por URL (funciona sin JS y conserva los filtros activos). */
export function Pagination({
  page,
  pageCount,
  total,
  pageSize,
  basePath,
  params,
}: {
  page: number;
  pageCount: number;
  total: number;
  pageSize: number;
  basePath: string;
  params: Record<string, string | undefined>;
}) {
  const href = (p: number) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) sp.set(k, v);
    sp.set("page", String(p));
    return `${basePath}?${sp.toString()}`;
  };
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return (
    <nav className="flex items-center justify-between gap-4 px-1 py-3 text-sm" aria-label="Paginación">
      <p className="text-muted-foreground tabular">
        {formatNumber(from)}–{formatNumber(to)} de {formatNumber(total)}
      </p>
      <div className="flex items-center gap-1.5">
        {page > 1 ? (
          <Button asChild variant="outline" size="sm"><Link href={href(page - 1)} aria-label="Página anterior"><ChevronLeft /> Anterior</Link></Button>
        ) : (
          <Button variant="outline" size="sm" disabled><ChevronLeft /> Anterior</Button>
        )}
        <span className="px-2 text-muted-foreground tabular">{page} / {pageCount}</span>
        {page < pageCount ? (
          <Button asChild variant="outline" size="sm"><Link href={href(page + 1)} aria-label="Página siguiente">Siguiente <ChevronRight /></Link></Button>
        ) : (
          <Button variant="outline" size="sm" disabled>Siguiente <ChevronRight /></Button>
        )}
      </div>
    </nav>
  );
}
