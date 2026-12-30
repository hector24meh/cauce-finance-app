import { expect, test } from "@playwright/test";
import { readVerificationCode } from "./helpers";

const email = `e2e-${Date.now()}@ejemplo.mx`;
const password = "ClaveSegura2026";

test.describe.serial("autenticación", () => {
  test("valida el formulario de registro en cliente", async ({ page }) => {
    await page.goto("/register");
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    await expect(page.getByText("Ingresa tu nombre")).toBeVisible();
    await page.getByLabel("Contraseña", { exact: true }).fill("corta");
    await page.getByLabel("Nombre").click();
    await expect(page.getByText("Mínimo 10 caracteres", { exact: true })).toBeVisible();
  });

  test("registra, exige el código de verificación, cierra sesión y vuelve a entrar", async ({ page }) => {
    await page.goto("/register");
    await page.getByLabel("Nombre").fill("Prueba E2E");
    await page.getByLabel("Correo", { exact: true }).fill(email);
    await page.getByLabel("Contraseña", { exact: true }).fill(password);
    await page.getByLabel("Confirmar contraseña").fill(password);
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    await page.waitForURL("/verificar");
    await expect(page.getByRole("heading", { name: "Activa tu cuenta" })).toBeVisible();

    // Sin verificar, la app y las APIs están bloqueadas
    await page.goto("/transacciones");
    await expect(page).toHaveURL(/\/verificar/);
    expect((await page.request.get("/api/export/transactions?format=csv")).status()).toBe(403);

    // Código incorrecto, luego el correcto
    const code = await readVerificationCode(email);
    await page.getByLabel("Código de verificación").fill(code === "000000" ? "111111" : "000000");
    await expect(page.getByText(/Código incorrecto. Te quedan 4/)).toBeVisible();
    await page.getByLabel("Código de verificación").fill(code);
    await page.waitForURL("/bienvenida");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await page.getByRole("button", { name: "Menú de usuario" }).click();
    await page.getByRole("menuitem", { name: "Cerrar sesión" }).click();
    await page.waitForURL("/login");

    await page.goto("/transacciones");
    await expect(page).toHaveURL(/\/login\?next=%2Ftransacciones/);

    await page.getByLabel("Correo", { exact: true }).fill(email);
    await page.getByLabel("Contraseña").fill(password);
    await page.getByRole("button", { name: "Entrar" }).click();
    await page.waitForURL("/transacciones");
  });

  test("rechaza credenciales incorrectas con un mensaje genérico", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Correo", { exact: true }).fill(email);
    await page.getByLabel("Contraseña").fill("incorrecta123");
    await page.getByRole("button", { name: "Entrar" }).click();
    await expect(page.getByText("Correo o contraseña incorrectos")).toBeVisible();
  });

  test("no permite registrar dos veces el mismo correo", async ({ page }) => {
    await page.goto("/register");
    await page.getByLabel("Nombre").fill("Duplicado");
    await page.getByLabel("Correo", { exact: true }).fill(email);
    await page.getByLabel("Contraseña", { exact: true }).fill(password);
    await page.getByLabel("Confirmar contraseña").fill(password);
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    await expect(page.getByText("Ya existe una cuenta con ese correo")).toBeVisible();
  });

  test("solicitud de recuperación responde igual exista o no el correo", async ({ page }) => {
    await page.goto("/forgot-password");
    await page.getByLabel("Correo", { exact: true }).fill("no-existe@ejemplo.mx");
    await page.getByRole("button", { name: "Enviar enlace" }).click();
    await expect(page.getByText("Si el correo está registrado")).toBeVisible();
  });
});
