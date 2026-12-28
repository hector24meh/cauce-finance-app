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
