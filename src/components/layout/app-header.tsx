import { SidebarTrigger } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { UserMenu } from "@/components/layout/user-menu";
import { NotificationBell } from "@/components/layout/notification-bell";
import type { SessionUser } from "@/lib/auth/session";
import { PrivacyToggle } from "@/components/layout/privacy-toggle";
import { QuickAdd } from "@/components/layout/quick-add";
import type { TransactionFormOptions } from "@/components/transactions/transaction-form-dialog";

export function AppHeader({ user, options, today }: { user: SessionUser; options: TransactionFormOptions; today: string }) {
  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background/85 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/70 sm:px-6">
      <a href="#contenido" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded focus:bg-background focus:px-3 focus:py-1.5 focus:text-sm">
        Saltar al contenido
      </a>
      <SidebarTrigger className="-ml-1.5" aria-label="Mostrar u ocultar navegación" />
      <Separator orientation="vertical" className="mx-1 h-5" />
      <div className="flex-1" />
      <QuickAdd options={options} today={today} />
      <PrivacyToggle />
      <NotificationBell userId={user.id} />
      <ThemeToggle />
      <UserMenu name={user.name} email={user.email} />
    </header>
  );
}
