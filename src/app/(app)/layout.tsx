import { cookies } from "next/headers";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { AppHeader } from "@/components/layout/app-header";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { getUserContext } from "@/lib/auth/context";
import { runMaintenance } from "@/services/maintenance-service";
import { getTransactionFormOptions } from "@/services/form-options-service";
import { MobileTabBar } from "@/components/layout/mobile-tab-bar";
import { toISODate } from "@/lib/dates";
import { TourProvider } from "@/components/tour/tour-provider";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, today } = await getUserContext();
  // Genera movimientos recurrentes vencidos y avisos (limitado a una vez cada 10 min por usuario).
  await runMaintenance(user.id, today);
  const [cookieStore, options] = await Promise.all([cookies(), getTransactionFormOptions(user.id)]);
  const sidebarOpen = cookieStore.get("sidebar_state")?.value !== "false";
  return (
    <TourProvider autoStart={!!user.onboardingCompletedAt && !user.tourCompletedAt && !user.tourDismissedAt} fullTourSeen={!!user.tourCompletedAt || !!user.tourDismissedAt}>
    <SidebarProvider defaultOpen={sidebarOpen}>
      <AppSidebar />
      <SidebarInset className="min-w-0">
        <AppHeader user={user} options={options} today={toISODate(today)} />
        <main id="contenido" className="mx-auto w-full max-w-[1400px] flex-1 px-4 pt-6 pb-24 sm:px-6 md:pb-8 lg:px-8 lg:py-8">
          {children}
        </main>
        <MobileTabBar />
      </SidebarInset>
    </SidebarProvider>
    </TourProvider>
  );
}
