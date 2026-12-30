import type { ReactNode } from "react";
import { ModuleHelpButton } from "@/components/tour/help-menu";

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0 space-y-1" data-tour="page-title">
        <div className="flex items-center gap-2">
          <h1 className="text-[22px] leading-tight font-semibold">{title}</h1>
          <ModuleHelpButton />
        </div>
        {description && <p className="max-w-2xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2" data-tour="page-actions">{actions}</div>}
    </div>
  );
}
