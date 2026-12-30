import { expect, test } from "@playwright/test";
import { expectToast, pick, registerFreshUser } from "./helpers";

test("importa un estado de cuenta CSV de punta a punta y lo revierte", async ({ page }) => {
  await registerFreshUser(page, "import");
  await page.goto("/cuentas");
  await page.getByRole("button", { name: "Crear primera cuenta" }).click();
  await page.getByLabel("Nombre").fill("Banco Importado");
  // Saldo inicial al 1 de enero: los movimientos importados (marzo) son posteriores y sí lo modifican.
  await page.getByLabel("Fecha del saldo").fill("2026-01-01");
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await expectToast(page, "Cuenta creada");

  await page.goto("/transacciones/importar");
  // Esperar a que la página esté hidratada: antes de eso, el selector de archivos aún no tiene manejador.
  await page.waitForLoadState("networkidle");
  const csv = ["Fecha,Concepto,Monto", "05/03/2026,Walmart Supercenter,-845.30", "06/03/2026,Nómina empresa,15000", "06/03/2026,Nómina empresa,15000", "07/03/2026,Netflix,-299", "08/03/2026,Transferencia SPEI 123456,-500"].join("\n");
  await page.getByLabel("Seleccionar archivo").setInputFiles({ name: "estado.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(page.getByText("estado.csv · 5 filas")).toBeVisible();
  await page.getByRole("button", { name: "Validar" }).click();
  await expect(page.getByText("1 posibles duplicados")).toBeVisible();
  await expect(page.getByText("Repetida en el archivo (fila 2)")).toBeVisible();

  // La transferencia sin categoría bloquea el avance hasta asignarla
  await expect(page.getByText("1 fila(s) sin categoría")).toBeVisible();
  await pick(page, "Categoría", "Otros", page.getByRole("row", { name: /Transferencia SPEI/ }));
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByRole("button", { name: /Importar 4 movimientos/ }).click();
  await expect(page.getByText("Importación completada")).toBeVisible();

  await page.goto("/cuentas");
  await expect(page.getByRole("row", { name: /Banco Importado/ })).toContainText("$13,355.70");

  await page.goto("/transacciones/importar");
  await page.getByRole("button", { name: "Deshacer" }).first().click();
  await expectToast(page, "Importación revertida");
  await page.goto("/cuentas");
  await expect(page.getByRole("row", { name: /Banco Importado/ })).toContainText("$0.00");
});
