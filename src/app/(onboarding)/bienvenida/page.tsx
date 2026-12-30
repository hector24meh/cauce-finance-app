import type { Metadata } from "next";
import { gmailConfigured, outlookConfigured } from "@/config/env";
import { ONBOARDING_STEPS, type OnboardingStep, SETTINGS_RETURN } from "@/config/onboarding";
import { OnboardingWizard } from "@/components/onboarding/onboarding-wizard";
import { getUserContext } from "@/lib/auth/context";
import { toISODate } from "@/lib/dates";
import { getOnboarding, onboardingSummary } from "@/services/onboarding-service";

export const metadata: Metadata = { title: "Configura tu perfil financiero" };

const PROVIDER = { gmail: "Gmail", outlook: "Outlook" } as const;

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ paso?: string; conectado?: string; error?: string; desde?: string }> }) {
  const { user, today } = await getUserContext();
  const sp = await searchParams;
  const [state, summary] = await Promise.all([getOnboarding(user.id, today), onboardingSummary(user.id, today)]);
  // ?paso= sólo acepta pasos válidos (p. ej. al volver de autorizar el correo).
  const requested = ONBOARDING_STEPS.includes(sp.paso as OnboardingStep) ? (sp.paso as OnboardingStep) : null;
  // Desde Configuración se abre sólo la sección elegida (cualquiera salvo el resumen).
  const fromSettings = sp.desde === "configuracion" && !!requested && requested !== "resumen";
  const initialStep = requested && (fromSettings || state.steps.includes(requested)) ? requested : state.step;
  const notice = sp.conectado
    ? { kind: "ok" as const, text: `${PROVIDER[sp.conectado as keyof typeof PROVIDER] ?? "Correo"} conectado. Revisaremos tus avisos bancarios.` }
    : sp.error
      ? { kind: "error" as const, text: sp.error === "cancelado" ? "Cancelaste la autorización del correo." : sp.error.startsWith("no-configurado") ? "La conexión con ese proveedor no está habilitada en este servidor." : sp.error === "estado-invalido" ? "La autorización expiró; vuelve a intentarlo." : sp.error.slice(0, 200) }
      : null;
  return (
    <OnboardingWizard
      state={state}
      summary={summary}
      today={toISODate(today)}
      timeZone={user.timezone}
      configured={{ GMAIL: gmailConfigured, OUTLOOK: outlookConfigured }}
      initialStep={initialStep}
      notice={notice}
      returnTo={fromSettings ? SETTINGS_RETURN : null}
    />
  );
}
