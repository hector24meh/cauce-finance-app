import { oauthStart } from "@/lib/email/oauth-routes";

/** Inicia la autorización de Gmail (sólo lectura). */
export const GET = oauthStart("GMAIL");
