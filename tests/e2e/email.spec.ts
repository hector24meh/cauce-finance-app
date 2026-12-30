import { expect, test } from "@playwright/test";
import { expectToast, pick, registerFreshUser } from "./helpers";

/** Correo SINTÉTICO (no es una plantilla real de ningún banco). */
const EML = [
  "From: Avisos <alertas@bbva.mx>",
  "Subject: Compra con tu tarjeta",
  "Date: Thu, 05 Mar 2026 21:14:00 +0000",
  `Message-ID: <e2e-${Date.now()}@example.com>`,
  "Content-Type: text/plain; charset=utf-8",
  "",
  "Realizaste una compra por $845.30 en SORIANA HIPER con tu tarjeta con terminación 1234.",
].join("\r\n");

test("bandeja de notificaciones: subir, pegar, revisar y registrar", async ({ page }) => {
  await registerFreshUser(page, "email");
  // Cuenta con terminación de débito 1234 para que la notificación se asocie sola
  await page.goto("/cuentas");
  await page.getByRole("button", { name: "Crear primera cuenta" }).click();
  await page.getByLabel("Nombre").fill("Débito BBVA");
  await page.getByLabel("Institución").fill("BBVA México");
  await page.getByLabel("Últimos 4 dígitos de la tarjeta de débito").fill("1234");
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await expectToast(page, "Cuenta creada");

  await page.goto("/transacciones/correos");
  await expect(page.getByText(/no está habilitada en este servidor|Conectar Gmail/)).toBeVisible();
  await page.getByLabel("Seleccionar correos").setInputFiles({ name: "compra.eml", mimeType: "message/rfc822", buffer: Buffer.from(EML) });
  await expect(page.getByText("Compra con tu tarjeta")).toBeVisible();
  await expect(page.getByText("•••• 1234")).toBeVisible();

  // Un código de seguridad pegado se descarta
  // La carga recarga la página: se reintenta el clic hasta que la página termine de hidratarse.
  await expect(async () => {
    await page.getByRole("button", { name: "Pegar correo" }).click();
    await expect(page.getByLabel("Remitente")).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 20_000 });
  await page.getByLabel("Remitente").fill("alertas@bbva.mx");
  await page.getByLabel("Asunto").fill("Tu código de seguridad");
  await page.getByLabel("Contenido").fill("Tu código de seguridad es 123456. No compartas este código.");
  await page.getByRole("button", { name: "Analizar" }).click();
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Se descartó: Código de seguridad" })).toBeVisible();
  await page.getByRole("button", { name: "Cancelar" }).click();

  // La cuenta se sugirió por la terminación; falta la categoría
  const row = page.getByRole("listitem").filter({ hasText: "Compra con tu tarjeta" });
  await expect(row.getByRole("combobox", { name: "Cuenta" })).toHaveText(/Débito BBVA/);
  await pick(page, "Categoría", "Alimentación", row);
  await row.getByRole("button", { name: "Registrar" }).click();
  await expectToast(page, "registrado como pendiente");

  await page.goto("/transacciones");
  await expect(page.getByText("SORIANA HIPER", { exact: true })).toBeVisible();
  await expect(page.getByText(/Pendiente ·/)).toBeVisible();
});

test("registro con la casilla de correo lleva al asistente y recuerda la conexión del correo", async ({ page }) => {
  await registerFreshUser(page, "sync", { wantsEmailSync: true });
  await expect(page.getByText(/Pediste detectar tus compras desde tu correo/)).toBeVisible();
});
