import "server-only";
import { env } from "@/config/env";

/**
 * Cliente mínimo de Outlook / Hotmail vía Microsoft Graph (OAuth 2.0 con PKCE + API REST).
 * Permiso delegado de SÓLO LECTURA (Mail.Read). Microsoft rota el refresh token: cada renovación
 * puede devolver uno nuevo, que el servicio guarda cifrado.
 */
export const OUTLOOK_SCOPES = "offline_access https://graph.microsoft.com/Mail.Read https://graph.microsoft.com/User.Read";
const authority = () => `https://login.microsoftonline.com/${env.MICROSOFT_TENANT}/oauth2/v2.0`;
const GRAPH = "https://graph.microsoft.com/v1.0/me";

export const outlookRedirectUri = () => `${env.APP_URL}/api/email/microsoft/callback`;

export class OutlookError extends Error {}

export function outlookAuthorizationUrl(state: string, challenge: string): string {
  const p = new URLSearchParams({
    client_id: env.MICROSOFT_CLIENT_ID!,
    redirect_uri: outlookRedirectUri(),
    response_type: "code",
    response_mode: "query",
    scope: OUTLOOK_SCOPES,
    prompt: "select_account",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  return `${authority()}/authorize?${p.toString()}`;
}

export interface OutlookTokens {
  accessToken: string;
  /** Presente cuando Microsoft emite (o rota) el refresh token. */
  refreshToken?: string;
}

async function tokenRequest(body: Record<string, string>): Promise<OutlookTokens> {
  const res = await fetch(`${authority()}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.MICROSOFT_CLIENT_ID!, client_secret: env.MICROSOFT_CLIENT_SECRET!, scope: OUTLOOK_SCOPES, ...body }),
  });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; error?: string };
  if (!res.ok || !json.access_token) {
    throw new OutlookError(json.error === "invalid_grant" ? "La autorización de Outlook expiró o fue revocada; vuelve a conectar." : "Microsoft rechazó la autorización.");
  }
  return { accessToken: json.access_token, refreshToken: json.refresh_token };
}

export const exchangeOutlookCode = (code: string, verifier: string) =>
  tokenRequest({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: outlookRedirectUri() });

export const refreshOutlookToken = (refreshToken: string) => tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });

async function graph(accessToken: string, url: string, accept = "application/json"): Promise<Response> {
  const res = await fetch(url.startsWith("https://") ? url : `${GRAPH}${url}`, { headers: { Authorization: `Bearer ${accessToken}`, Accept: accept } });
  if (!res.ok) throw new OutlookError(res.status === 401 ? "Acceso a Outlook expirado; vuelve a conectar." : `Outlook respondió ${res.status}`);
  return res;
}

export async function outlookProfile(accessToken: string): Promise<{ emailAddress: string }> {
  const me = (await (await graph(accessToken, "?$select=mail,userPrincipalName")).json()) as { mail?: string | null; userPrincipalName?: string };
  const emailAddress = me.mail || me.userPrincipalName;
  if (!emailAddress) throw new OutlookError("No se pudo obtener la dirección de la cuenta de Outlook");
  return { emailAddress };
}

export interface MessageHeader {
  id: string;
  from: string;
  subject: string;
  hasAttachments: boolean;
}

/**
 * Encabezados de los correos recibidos desde `since`, en todas las carpetas (incluido "Correo no
 * deseado"). Sólo se piden id, remitente, asunto y si trae adjuntos: el contenido se descarga
 * después, y únicamente de avisos bancarios y recibos de nómina.
 */
export async function listOutlookHeaders(accessToken: string, since: Date, limit = 500): Promise<MessageHeader[]> {
  const out: MessageHeader[] = [];
  // OData requiere espacios como %20 (URLSearchParams usaría "+").
  const query = Object.entries({ $filter: `receivedDateTime ge ${since.toISOString()}`, $orderby: "receivedDateTime desc", $select: "id,from,subject,hasAttachments", $top: "100" })
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("&");
  let next: string | undefined = `/messages?${query}`;
  while (next && out.length < limit) {
    const page = (await (await graph(accessToken, next)).json()) as {
      value: { id: string; subject?: string | null; hasAttachments?: boolean; from?: { emailAddress?: { address?: string } } }[];
      "@odata.nextLink"?: string;
    };
    out.push(...page.value.map((m) => ({ id: m.id, from: m.from?.emailAddress?.address ?? "", subject: m.subject ?? "", hasAttachments: !!m.hasAttachments })));
    next = page["@odata.nextLink"];
  }
  return out.slice(0, limit);
}

/** Mensaje completo en formato MIME (RFC 822): se procesa con el mismo lector que Gmail y los .eml. */
export async function outlookRawMessage(accessToken: string, id: string): Promise<Buffer> {
  return Buffer.from(await (await graph(accessToken, `/messages/${encodeURIComponent(id)}/$value`, "message/rfc822")).arrayBuffer());
}

/** Microsoft no ofrece revocación por API para cuentas personales: el usuario lo retira aquí. */
export const OUTLOOK_PERMISSIONS_URL = "https://account.live.com/consent/Manage";
