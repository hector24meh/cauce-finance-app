import { expect, test, type Page } from "@playwright/test";
import { expectToast, PASSWORD, pick, registerFreshUser } from "./helpers";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Correo", { exact: true }).fill(email);
  await page.getByLabel("Contraseña").fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar" }).click();
}

async function logout(page: Page) {
  await page.getByRole("button", { name: "Menú de usuario" }).click();
  await page.getByRole("menuitem", { name: "Cerrar sesión" }).click();
  await page.waitForURL(/\/login/);
}

test("usuario nuevo sin historial: nómina semanal, pago fijo, omite correo, resumen y recorrido", async ({ page }) => {
  const email = await registerFreshUser(page, "onb");
  await expect(page.getByRole("heading", { level: 1, name: "¿Cómo deseas comenzar a administrar tus finanzas?" })).toBeVisible();
  await expect(page.getByText("Paso 1 de 6")).toBeVisible();
  const next = page.getByRole("button", { name: "Continuar" });
  await expect(next).toBeDisabled();
  await page.getByRole("radio", { name: /Empezar desde hoy/ }).click();
  await next.click();

  // Cuenta principal
  await expect(page.getByRole("heading", { level: 1, name: "¿Dónde tienes tu dinero?" })).toBeVisible();
  await expect(next).toBeDisabled();
  await page.getByRole("button", { name: "Agregar mi cuenta de nómina" }).click();
  await page.getByLabel("Nombre").fill("Nómina Banco");
  await page.getByLabel("Saldo inicial").fill("5000");
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await expectToast(page, "Cuenta creada");
  await expect(page.getByRole("listitem").filter({ hasText: "Nómina Banco" })).toBeVisible();
  await next.click();

  // Nómina semanal
  await expect(page.getByRole("heading", { level: 1, name: "¿Con qué frecuencia recibes tu nómina?" })).toBeVisible();
  await page.getByRole("radio", { name: /^Semanal/ }).click();
  await page.getByLabel("Monto habitual").fill("7866.20");
  await pick(page, "Día de la semana en que te pagan", "Viernes");
  await expect(page.getByText(/Próximo pago estimado/)).toBeVisible();
  await page.getByRole("button", { name: "Guardar ingreso" }).click();
  await expectToast(page, "Ingreso agregado");
  await expect(page.getByText("Cada viernes · a Nómina Banco")).toBeVisible();
  await next.click();

  // Pago fijo con plantilla
  await expect(page.getByRole("heading", { level: 1, name: "¿Tienes pagos fijos que debas realizar cada mes?" })).toBeVisible();
  await page.getByRole("button", { name: "Mensualidad del auto" }).click();
  await expect(page.getByLabel("Nombre del pago")).toHaveValue("Mensualidad del automóvil");
  await page.getByLabel("Monto").fill("8000");
  await page.getByLabel("Día de pago").fill("15");
  await page.getByRole("button", { name: "Guardar pago" }).click();
  await expectToast(page, "Pago fijo agregado");
  await expect(page.getByText("El día 15 de cada mes · desde Nómina Banco")).toBeVisible();
  await next.click();

  // Correo: omitir
  await expect(page.getByRole("heading", { level: 1, name: "¿Deseas sincronizar tu correo electrónico?" })).toBeVisible();
  await page.getByRole("button", { name: "Omitir por ahora" }).click();

  // Resumen
  await expect(page.getByRole("heading", { level: 1, name: "Tu configuración está lista" })).toBeVisible();
  await expect(page.getByText("Semanal", { exact: true })).toBeVisible();
  await expect(page.getByText("$8,000.00 · 1 pago(s)")).toBeVisible();
  await expect(page.getByText("Ninguno (puedes conectarlo después).")).toBeVisible();
  await expect(page.getByText("Empezaste desde hoy.")).toBeVisible();
  await page.getByRole("button", { name: "Comenzar a utilizar la aplicación" }).click();

  // Recorrido guiado
  await page.waitForURL("/");
  const tour = page.getByRole("dialog", { name: "Bienvenido a Cauce" });
  await expect(tour).toBeVisible();
  await page.getByRole("button", { name: "Siguiente" }).click();
  await expect(page.getByRole("dialog", { name: "Tu dinero disponible" })).toBeVisible();
  await page.getByRole("button", { name: "Anterior" }).click();
  await expect(tour).toBeVisible();
  await page.getByRole("button", { name: "Omitir tutorial" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // El recorrido descartado no reaparece y el asistente terminado no vuelve al iniciar sesión.
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: /^Hola/ })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await logout(page);
  await login(page, email);
  await page.waitForURL("/");

  // Volver a ver el tutorial desde Ayuda, y ayuda contextual de un módulo.
  await page.getByRole("button", { name: "Ayuda y tutorial" }).click();
  await page.getByRole("menuitem", { name: "Volver a ver el tutorial" }).click();
  await expect(page.getByRole("dialog", { name: "Bienvenido a Cauce" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goto("/presupuestos");
  await page.getByRole("button", { name: "Cómo usar Presupuestos" }).click();
  await expect(page.getByRole("dialog", { name: "Presupuestos" })).toBeVisible();
  await page.getByRole("button", { name: "Cerrar recorrido" }).click();

  // Calendario financiero con la nómina esperada y el pago fijo.
  await page.goto("/flujo");
  const calendar = page.locator("[data-tour=calendar]");
  await expect(calendar.getByRole("link").filter({ hasText: /Nómina.*Ingreso esperado/ }).first()).toBeVisible();
  await expect(calendar.getByRole("link").filter({ hasText: "Mensualidad del automóvil" }).first()).toBeVisible();
});

test("abandona el asistente y lo retoma donde se quedó", async ({ page }) => {
  const email = await registerFreshUser(page, "retoma");
  await page.getByRole("radio", { name: /Importar mi historial/ }).click();
  await expect(page.getByRole("button", { name: "Continuar" })).toBeDisabled(); // falta el consentimiento
  await page.getByRole("checkbox", { name: /Autorizo a Cauce/ }).check();
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByText("Paso 2 de 7")).toBeVisible(); // con importación hay un paso más
  await expect(page.getByText("Progreso guardado")).toBeVisible();

  await page.getByRole("link", { name: "Terminar después" }).click();
  await page.waitForURL("/");
  await expect(page.getByText("Tu configuración está a medias.")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0); // sin recorrido hasta terminar el asistente

  await logout(page);
  await login(page, email);
  await page.waitForURL("/bienvenida");
  await expect(page.getByRole("heading", { level: 1, name: "¿Dónde tienes tu dinero?" })).toBeVisible();
  await page.getByRole("button", { name: "Regresar" }).click();
  await expect(page.getByRole("radio", { name: /Importar mi historial/ })).toHaveAttribute("aria-checked", "true");
});

test("desde Configuración se edita sólo la sección elegida y se regresa a Configuración", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Correo", { exact: true }).fill("demo@cauce.mx");
  await page.getByLabel("Contraseña").fill("DemoCauce2026");
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL("/");
  await page.goto("/configuracion?tab=financiero");

  await page.getByRole("link", { name: /Pagos fijos/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "¿Tienes pagos fijos que debas realizar cada mes?" })).toBeVisible();
  await expect(page.getByText(/^Paso \d+ de \d+/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Regresar" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Continuar" })).toHaveCount(0);
  await page.getByRole("link", { name: "Volver a Configuración" }).first().click();
  await page.waitForURL("/configuracion?tab=financiero");
  await expect(page.getByRole("tab", { name: "Perfil financiero", selected: true })).toBeVisible();

  // El botón «atrás» del navegador también regresa a Configuración.
  await page.getByRole("link", { name: /Frecuencia de nómina/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "¿Con qué frecuencia recibes tu nómina?" })).toBeVisible();
  await page.goBack();
  await page.waitForURL("/configuracion?tab=financiero");
});
