import { createCanvas } from "@napi-rs/canvas";
import { expect, test } from "@playwright/test";
import { expectToast, pick, registerFreshUser } from "./helpers";

/** "Foto" SINTÉTICA de un documento impreso (texto ficticio). */
function photo(lines: string[]) {
  const c = createCanvas(1240, 140 + lines.length * 64);
  const g = c.getContext("2d");
  g.fillStyle = "#f6f3ec";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#1b1b1b";
  g.font = "32px sans-serif";
  lines.forEach((t, i) => g.fillText(t, 70, 100 + i * 64));
  return c.toBuffer("image/jpeg");
}

test("foto de un contrato de crédito y de un ticket: Cauce los entiende y los registra al confirmar", async ({ page }) => {
  test.setTimeout(120_000);
  await registerFreshUser(page, "ocr");
  await page.goto("/cuentas");
  await page.getByRole("button", { name: "Crear primera cuenta" }).click();
  await page.getByLabel("Nombre").fill("Nómina");
  await page.getByLabel("Saldo inicial").fill("20000");
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await expectToast(page, "Cuenta creada");

  // Contrato del auto
  await page.goto("/transacciones/importar");
  await page.getByLabel("Seleccionar foto o PDF").setInputFiles({
    name: "contrato.jpg",
    mimeType: "image/jpeg",
    buffer: photo(["FINANCIERA EJEMPLO S.A.", "CARÁTULA DEL CRÉDITO AUTOMOTRIZ", "Monto del crédito: $250,000.00", "Tasa de interés anual fija: 13.50%", "Plazo: 48 meses", "Pago mensual: $6,768.75", "Fecha de firma: 15/01/2027", "Fecha del primer pago: 15/02/2027"]),
  });
  const section = page.locator("#documento");
  await expect(section.getByText("Crédito automotriz", { exact: true })).toBeVisible({ timeout: 60_000 });
  const data = section.getByRole("definition");
  await expect(data.filter({ hasText: "$250,000.00" })).toBeVisible();
  await expect(data.filter({ hasText: "13.50 %" })).toBeVisible();
  await expect(data.filter({ hasText: "48 pagos mensuales" })).toBeVisible();
  await section.getByText("De dónde salió cada dato").click();
  await expect(section.getByText(/«Tasa de interés anual fija: 13.50%»/)).toBeVisible();
  await section.getByRole("button", { name: "Revisar y registrar la deuda" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Monto original")).toHaveValue("250000.00");
  await expect(dialog.getByLabel("Tasa anual (%)")).toHaveValue("13.50");
  await expect(dialog.getByLabel("Plazo (número de pagos)")).toHaveValue("48");
  await expect(dialog.getByLabel("Primer pago")).toHaveValue("2027-02-15");
  await dialog.getByRole("button", { name: "Guardar" }).click();
  await expectToast(page, "Deuda registrada");
  await page.goto("/deudas");
  await expect(page.getByRole("link", { name: /Crédito automotriz/ }).first()).toBeVisible();

  // Ticket de compra
  await page.goto("/transacciones/importar");
  await page.getByLabel("Seleccionar foto o PDF").setInputFiles({
    name: "ticket.jpg",
    mimeType: "image/jpeg",
    buffer: photo(["TIENDA DE EJEMPLO", "FECHA 28/12/2026", "SUBTOTAL 63.36", "IVA 10.14", "TOTAL $73.50", "EFECTIVO 100.00", "CAMBIO 26.50", "GRACIAS POR SU COMPRA"]),
  });
  await expect(section.getByText(/Ticket o recibo/)).toBeVisible({ timeout: 60_000 });
  await section.getByRole("button", { name: "Revisar y registrar el gasto" }).click();
  await expect(page.getByRole("dialog").getByLabel("Monto")).toHaveValue("73.50");
  await expect(page.getByRole("dialog").getByLabel("Fecha")).toHaveValue("2026-12-28");
  await pick(page, "Categoría", "Alimentación");
  await page.getByRole("dialog").getByRole("button", { name: "Registrar" }).click();
  await expectToast(page, "Movimiento registrado");

  // Archivo que no es PDF ni imagen
  await page.getByRole("button", { name: "Otro documento" }).click();
  await page.getByLabel("Seleccionar foto o PDF").setInputFiles({ name: "notas.jpg", mimeType: "image/jpeg", buffer: Buffer.from("no es una imagen") });
  await expect(section.getByRole("alert")).toContainText("Formato no compatible");
});
