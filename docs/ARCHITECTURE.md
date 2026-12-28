# Cauce — Arquitectura

Cauce es un ERP financiero personal (MXN, español) construido como un monolito modular sobre Next.js.
Este documento recoge el análisis de requerimientos, las inconsistencias detectadas, las decisiones técnicas
y la organización del código.

---

## 1. Análisis de requerimientos: inconsistencias y resoluciones

| # | Inconsistencia / ambigüedad | Resolución |
|---|---|---|
| 1 | "Tarjeta de crédito" aparece como **tipo de cuenta** y como **entidad propia** (`CreditCard`). | `CreditCard` es una extensión 1:1 de `Account` (tipo `CREDIT_CARD`). El saldo vive en el libro mayor de la cuenta; la tarjeta agrega límite, fechas de corte/pago y tasa. Sin duplicar saldos. |
| 2 | "Pago de tarjeta" y "Aportación a meta" se listan como tipos de movimiento, pero contablemente son **transferencias**. | Son tipos propios (para reporteo y UX) pero con semántica de transferencia: mueven saldo entre cuentas y **nunca** cuentan como ingreso ni gasto. |
| 3 | El pago de una deuda mezcla capital (reduce pasivo) e intereses (gasto). La lista de tipos no incluye "pago de deuda". | Se agrega `DEBT_PAYMENT`. Un `DebtPayment` genera **dos** transacciones ligadas: capital (`DEBT_PAYMENT`, no es gasto) e intereses (`EXPENSE`, categoría "Intereses y comisiones"). Así las agregaciones de gasto son siempre `SUM(EXPENSE) − SUM(REFUND)` sin casos especiales. |
| 4 | Compras a meses sin intereses (MSI): ¿el gasto se reconoce al comprar o mensualmente? | **Base devengado**: el gasto completo se reconoce en la fecha de compra (es cuando se consume). El plan `Installment` modela la **obligación de efectivo** mensual, que alimenta flujo de efectivo, calendario de pagos y pago para no generar intereses. |
| 5 | "Saldo actual" como campo vs. "evitar duplicar información". | El saldo **no se almacena**: se calcula como `saldo inicial + Σ efectos de transacciones confirmadas` mediante agregación SQL indexada. Una sola fuente de verdad, auditable, imposible de desincronizar. |
| 6 | Transacciones pendientes vs. confirmadas. | Estados `PENDING`, `CLEARED`, `VOID`. Saldos, KPIs y análisis usan sólo `CLEARED`. `PENDING` se muestra como "saldo proyectado" y entra en el flujo de efectivo futuro. `VOID` se conserva para auditoría pero no tiene efecto. |
| 7 | "Ajuste de saldo" necesita dirección (+/−), pero los montos deben ser positivos. | `amount > 0` para todos los tipos excepto `ADJUSTMENT`, cuyo signo indica la dirección (restricción `CHECK` en SQL). Los ajustes no son ingreso ni gasto. |
| 8 | Fondo de emergencia aparece como meta y como métrica (cobertura de emergencia). | Meta con `kind = EMERGENCY_FUND`; la cobertura usa su monto acumulado y los gastos **esenciales** (bandera `isEssential` en categoría). |
| 9 | Zona horaria configurable vs. fechas de transacción. | Las transacciones usan `DATE` (fecha calendario, sin hora): un movimiento pertenece a un día, no a un instante. La zona horaria del usuario sólo define "hoy" y los cortes de mes. Elimina errores de cambio de mes/año por UTC. |
| 10 | "Auth.js preferentemente" + recuperación de contraseña con credenciales. | Auth.js desaconseja el proveedor Credentials, no soporta sesiones en BD con él y no incluye recuperación de contraseña. Se implementa autenticación propia mínima y auditada: Argon2id, sesiones en BD con token hasheado (SHA-256), cookie `httpOnly`/`SameSite=Lax`/`Secure`, rotación y revocación. Es menos código "mágico" y más mantenible. |
| 11 | Ingresos extraordinarios afectan estabilidad de ingresos. | Bandera `isExtraordinary` en transacción; se excluye del cálculo de estabilidad y de la línea base de proyecciones. |
| 12 | Reembolsos. | `REFUND` incrementa el saldo y **resta** del gasto de su categoría (gasto neto). |

## 2. Estilo arquitectónico

Monolito modular (sin microservicios). Capas:

```
UI (app/, components/)          → Server Components para lectura, Client Components sólo para interacción
  ↓ llama
Features (features/<módulo>/)   → Server Actions + schemas Zod por módulo (frontera de validación)
  ↓ llama
Services (services/)            → reglas de negocio; orquestan repositorios dentro de transacciones
  ↓ llama
Repositories (repositories/)    → acceso a datos Prisma, SIEMPRE filtrado por userId
  ↓
PostgreSQL

lib/finance/                     → funciones financieras puras (sin I/O): dinero, amortización, MSI,
                                   proyecciones, score, anomalías. 100% probadas con unit tests.
```

Reglas:
- Ningún componente accede a Prisma directamente.
- Todo repositorio recibe `userId` como primer argumento; no existe una consulta financiera sin él.
- Toda entrada del cliente se valida con Zod en el servidor (las validaciones de cliente son sólo UX).
- El dinero viaja como `Decimal` en servidor y como `string` hacia el cliente; nunca `number` para persistir.

## 3. Estructura de carpetas

```
src/
  app/                  rutas (App Router): (auth)/ y (app)/ con layout protegido; api/ para exportaciones
  components/
    ui/                 primitivas shadcn/ui
    layout/             sidebar, header, filtros globales
    shared/             KPI, estados vacíos, tablas, formato monetario
    dashboard/ transactions/ accounts/ budgets/ cards/ debts/ goals/ analytics/ forecasts/ reports/
  features/             server actions por módulo
  services/             lógica de negocio con I/O
  repositories/         acceso a datos
  lib/
    finance/            cálculo financiero puro
    auth/               sesiones, hashing, rate limiting
    db.ts               cliente Prisma
  schemas/              Zod
  types/  hooks/  utils/  config/
prisma/  schema.prisma  migrations/  seed.ts
tests/   unit/  integration/  e2e/
```

## 4. Seguridad (resumen)

- Contraseñas: Argon2id (`@node-rs/argon2`).
- Sesión: token aleatorio de 32 bytes; en BD sólo su hash SHA-256; expiración deslizante de 30 días.
- `middleware.ts` hace la verificación optimista (cookie presente); la verificación real ocurre en el servidor (`requireUser`) en cada layout, acción y ruta API.
- CSRF: Server Actions de Next validan `Origin`; las rutas API mutables también validan `Origin`. Cookie `SameSite=Lax`.
- SQL injection: sólo Prisma con consultas parametrizadas (`$queryRaw` con tagged templates).
- XSS: React escapa por defecto; no se usa `dangerouslySetInnerHTML` con datos de usuario; cabeceras CSP.
- Rate limiting persistente en PostgreSQL (funciona con múltiples instancias) para login, registro y recuperación.
- No se almacenan números completos de tarjeta, CVV ni credenciales bancarias: sólo los últimos 4 dígitos opcionales.
- `AuditLog` registra altas/bajas/cambios sin almacenar secretos.

## 5. Sistema visual

- Nombre: **Cauce** (el canal por donde fluye el dinero).
- Tipografía: Inter (UI) con cifras tabulares para montos; Inter Tight para títulos.
- Paleta: neutros cálidos (tinta sobre papel), un acento verde pino sobrio para acciones y positivos,
  rojo ladrillo para negativos/alertas, ámbar para advertencias. Sin gradientes ni neón.
- Radios pequeños (6px), bordes de 1px, sombras sólo en elementos flotantes.
- Densidad media: tablas compactas, KPIs como franjas en lugar de tarjetas sueltas.
- Modo claro y oscuro con las mismas relaciones de contraste.

## 6. Decisiones de implementación relevantes

- **Fechas en SQL crudo**: las fechas de negocio se envían a PostgreSQL como texto `YYYY-MM-DD`
  (`sqlDate()` en `repositories/ledger-repository.ts`), nunca como `Date`. Un `Date` viaja como instante
  y PostgreSQL lo convierte con la zona horaria de la sesión, lo que desplazaba los rangos un día en
  UTC−6. Hay una prueba de regresión en `tests/integration/date-boundaries.test.ts`.
- **Saldos derivados**: ninguna tabla guarda "saldo actual"; todo se reconstruye del libro mayor con
  agregaciones indexadas por `(userId, accountId, date)`.
- **Estados de cuenta**: se generan de forma idempotente al cerrar cada ciclo (restricción única por
  tarjeta y fecha de corte) y se conservan como fotografía histórica.
- **Mantenimiento sin cron**: `runMaintenance` (recurrentes vencidos, cortes y avisos) se ejecuta al
  navegar, como máximo cada 10 minutos por usuario, reutilizando el rate limiter atómico.
- **Importación**: el archivo se parsea en servidor (sólo valores, sin evaluar fórmulas); el análisis
  no escribe nada; la confirmación vuelve a validar cada fila en servidor y agrupa todo en un lote
  que puede revertirse.
- **Gráficas**: Recharts se carga de forma diferida (`next/dynamic`); cada gráfica ofrece vista de
  tabla y leyenda, y la paleta categórica está validada para daltonismo y contraste en ambos temas.
- **Notificaciones bancarias por correo**: un único lector (`lib/email/parse-notification.ts`) procesa
  tanto los correos de Gmail (descargados en formato RFC 822) como los `.eml` subidos o pegados, así que
  ambas vías se comportan igual. El acceso a Gmail es OAuth con PKCE y alcance de sólo lectura; el
  refresh token se guarda cifrado (AES-256-GCM, `lib/secret-box.ts`) con una llave fuera de la base.
  Sólo se persisten los campos extraídos de notificaciones de movimientos; los códigos de seguridad y
  el correo no bancario nunca se guardan. Lo registrado entra como `PENDING` para que una compra
  cancelada no altere saldos confirmados.
- **Verificación de correo**: el registro crea la cuenta sin activar y envía un código de 6 dígitos
  (`randomInt` criptográfico). En la base sólo se guarda `sha256(userId:código)`; el código es de un
  solo uso, vence en 10 minutos y admite 5 intentos. `requireUser()` y `apiUser()` exigen la cuenta
  verificada; sólo la pantalla `/verificar` usa `requireSession()`.
