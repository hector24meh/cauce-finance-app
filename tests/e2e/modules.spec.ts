import { expect, test } from "@playwright/test";
import { pick } from "./helpers";

/** Requiere el seed de demostración (npm run db:seed). */
test.describe("módulos con datos de demostración", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Correo", { exact: true }).fill("demo@cauce.mx");
    await page.getByLabel("Contraseña").fill("DemoCauce2026");
    await page.getByRole("button", { name: "Entrar" }).click();
    await page.waitForURL("/");
  });

  const PAGES: [string, string | RegExp][] = [
    ["/", /^Hola, /],
    ["/transacciones", "Movimientos"],
    ["/transacciones/recurrentes", "Movimientos recurrentes"],
    ["/transacciones/importar", "Importar estado de cuenta"],
    ["/cuentas", "Cuentas"],
    ["/presupuestos", "Presupuestos"],
    ["/tarjetas", "Tarjetas de crédito"],
    ["/deudas", "Deudas y préstamos"],
    ["/metas", "Metas de ahorro"],
    ["/flujo", "Flujo de efectivo"],
    ["/analisis", "Análisis financiero"],
    ["/proyecciones", "Proyecciones y simulador"],
    ["/reportes", "Reportes"],
    ["/notificaciones", "Notificaciones"],
    ["/configuracion", "Configuración"],
  ];

  test("todas las páginas cargan sin errores", async ({ page }) => {
    const errors: string[] = [];
    let current = "";
    page.on("pageerror", (e) => errors.push(`${current}: ${e.message.slice(0, 120)}`));
    for (const [path, heading] of PAGES) {
      current = path;
      const res = await page.goto(path);
      expect(res?.status(), path).toBe(200);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    }
    // Páginas de detalle
    await page.goto("/cuentas");
    await page.goto((await page.getByRole("link", { name: "Nómina BBVA" }).getAttribute("href"))!);
    await expect(page.getByRole("heading", { name: "Historial de movimientos" })).toBeVisible();
    await page.goto("/deudas");
    await page.goto((await page.getByRole("link", { name: /Crédito automotriz/ }).first().getAttribute("href"))!);
    await expect(page.getByRole("tab", { name: "Tabla de amortización" })).toBeVisible();
    await page.getByRole("tab", { name: "Simulador" }).click();
    await expect(page.getByText("Saldo pendiente: actual vs. simulado")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("filtros globales del dashboard cambian el periodo", async ({ page }) => {
    await pick(page, "Mes", "Todo el año");
    await expect(page.getByText(/^\d{4} · comparado contra \d{4}$/)).toBeVisible();
  });

  test("simulador recalcula en tiempo real", async ({ page }) => {
    await page.goto("/proyecciones");
    await page.getByRole("tab", { name: "Nueva mensualidad" }).click();
    const input = page.getByRole("textbox", { name: "Nueva mensualidad" });
    await input.fill("40000");
    await expect(page.getByText(/No es sostenible|Riesgoso/)).toBeVisible();
    await input.fill("500");
    await expect(page.getByText(/Asumible/)).toBeVisible();
  });

  test("exportaciones descargan archivos válidos", async ({ page }) => {
    for (const [url, type] of [
      ["/api/export/report?format=pdf", "application/pdf"],
      ["/api/export/report?format=xlsx", "spreadsheetml"],
      ["/api/export/transactions?format=csv", "text/csv"],
      ["/api/export/debts?format=xlsx", "spreadsheetml"],
      ["/api/export/projection?format=csv", "text/csv"],
      ["/api/export/budgets?format=csv", "text/csv"],
      ["/api/export/summary?format=pdf", "application/pdf"],
    ] as const) {
      const res = await page.request.get(url);
      expect(res.status(), url).toBe(200);
      expect(res.headers()["content-type"], url).toContain(type);
      expect((await res.body()).length, url).toBeGreaterThan(200);
    }
    const pdf = await page.request.get("/api/export/report?format=pdf");
    expect((await pdf.body()).subarray(0, 4).toString()).toBe("%PDF");
  });
});

test("las APIs rechazan peticiones sin sesión o de otro origen", async ({ request }) => {
  expect((await request.get("/api/export/transactions?format=csv")).status()).toBe(401);
  const res = await request.post("/api/import/parse", { headers: { origin: "https://evil.example" }, multipart: { file: { name: "a.csv", mimeType: "text/csv", buffer: Buffer.from("a,b\n1,2") } } });
  expect([401, 403]).toContain(res.status());
});
