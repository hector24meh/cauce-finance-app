export const APP_NAME = "Cauce";
export const DEFAULT_TIMEZONE = "America/Mexico_City";
export const DEFAULT_CURRENCY = "MXN";

export const SESSION_COOKIE = "cauce_session";
export const SESSION_TTL_DAYS = 30;
export const PASSWORD_RESET_TTL_MINUTES = 30;

/** Límites de intentos (ventana fija). */
export const RATE_LIMITS = {
  login: { limit: 8, windowSeconds: 15 * 60 },
  register: { limit: 5, windowSeconds: 60 * 60 },
  passwordReset: { limit: 4, windowSeconds: 60 * 60 },
  import: { limit: 20, windowSeconds: 60 * 60 },
} as const;

export const PAGE_SIZE_OPTIONS = [25, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 25;

export const TIMEZONES = [
  "America/Mexico_City",
  "America/Monterrey",
  "America/Merida",
  "America/Cancun",
  "America/Chihuahua",
  "America/Mazatlan",
  "America/Hermosillo",
  "America/Tijuana",
  "UTC",
] as const;

export const VERIFICATION = {
  codeTtlMinutes: 10,
  maxAttempts: 5,
  /** Espera mínima entre reenvíos. */
  resendCooldownSeconds: 60,
  maxSendsPerHour: 6,
} as const;
