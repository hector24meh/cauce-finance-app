import { redirect } from "next/navigation";
import { Logo } from "@/components/layout/logo";
import { requireSession } from "@/lib/auth/session";

/** Área para sesiones sin correo verificado: sólo la pantalla de activación. */
export default async function VerifyLayout({ children }: { children: React.ReactNode }) {
  const user = await requireSession();
  if (user.emailVerifiedAt) redirect("/");
  return (
    <div className="flex min-h-svh flex-col px-6 py-8 sm:px-12">
      <Logo />
      <main className="flex flex-1 items-center justify-center py-10">
        <div className="w-full max-w-[400px]">{children}</div>
      </main>
    </div>
  );
}
