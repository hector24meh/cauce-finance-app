import { cookies } from "next/headers";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { AppHeader } from "@/components/layout/app-header";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { getUserContext } from "@/lib/auth/context";
import { runMaintenance } from "@/services/maintenance-service";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, today } = await getUserContext();
  // Genera movimientos recurrentes vencidos y avisos (limitado a una vez cada 10 min por usuario).
  await runMaintenance(user.id, today);
  const sidebarOpen = (await cookies()).get("sidebar_state")?.value !== "false";
  return (
    <SidebarProvider defaultOpen={sidebarOpen}>
      <AppSidebar />
      <SidebarInset className="min-w-0">
        <AppHeader user={user} />
        <main id="contenido" className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
