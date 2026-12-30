/** Pasos del asistente de bienvenida, en orden. "historial" sólo aplica si eligió importar estados de cuenta. */
export const ONBOARDING_STEPS = ["inicio", "cuentas", "historial", "ingresos", "pagos", "correo", "resumen"] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

export const STEP_LABEL: Record<OnboardingStep, string> = {
  inicio: "Cómo empezar",
  cuentas: "Tus cuentas",
  historial: "Estados de cuenta",
  ingresos: "Ingresos y nómina",
  pagos: "Pagos fijos",
  correo: "Correo",
  resumen: "Resumen",
};

export function stepsFor(data: { start?: "import" | "scratch" }): OnboardingStep[] {
  return ONBOARDING_STEPS.filter((s) => s !== "historial" || data.start === "import");
}

/** Desde Configuración › Perfil financiero se edita una sola sección y se regresa aquí. */
export const SETTINGS_RETURN = "/configuracion?tab=financiero";
