# Cauce

ERP financiero personal para México (MXN, español): libro mayor auditable, presupuestos, tarjetas
con meses sin intereses, deudas con amortización, metas, flujo de efectivo proyectado, analítica
explicable y un Financial Health Score configurable.

- **Stack**: Next.js 15 (App Router, Server Components y Server Actions) · TypeScript estricto ·
  Tailwind CSS 4 · shadcn/ui (Radix) · Recharts · React Hook Form · Zod · PostgreSQL · Prisma 6.
- **Autenticación propia**: Argon2id, sesiones en base de datos con token hasheado, recuperación de
  contraseña y rate limiting persistente.
- **Dinero exacto**: `Decimal` en todo el cálculo y `NUMERIC(14,2)` en la base; nunca punto flotante.

Documentación adicional:

| Documento | Contenido |
|---|---|
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Análisis de requerimientos, inconsistencias resueltas, capas, seguridad y sistema visual |
| [`docs/FORMULAS.md`](docs/FORMULAS.md) | Todas las fórmulas y reglas financieras |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Despliegue en producción |

---

## Requisitos

- Node.js 20.9 o superior (probado con Node 24)
- PostgreSQL 14 o superior (probado con 16)
- npm 10 o superior

## Instalación local

```bash
git clone <repo> cauce && cd cauce
npm install
cp .env.example .env        # edita DATABASE_URL
```

### Configurar PostgreSQL

**macOS (Homebrew)**

```bash
brew install postgresql@16
brew services start postgresql@16
psql -d postgres -c "CREATE ROLE cauce WITH LOGIN PASSWORD 'cauce_dev' CREATEDB;"
createdb -O cauce cauce          # base de desarrollo
createdb -O cauce cauce_test     # base de pruebas de integración
```

**Docker**

```bash
docker run -d --name cauce-db -p 5432:5432 \
  -e POSTGRES_USER=cauce -e POSTGRES_PASSWORD=cauce_dev -e POSTGRES_DB=cauce postgres:16
docker exec cauce-db createdb -U cauce cauce_test
```

Con cualquiera de las dos opciones:

```
DATABASE_URL="postgresql://cauce:cauce_dev@localhost:5432/cauce?schema=public"
```

### Migraciones y datos de demostración

```bash
npm run db:migrate     # aplica migraciones (incluye restricciones CHECK de integridad financiera)
npm run db:seed        # crea el usuario demo con 15 meses de historia coherente
npm run dev            # http://localhost:3000
```

Usuario de demostración: **demo@cauce.mx** / **DemoCauce2026** (salario de $30,000 MXN, dos cuentas
bancarias, efectivo, inversión, tarjeta de crédito con MSI, crédito automotriz, presupuestos, tres metas
y movimientos recurrentes). El seed pasa todos los datos por los servicios de la aplicación, así que
saldos, estados de cuenta, deudas y presupuestos cuadran con las mismas reglas que usa la app.

### Registro y activación de cuenta

Al crear una cuenta se envía un **código de 6 dígitos** al correo (válido 10 minutos, máximo 5
intentos, reenvío cada 60 s y hasta 6 por hora). Hasta capturarlo, la cuenta no puede usar la app ni
las APIs. En el registro, la casilla **"Detectar mis compras desde mi correo"** hace que, al activar la
cuenta, se continúe directo a conectar Gmail (o a la bandeja de correos si Gmail no está configurado).
Las cuentas creadas antes de esta función se marcaron como verificadas.

En desarrollo, sin SMTP configurado, los correos (código de activación y recuperación de contraseña)
se imprimen en la consola del servidor. Con `MAIL_OUTBOX_DIR=".mail-outbox"` se guardan como archivos
JSON en esa carpeta (así funcionan las pruebas E2E).

## Notificaciones bancarias por correo

En **Transacciones › Correos bancarios**, Cauce lee los avisos de compras, cargos y depósitos que
envían los bancos y los propone como movimientos en una bandeja de revisión. Nada se registra sin
confirmación, y lo registrado queda como *pendiente* hasta conciliarlo con el estado de cuenta.

- **Subir o pegar correos** (.eml o texto): funciona siempre, con cualquier proveedor de correo.
- **Conectar Gmail** (OAuth, sólo lectura): sincroniza automáticamente cada 30 minutos.

Qué se lee y qué se guarda:
- Sólo se consultan correos de remitentes bancarios conocidos (`src/config/bank-emails.ts`).
- Se descartan sin guardarse los códigos de seguridad, avisos de acceso, promociones y estados de cuenta.
- De cada notificación se guardan sólo los campos extraídos y un extracto de 480 caracteres, nunca el
  cuerpo completo. El token de Google se guarda cifrado con AES-256-GCM y se revoca al desconectar.
- La cuenta se sugiere por los últimos 4 dígitos de la tarjeta (de crédito, o de débito configurada en
  la cuenta) y la categoría por tu historial y palabras clave.

> El lector usa reglas genéricas en español (montos, "terminación 1234", "compra en…", "recibiste…"),
> no plantillas oficiales de cada banco. Revisa la bandeja y, si un formato no se reconoce bien, ajusta
> las reglas en `src/lib/email/parse-notification.ts` con ejemplos reales (las pruebas usan correos
> sintéticos).

### Activar la conexión con Gmail

1. En [Google Cloud Console](https://console.cloud.google.com/) crea un proyecto y habilita la
   **Gmail API**.
2. En **Pantalla de consentimiento de OAuth**, elige tipo *Externo*, agrega el alcance
   `https://www.googleapis.com/auth/gmail.readonly` y añade tu correo como **usuario de prueba**.
3. En **Credenciales › Crear credenciales › ID de cliente de OAuth**, tipo *Aplicación web*, con el URI
   de redirección `http://localhost:3000/api/email/google/callback` (y el de tu dominio en producción).
4. Copia el ID y el secreto a `.env` y genera la llave de cifrado:
   ```bash
   GOOGLE_CLIENT_ID="..."
   GOOGLE_CLIENT_SECRET="..."
   EMAIL_TOKEN_KEY="$(openssl rand -base64 32)"
   ```
5. Reinicia el servidor y pulsa **Conectar Gmail** en la bandeja.

En modo de prueba, Google sólo permite a los usuarios de prueba que agregaste. Para abrirlo al público,
`gmail.readonly` es un alcance restringido: Google exige verificación de la app y una evaluación de
seguridad anual.

## Scripts

| Script | Descripción |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm run build` / `npm start` | Build y servidor de producción |
| `npm run typecheck` | Verificación de TypeScript |
| `npm run lint` | ESLint |
| `npm test` | Pruebas unitarias e de integración (Vitest) |
| `npm run test:e2e` | Pruebas end-to-end (Playwright) |
| `npm run db:migrate` | Crear/aplicar migraciones en desarrollo |
| `npm run db:deploy` | Aplicar migraciones en producción |
| `npm run db:seed` | Datos de demostración |
| `npm run db:reset` | Reinicia la base de desarrollo (destructivo) |

## Pruebas

```bash
# Unitarias + integración (usan la base definida en .env.test, por defecto cauce_test)
cp .env.example .env.test   # apunta DATABASE_URL a cauce_test
DATABASE_URL="postgresql://cauce:cauce_dev@localhost:5432/cauce_test" npx prisma migrate deploy
npm test

# End-to-end (levanta el servidor de desarrollo con MAIL_OUTBOX_DIR si no está corriendo;
# si usas tu propio servidor, arráncalo con MAIL_OUTBOX_DIR=.mail-outbox para leer los códigos)
npx playwright install chromium
npm run test:e2e
```

- `tests/unit`: dinero, fechas, libro mayor, amortización, tarjetas y MSI, metas, presupuestos,
  proyecciones, analítica, Health Score, importación, lectura de notificaciones bancarias y cifrado.
- `tests/integration`: saldos SQL vs. lógica pura, transferencias, pagos de tarjeta sin doble conteo,
  MSI, deudas (capital/interés), presupuestos, metas, recurrentes, importación, correo bancario
  (con la API de Google simulada), bordes de mes y zona horaria, y **aislamiento de datos entre usuarios**.
- `tests/e2e`: registro e inicio de sesión, protección de rutas, flujo de cuentas → transacciones →
  dashboard, recorrido de todos los módulos, importación y bandeja de correos bancarios.

Si tienes `npm run dev` abierto, compila las verificaciones de producción en otra carpeta para no
pisar su `.next`: `NEXT_DIST_DIR=.next-verify npm run build && NEXT_DIST_DIR=.next-verify npm start`.

Las pruebas de integración se niegan a correr si `DATABASE_URL` no apunta a una base `cauce_test`.

## Estructura

```
src/
  app/            rutas: (auth) públicas, (app) protegidas, api/ (exportación, importación)
  components/     ui/ (shadcn) y componentes por módulo
  features/       Server Actions por módulo (frontera de validación)
  services/       reglas de negocio con acceso a datos
  repositories/   agregaciones SQL del libro mayor
  lib/finance/    cálculo financiero puro (sin I/O), 100 % probado
  lib/auth/       sesiones, hashing, rate limiting, CSRF
  schemas/        validación Zod
  config/         navegación, etiquetas, catálogos por defecto
prisma/           schema.prisma, migraciones, seed.ts
tests/            unit/, integration/, e2e/
docs/             arquitectura, fórmulas, despliegue
```

## Seguridad (resumen)

Contraseñas con Argon2id · verificación de correo con código de un solo uso (hasheado, con expiración
e intentos limitados) · sesiones `httpOnly`/`SameSite=Lax`/`Secure` con token aleatorio guardado
sólo como hash · revocación de sesiones al restablecer la contraseña · rate limiting atómico en
PostgreSQL · validación Zod en servidor de toda entrada · consultas parametrizadas · CSP y cabeceras de
seguridad · verificación de `Origin` en rutas API · aislamiento por `userId` en cada consulta · bitácora
de auditoría sin datos sensibles · no se almacenan números de tarjeta completos, CVV ni credenciales
bancarias · protección contra inyección de fórmulas en exportaciones CSV/Excel.
