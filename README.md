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
cuenta, el asistente de bienvenida recuerde conectar el correo en su paso «Correo».
Las cuentas creadas antes de esta función se marcaron como verificadas.

En desarrollo, sin SMTP configurado, los correos (código de activación y recuperación de contraseña)
se imprimen en la consola del servidor. Con `MAIL_OUTBOX_DIR=".mail-outbox"` se guardan como archivos
JSON en esa carpeta (así funcionan las pruebas E2E).

## Asistente de bienvenida y recorrido guiado

Al activar su cuenta, cada usuario entra al asistente `/bienvenida` (7 pasos como máximo; se guarda al avanzar y se retoma donde se quedó, incluso tras cerrar sesión):

1. **Cómo empezar**: importar estados de cuenta (con consentimiento explícito) o empezar desde hoy.
2. **Cuentas**: al menos una cuenta bancaria, digital o de efectivo con su saldo de hoy.
3. **Estados de cuenta** (sólo si eligió importar): varios PDF a la vez, con vista previa y corrección antes de guardar. Se detectan PDF protegidos, escaneados (sin texto: no hay OCR) y en una moneda distinta de MXN.
4. **Ingresos**: nómina semanal (día de la semana), quincenal (15 y último día, 10 y 25 o días propios), mensual (día del mes; en meses cortos se usa el último día) u otra periodicidad; fijos o variables, y fuentes adicionales (bonos, comisiones). Cada pago se anota como **pendiente** en su fecha y no cuenta como dinero disponible hasta confirmarse.
5. **Pagos fijos**: plantillas (renta, auto, servicios, suscripciones, tarjeta…), día de pago, frecuencia, cuenta, método opcional y recordatorio propio. Si se importó historial, se sugieren ingresos y pagos que se repiten (sólo se guardan al confirmarlos).
6. **Correo**: conexión opcional de una o varias cuentas (Outlook/Hotmail y Gmail vía OAuth), con regreso al asistente al autorizar.
7. **Resumen**: frecuencia y próxima nómina, ingreso mensual, pagos fijos, dinero comprometido, correos e historial; los datos que faltan se muestran como estado vacío.

Las cuentas creadas antes de esta versión se marcan como configuradas (migración `onboarding_tour`). Al terminar el asistente se inicia un recorrido guiado por el inicio; se puede omitir, cerrar con `Esc` y repetir desde **Ayuda y tutorial** (barra lateral), que también ofrece el recorrido del módulo actual, preguntas frecuentes (`/ayuda`) e instrucciones. Cada página tiene un icono `?` junto al título con su recorrido corto. En **Configuración › Perfil financiero** se modifica todo lo capturado.

## Notificaciones bancarias por correo

En **Transacciones › Correos bancarios**, Cauce lee los avisos de compras, cargos y depósitos que
envían los bancos y los propone como movimientos en una bandeja de revisión. Nada se registra sin
confirmación, y lo registrado queda como *pendiente* hasta conciliarlo con el estado de cuenta.

- **Subir o pegar correos** (.eml o texto): funciona siempre, con cualquier proveedor de correo.
- **Conectar Outlook / Hotmail** (Microsoft Graph, sólo lectura) o **Gmail** (OAuth, sólo lectura):
  sincroniza automáticamente cada 30 minutos mientras la app está en uso.

Qué se lee y qué se guarda:
- Sólo se descargan correos de remitentes bancarios conocidos (`src/config/bank-emails.ts`). En Gmail el
  filtro lo aplica Google; en Outlook, Cauce lee el remitente de los correos nuevos (todas las carpetas,
  incluido "Correo no deseado") y descarga sólo los de bancos.
- **Recibos de nómina (CFDI):** también se descargan correos de cualquier remitente con XML adjunto y
  asunto de nómina/CFDI. Si el XML es un CFDI de nómina timbrado (`TipoDeComprobante="N"`), se propone
  el **neto** como ingreso en su fecha de pago (Salario › Nómina; Aguinaldo si es extraordinaria) y se
  registra **confirmado**, con percepciones y deducciones en las notas. El folio fiscal (UUID) evita
  duplicados. De RFC, CURP, NSS y cuenta no se guarda nada (de la cuenta, sólo la terminación).
- "Revisar anteriores" vuelve a revisar los últimos 90 días o el último año sin duplicar lo ya registrado.
- Se descartan sin guardarse los códigos de seguridad, avisos de acceso, promociones y estados de cuenta.
- De cada notificación se guardan sólo los campos extraídos y un extracto de 480 caracteres, nunca el
  cuerpo completo. El token de Google se guarda cifrado con AES-256-GCM y se revoca al desconectar.
- La cuenta se sugiere por los últimos 4 dígitos de la tarjeta (de crédito, o de débito configurada en
  la cuenta) y la categoría por tu historial y palabras clave.

> El lector usa reglas genéricas en español (montos, "terminación 1234", "compra en…", "recibiste…"),
> no plantillas oficiales de cada banco. Revisa la bandeja y, si un formato no se reconoce bien, ajusta
> las reglas en `src/lib/email/parse-notification.ts` con ejemplos reales (las pruebas usan correos
> sintéticos).

### Activar la conexión con Outlook / Hotmail

1. Entra a [Microsoft Entra](https://entra.microsoft.com) con tu cuenta de Microsoft. Si te pide crear un
   directorio o inquilino gratuito, acéptalo (es requisito de Microsoft para registrar aplicaciones).
2. **Aplicaciones › Registros de aplicaciones › Nuevo registro**:
   - Nombre: `Cauce`.
   - Tipos de cuenta admitidos: **Solo cuentas personales de Microsoft**.
   - URI de redirección: plataforma **Web**, `http://localhost:3000/api/email/microsoft/callback`.
3. En **Información general**, copia el **Id. de aplicación (cliente)**.
4. En **Certificados y secretos › Nuevo secreto de cliente**, crea uno y copia su **Valor** (no el
   "Id. de secreto"). Anota cuándo vence: al expirar habrá que crear otro.
5. En **Permisos de API › Agregar un permiso › Microsoft Graph › Permisos delegados**, agrega
   `Mail.Read`, `User.Read` y `offline_access`. En cuentas personales no se necesita consentimiento de
   administrador.
6. Agrega a `.env` (y `EMAIL_TOKEN_KEY` si aún no existe):
   ```bash
   MICROSOFT_CLIENT_ID="..."
   MICROSOFT_CLIENT_SECRET="..."
   EMAIL_TOKEN_KEY="$(openssl rand -base64 32)"
   ```
7. Reinicia el servidor y pulsa **Conectar Outlook** en la bandeja.

Microsoft no permite revocar el acceso desde la app en cuentas personales: al desconectar, Cauce borra
el token y además conviene retirar el permiso en https://account.live.com/consent/Manage.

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

## Estados de cuenta en PDF

En **Transacciones › Importar › Estado de cuenta en PDF** se sube el PDF original que descargas del
banco. Formatos soportados: **Tarjeta de Crédito Nu** y **cuentas de débito BBVA** (Libretón / nómina).

- **Lectura verificable:** se leen texto y posiciones del PDF (`unpdf`); en BBVA, cargos y abonos se
  distinguen por su columna. Lo leído se compara contra los totales que imprime el banco y, si no
  cuadra, se avisa antes de importar.
- **Desglose:** compras, pagos, depósitos, nómina y aguinaldo (extraordinario), transferencias propias
  (detectadas por tu nombre, van a la cuenta del otro banco), pagos a terceros y retiros (a la cuenta
  de efectivo, si existe).
- **Compras a meses (Nu):** cada plan se registra una vez por su monto total con su plazo; las
  mensualidades del estado de cuenta se omiten porque Cauce las programa en la tarjeta.
- **Conciliación:** lo que ya llegó por correo o registraste a mano (mismo monto, cuenta y fecha a ±4
  días) no se duplica; los pendientes que coinciden se confirman. Se muestra el saldo al corte del
  banco y el de Cauce antes y después de importar.
- **Tarjeta:** se guarda el corte del banco (pago para no generar intereses, pago mínimo con meses,
  deuda total) y se proponen día de corte, plazo de pago, límite y tasa (límite y tasa sólo si es el
  estado de cuenta más reciente). Los cortes que calcula Cauce después de esa fecha se recalculan.
- **Seguro y reversible:** el PDF no se guarda (sólo su SHA-256, para no importarlo dos veces); RFC,
  CLABE y números de cuenta no se almacenan. "Deshacer" elimina lo creado, devuelve a pendiente lo que
  se confirmó y quita el corte del banco.
- **Correo:** Nu y BBVA no adjuntan el estado de cuenta; avisan que está disponible. Ese aviso genera
  una notificación con la fecha límite de pago y un enlace para subir el PDF.

Para agregar un banco: un detector y un lector en `src/lib/statements/` que devuelvan `ParsedStatement`,
con pruebas sobre renglones sintéticos (`tests/fixtures/statements.ts`), nunca PDF reales.

## Fotos y documentos escaneados (OCR local)

En **Movimientos › Importar › Foto o documento escaneado** (o **Deudas › Escanear contrato**) se puede tomar una foto con el celular o subir una imagen JPG/PNG/WEBP o un PDF, digital o escaneado, en español o inglés:

- **Contrato o carátula de crédito** (auto, hipoteca, personal): monto, tasa anual, CAT, plazo, frecuencia, pago, fechas de firma y primer pago, comisión por apertura e institución. Se verifica que el pago cuadre con monto, tasa y plazo y se abre el registro de la deuda prellenado.
- **Ticket o recibo**: total (no el subtotal ni el IVA), fecha, comercio y forma de pago → registro del gasto prellenado.
- **Estado de cuenta impreso** (Nu o BBVA): se lee con los mismos lectores que el PDF original y los totales del banco verifican la lectura. «Estado de cuenta en PDF» también acepta fotos y escaneos.

Cada dato muestra el renglón del documento de donde salió; nada se guarda sin confirmación. El OCR es [Tesseract](https://github.com/naptha/tesseract.js) con los modelos `spa` y `eng` incluidos en `node_modules` (sin descargas ni servicios externos, sin costo): la imagen se endereza (orientación EXIF e inclinación), se pasa a escala de grises y se lee en el servidor; no se guarda el archivo ni el texto. Dependencias nativas: `sharp` y `@napi-rs/canvas` (binarios precompilados para macOS, Linux y Windows). Límites: 10 MB por archivo y 10 páginas por PDF escaneado; las fotos HEIC del iPhone se deben compartir como JPG («Más compatible»).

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
