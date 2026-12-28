import type { Metadata } from "next";
import Link from "next/link";
import { ResetPasswordForm } from "@/components/auth/auth-forms";

export const metadata: Metadata = { title: "Nueva contraseña" };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  if (!token) {
    return (
      <div className="space-y-3">
        <h1 className="text-2xl font-semibold">Enlace incompleto</h1>
        <p className="text-sm text-muted-foreground">
          El enlace no contiene un token válido.{" "}
          <Link href="/forgot-password" className="text-foreground underline underline-offset-4">
            Solicita uno nuevo
          </Link>
          .
        </p>
      </div>
    );
  }
  return <ResetPasswordForm token={token} />;
}
