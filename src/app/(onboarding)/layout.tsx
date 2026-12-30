import { Suspense } from "react";
import { OnboardingExitLink } from "@/components/onboarding/exit-link";
import { Logo } from "@/components/layout/logo";
import { requireUser } from "@/lib/auth/session";
import { UserMenu } from "@/components/layout/user-menu";
import { ThemeToggle } from "@/components/layout/theme-toggle";

/** Asistente de bienvenida: pantalla completa, sin la navegación de la aplicación. */
export default async function OnboardingLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return (
    <div className="flex min-h-svh flex-col">
      <header className="flex h-14 items-center justify-between border-b px-4 sm:px-8">
        <Logo />
        <div className="flex items-center gap-2">
          <Suspense fallback={null}><OnboardingExitLink /></Suspense>
          <ThemeToggle />
          <UserMenu name={user.name} email={user.email} />
        </div>
      </header>
      <main id="contenido" className="flex-1 px-4 py-8 sm:px-8 sm:py-12">{children}</main>
    </div>
  );
}
