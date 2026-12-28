import type { Metadata } from "next";
import { VerifyEmailForm } from "@/components/auth/verify-email-form";
import { requireSession } from "@/lib/auth/session";
import { mailDeliveryMode } from "@/lib/mailer";

export const metadata: Metadata = { title: "Activa tu cuenta" };

function maskEmail(email: string) {
  const [local, domain] = email.split("@");
  return `${local.slice(0, 2)}${"•".repeat(Math.max(local.length - 2, 1))}@${domain}`;
}

export default async function VerifyPage() {
  const user = await requireSession();
  const mode = mailDeliveryMode();
  return <VerifyEmailForm email={maskEmail(user.email)} wantsEmailSync={user.wantsEmailSync} devNotice={mode === "console" ? "console" : mode === "outbox" ? "outbox" : null} />;
}
