import { NextResponse, type NextRequest } from "next/server";
import { apiUser } from "@/lib/auth/api";
import { safeEqual } from "@/lib/auth/crypto";
import { logger } from "@/lib/logger";
import { connectGmail, syncGmail } from "@/services/email-service";
import { DomainError } from "@/types/action";

export async function GET(request: NextRequest) {
  const user = await apiUser();
  if (user instanceof Response) return user;
  const back = (q: string) => {
    const res = NextResponse.redirect(new URL(`/transacciones/correos?${q}`, request.url));
    res.cookies.delete({ name: "cauce_gmail_oauth", path: "/api/email/google" });
    return res;
  };
  const params = request.nextUrl.searchParams;
  if (params.get("error")) return back("error=cancelado");
  const [state, verifier] = (request.cookies.get("cauce_gmail_oauth")?.value ?? "").split(".");
  const code = params.get("code");
  if (!state || !verifier || !code || !safeEqual(state, params.get("state") ?? "")) return back("error=estado-invalido");
  try {
    const connection = await connectGmail(user.id, code, verifier);
    await syncGmail(user.id, connection.id, user.timezone).catch(() => undefined);
    return back("conectado=1");
  } catch (error) {
    logger.warn("email.connect_failed", { error });
    return back(`error=${encodeURIComponent(error instanceof DomainError ? error.message : "No se pudo conectar Gmail")}`);
  }
}
