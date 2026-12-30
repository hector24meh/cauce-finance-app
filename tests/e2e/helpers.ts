import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

/** Carpeta donde el servidor de pruebas guarda los correos (MAIL_OUTBOX_DIR). */
export const OUTBOX = path.resolve(process.env.MAIL_OUTBOX_DIR ?? ".mail-outbox");

/** Último código de verificación enviado a `email` (espera hasta 10 s). */
export async function readVerificationCode(email: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const files = (await readdir(OUTBOX).catch(() => [] as string[])).sort().reverse();
    for (const f of files) {
      const msg = JSON.parse(await readFile(path.join(OUTBOX, f), "utf8")) as { to: string; text: string };
      const m = msg.to === email ? /(\d{3}) (\d{3})/.exec(msg.text) : null;
      if (m) return m[1] + m[2];
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`No llegó el código para ${email}`);
}

export const PASSWORD = "ClaveSegura2026";

/** Reinicia el contador de registros por IP (el límite real es 5/hora y la batería registra más usuarios). */
async function resetRegisterLimit() {
  const db = new PrismaClient();
  try {
    await db.rateLimit.deleteMany({ where: { key: { startsWith: "register:" } } });
  } finally {
    await db.$disconnect();
  }
}

export async function registerFreshUser(page: Page, prefix = "e2e", options: { wantsEmailSync?: boolean } = {}) {
  await resetRegisterLimit();
  const email = `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e4)}@ejemplo.mx`;
  await page.goto("/register");
  await page.getByLabel("Nombre").fill("Usuario Prueba");
  await page.getByLabel("Correo", { exact: true }).fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Confirmar contraseña").fill(PASSWORD);
  if (options.wantsEmailSync) await page.getByRole("checkbox", { name: /Detectar mis compras/ }).check();
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await page.waitForURL("/verificar");
  await page.getByLabel("Código de verificación").fill(await readVerificationCode(email));
  // Toda cuenta nueva entra al asistente de bienvenida (el correo se conecta en uno de sus pasos).
  await page.waitForURL(/\/bienvenida/);
  return email;
}

/**
 * Selecciona una opción en un Select de Radix por su etiqueta accesible.
 * Si hay un diálogo abierto, busca el control dentro de él (las opciones viven en un portal).
 */
export async function pick(page: Page, label: string | RegExp, option: string | RegExp, scope?: Locator) {
  const dialog = page.getByRole("dialog");
  const root = scope ?? ((await dialog.count()) > 0 ? dialog : page);
  await root.getByRole("combobox", { name: label, exact: typeof label === "string" }).click();
  await page.getByRole("option", { name: option, exact: typeof option === "string" }).click();
}

export async function expectToast(page: Page, text: string | RegExp) {
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: text }).first()).toBeVisible();
}
