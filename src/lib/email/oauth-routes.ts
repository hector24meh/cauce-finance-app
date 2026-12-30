import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { isProduction } from "@/config/env";
import { apiUser } from "@/lib/auth/api";
import { safeEqual } from "@/lib/auth/crypto";
import { authorizationUrl, createPkce } from "@/lib/email/gmail";
import { outlookAuthorizationUrl } from "@/lib/email/outlook";
import { logger } from "@/lib/logger";
import { connectEmailProvider, type EmailProviderId, providerConfigured, syncEmailConnection } from "@/services/email-service";
import { DomainError } from "@/types/action";

/**
 * Rutas OAuth comunes a Gmail y Outlook. El `state` (anti-CSRF) y el verificador PKCE viajan en
 * una cookie httpOnly limitada a la ruta del proveedor y válida 10 minutos.
 */
const CONFIG: Record<EmailProviderId, { cookie: string; path: string; authUrl: (state: string, challenge: string) => string }> = {
  GMAIL: { cookie: "cauce_gmail_oauth", path: "/api/email/google", authUrl: authorizationUrl },
  OUTLOOK: { cookie: "cauce_outlook_oauth", path: "/api/email/microsoft", authUrl: outlookAuthorizationUrl },
};

export function oauthStart(provider: EmailProviderId) {
  return async function GET(request: Request) {
    const user = await apiUser();
    if (user instanceof Response) return user;
    // Desde el asistente de bienvenida se regresa al paso de correo (valor fijo: no es una URL libre).
    const origin = new URL(request.url).searchParams.get("desde") === "bienvenida" ? "bienvenida" : "correos";
    if (!providerConfigured(provider)) {
      const target = origin === "bienvenida" ? "/bienvenida?paso=correo&" : "/transacciones/correos?";
      return NextResponse.redirect(new URL(`${target}error=no-configurado-${provider.toLowerCase()}`, request.url));
    }
    const { verifier, challenge, state } = createPkce();
    const c = CONFIG[provider];
    const res = NextResponse.redirect(c.authUrl(state, challenge));
    res.cookies.set(c.cookie, `${state}.${verifier}.${origin}`, { httpOnly: true, secure: isProduction, sameSite: "lax", path: c.path, maxAge: 600 });
    return res;
  };
}

export function oauthCallback(provider: EmailProviderId) {
  return async function GET(request: NextRequest) {
    const user = await apiUser();
    if (user instanceof Response) return user;
    const c = CONFIG[provider];
    const [state, verifier, origin] = (request.cookies.get(c.cookie)?.value ?? "").split(".");
    const back = (q: string) => {
      const target = origin === "bienvenida" ? `/bienvenida?paso=correo&${q}` : `/transacciones/correos?${q}`;
      const res = NextResponse.redirect(new URL(target, request.url));
      res.cookies.delete({ name: c.cookie, path: c.path });
      return res;
    };
    const params = request.nextUrl.searchParams;
    if (params.get("error")) return back("error=cancelado");
    const code = params.get("code");
    if (!state || !verifier || !code || !safeEqual(state, params.get("state") ?? "")) return back("error=estado-invalido");
    try {
      const connection = await connectEmailProvider(user.id, provider, code, verifier);
      await syncEmailConnection(user.id, connection.id, user.timezone).catch(() => undefined);
      return back(`conectado=${provider.toLowerCase()}`);
    } catch (error) {
      logger.warn("email.connect_failed", { provider, error });
      return back(`error=${encodeURIComponent(error instanceof DomainError ? error.message : "No se pudo conectar el correo")}`);
    }
  };
}
