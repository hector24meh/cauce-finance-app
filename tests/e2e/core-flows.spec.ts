import { expect, test } from "@playwright/test";
import { expectToast, pick, registerFreshUser } from "./helpers";

test("cuentas, transacciones y dashboard con datos reales", async ({ page }) => {
  await registerFreshUser(page, "flow");

  // Crear cuenta bancaria
  await page.goto("/cuentas");
  await page.getByRole("button", { name: "Crear primera cuenta" }).click();
  await page.getByLabel("Nombre").fill("Nómina");
  await page.getByLabel("Saldo inicial").fill("10000");
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await expectToast(page, "Cuenta creada");

  // Crear tarjeta de crédito
  await page.getByRole("button", { name: "Nueva cuenta" }).click();
  await page.getByLabel("Nombre").fill("Tarjeta Oro");
  await pick(page, "Tipo", "Tarjeta de crédito");
  await page.getByLabel("Saldo adeudado al registrar").fill("0");
  await page.getByLabel("Límite de crédito").fill("40000");
  await page.getByLabel("Tasa de interés anual (%)").fill("42");
  await page.getByLabel("Día de corte").fill("5");
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await expectToast(page, "Cuenta creada");
  await expect(page.getByRole("link", { name: "Tarjeta Oro" })).toBeVisible();

  // Gasto con tarjeta
  await page.goto("/transacciones");
  await page.getByRole("button", { name: "Registrar movimiento" }).click();
  await page.getByLabel("Descripción").fill("Supermercado");
  await page.getByLabel("Monto").fill("1500");
  await pick(page, "Cuenta", "Tarjeta Oro");
  await pick(page, "Categoría", "Alimentación");
  await page.getByRole("button", { name: "Registrar" }).click();
  await expectToast(page, "Movimiento registrado");

  // Pago de la tarjeta (no debe ser gasto)
  await page.getByRole("button", { name: "Nuevo movimiento" }).click();
  await page.getByRole("radio", { name: "Pago de tarjeta" }).click();
  await page.getByLabel("Descripción").fill("Pago tarjeta");
  await page.getByLabel("Monto").fill("1500");
  await pick(page, "Cuenta de origen", "Nómina");
  await pick(page, "Tarjeta a pagar", "Tarjeta Oro");
  await page.getByRole("button", { name: "Registrar" }).click();
  await expectToast(page, "Movimiento registrado");
  await expect(page.getByText("Gasto neto").locator("..")).toContainText("$1,500.00");

  // Aviso de duplicado
  await page.getByRole("button", { name: "Nuevo movimiento" }).click();
  await page.getByLabel("Descripción").fill("Supermercado");
  await page.getByLabel("Monto").fill("1500");
  await pick(page, "Cuenta", "Tarjeta Oro");
  await pick(page, "Categoría", "Alimentación");
  await page.getByRole("button", { name: "Registrar" }).click();
  await expect(page.getByText("Posible duplicado")).toBeVisible();
  await page.getByRole("button", { name: "Cancelar" }).click();

  // Persistencia tras recargar y saldo correcto
  await page.reload();
  await expect(page.getByText("Pago tarjeta", { exact: true })).toBeVisible();
  await page.goto("/cuentas");
  await expect(page.getByRole("row", { name: /Nómina/ })).toContainText("$8,500.00");

  // Dashboard: gastos = 1,500 (el pago de tarjeta no se duplica)
  await page.goto("/");
  await expect(page.getByText("Gastos", { exact: true }).locator("xpath=ancestor::div[1]")).toContainText("$1,500.00");
  await expect(page.getByRole("heading", { name: "Ingresos vs. gastos" })).toBeVisible();

  // Eliminar con confirmación
  await page.goto("/transacciones");
  await page.getByRole("button", { name: "Acciones de Supermercado" }).click();
  await page.getByRole("menuitem", { name: "Eliminar" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Eliminar" }).click();
  await expectToast(page, "eliminado");
});
