import fs from "node:fs";
import path from "node:path";

// Usa siempre la base de datos de prueba (.env.test); nunca la de desarrollo.
const envFile = path.resolve(__dirname, "..", ".env.test");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split("\n")) {
    const m = /^([A-Z_]+)="?(.*?)"?$/.exec(line.trim());
    if (m) process.env[m[1]] = m[2];
  }
}

// Las pruebas NUNCA deben enviar correos reales: se anula cualquier SMTP del .env local
// (Prisma carga .env por su cuenta, pero no sobrescribe variables ya definidas).
for (const key of ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD"]) process.env[key] = "";
