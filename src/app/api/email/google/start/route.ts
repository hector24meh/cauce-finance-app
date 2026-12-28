import { NextResponse } from "next/server";
import { gmailConfigured, isProduction } from "@/config/env";
import { apiUser } from "@/lib/auth/api";
import { authorizationUrl, createPkce } from "@/lib/email/gmail";

/** Inicia la autorización de Gmail (sólo lectura). El state y el verificador PKCE viajan en una cookie httpOnly. */
export async function GET(request: Request) {
  const user = await apiUser();
  if (user instanceof Response) return user;
  if (!gmailConfigured) return NextResponse.redirect(new URL("/transacciones/correos?error=no-configurado", request.url));
  const { verifier, challenge, state } = createPkce();
  const res = NextResponse.redirect(authorizationUrl(state, challenge));
  res.cookies.set("cauce_gmail_oauth", `${state}.${verifier}`, { httpOnly: true, secure: isProduction, sameSite: "lax", path: "/api/email/google", maxAge: 600 });
  return res;
}
