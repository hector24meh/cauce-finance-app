import { oauthStart } from "@/lib/email/oauth-routes";

/** Inicia la autorización de Outlook / Hotmail (sólo lectura, Microsoft Graph). */
export const GET = oauthStart("OUTLOOK");
