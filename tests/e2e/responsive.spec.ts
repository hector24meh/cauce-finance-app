import { expect, test } from "@playwright/test";

test("navegación móvil: el sidebar se abre como panel y navega", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Correo", { exact: true }).fill("demo@cauce.mx");
  await page.getByLabel("Contraseña").fill("DemoCauce2026");
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL("/");
  await expect(page.getByRole("link", { name: "Presupuestos" })).toBeHidden();
  await page.getByRole("button", { name: "Mostrar u ocultar navegación" }).click();
  await page.getByRole("link", { name: "Presupuestos" }).click();
  await page.waitForURL(/\/presupuestos/);
  await expect(page.getByRole("heading", { level: 1, name: "Presupuestos" })).toBeVisible();
  // Sin desbordamiento horizontal en la página
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
