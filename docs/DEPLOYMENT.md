# Despliegue en producción

Cauce es un monolito Next.js con PostgreSQL. No requiere servicios adicionales (colas, Redis ni cron
externo): el rate limiting vive en PostgreSQL y el mantenimiento por usuario (generar movimientos
recurrentes, cerrar estados de cuenta y crear avisos) se ejecuta al navegar, como máximo cada 10 minutos
por usuario.

## Variables de entorno

| Variable | Obligatoria | Descripción |
|---|---|---|
| `DATABASE_URL` | Sí | Cadena de conexión de PostgreSQL. Con un pooler (PgBouncer, Neon, Supabase) usa la URL del pooler y agrega `pgbouncer=true&connection_limit=1` en entornos serverless. |
| `APP_URL` | Sí | URL pública con `https://`. Se usa en los correos y para validar `Origin`. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | **Sí** | Necesario para enviar el código de activación y la recuperación de contraseña. **Sin SMTP en producción, los usuarios nuevos no pueden activar su cuenta.** Sirve cualquier proveedor SMTP (Resend, Amazon SES, Postmark, SendGrid, Mailgun). |
| `MAIL_OUTBOX_DIR` | No — no usar en producción | Sólo desarrollo y pruebas: guarda los correos como archivos en vez de enviarlos. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | No | Habilitan la conexión con Gmail. Registra `https://<dominio>/api/email/google/callback` como URI de redirección. |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT` | No | Habilitan la conexión con Outlook / Hotmail. Registra `https://<dominio>/api/email/microsoft/callback` como URI de redirección (plataforma Web). El secreto de cliente vence: renuévalo antes de su fecha. |
| `EMAIL_TOKEN_KEY` | Si usas Gmail u Outlook | 32 bytes en base64 (`openssl rand -base64 32`). Cifra los tokens de correo. Si se pierde, los usuarios deben volver a conectar Gmail. Guárdala en el gestor de secretos, nunca en la base de datos. |
| `NODE_ENV` | — | `production` (lo fija la plataforma). Activa cookies `Secure` y HSTS. |

## Opción A: Vercel + PostgreSQL administrado

1. Crea una base PostgreSQL (Neon, Supabase, RDS, Railway…) y copia la cadena de conexión.
2. Importa el repositorio en Vercel y define las variables de entorno.
3. Comando de build:
   ```bash
   npx prisma migrate deploy && npm run build
   ```
4. Despliega. Las migraciones se aplican antes del build.
5. Opcional: corre el seed una vez desde tu máquina con la URL de producción, sólo si quieres el
   usuario demo (`npm run db:seed`).

## Opción B: servidor propio o contenedor

```bash
npm ci
npx prisma migrate deploy
npm run build
NODE_ENV=production PORT=3000 npm start
```

Coloca un proxy inverso con TLS (Nginx, Caddy) delante y reenvía `X-Forwarded-For` y
`X-Forwarded-Host`, que se usan para el rate limiting y la validación de `Origin`.

Ejemplo de `Dockerfile` mínimo:

```dockerfile
FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx prisma generate && npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app ./
EXPOSE 3000
CMD ["sh", "-c", "npx prisma migrate deploy && npm start"]
```

## Lista de verificación

- [ ] `APP_URL` con HTTPS y el dominio real.
- [ ] SMTP configurado y probado: registro con código de activación y "¿Olvidaste tu contraseña?".
- [ ] Remitente (`SMTP_FROM`) con SPF, DKIM y DMARC en tu dominio para que los códigos no lleguen a spam.
- [ ] Respaldos automáticos de PostgreSQL y prueba de restauración.
- [ ] Usuario de base de datos con permisos mínimos (sin superusuario).
- [ ] `npx prisma migrate deploy` en cada despliegue.
- [ ] Revisar los registros: el logger redacta montos, correos y tokens.
- [ ] Si escalas a varias instancias, todo sigue siendo correcto (sesiones y rate limiting están en la base).
- [ ] Para volúmenes grandes, mover `runMaintenance` a un job programado (p. ej. cada hora) en lugar de
      ejecutarlo al navegar.

## Gmail en producción

`gmail.readonly` es un alcance *restringido*: para usuarios fuera de la lista de prueba, Google exige
verificar la app (dominio, política de privacidad) y una evaluación de seguridad anual de terceros.
Para uso personal o un equipo pequeño basta con mantener la app en modo de prueba y agregar a los
usuarios manualmente. La sincronización se ejecuta después de responder cada petición (`after()`), como
máximo cada 30 minutos por conexión.

## Limitaciones conocidas

- La CSP permite `'unsafe-inline'` en scripts porque Next.js y `next-themes` inyectan scripts en línea;
  para una CSP estricta habría que implementar nonces en el middleware.
- No hay conexión directa con los bancos: los movimientos se capturan, se importan desde CSV/Excel o se proponen a partir de las notificaciones bancarias por correo.
- Una sola moneda (MXN) por diseño inicial; el modelo guarda `currency` por cuenta para ampliarlo.
