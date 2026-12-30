import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { env } from "@/config/env";

/**
 * Cliente mínimo de Gmail (OAuth 2.0 con PKCE + API REST) con alcance de SÓLO LECTURA.
 * No se usa el SDK de Google para no añadir dependencias pesadas.
 */
export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const API = "https://gmail.googleapis.com/gmail/v1/users/me";

export const redirectUri = () => `${env.APP_URL}/api/email/google/callback`;

export function createPkce() {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge, state: randomBytes(24).toString("base64url") };
}

export function authorizationUrl(state: string, challenge: string): string {
  const p = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: GMAIL_SCOPE,
    access_type: "offline",
    prompt: "consent select_account",
    include_granted_scopes: "false",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  return `${AUTH_URL}?${p.toString()}`;
}

async function tokenRequest(body: Record<string, string>) {
  const res = await fetch(TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body) });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; scope?: string; error?: string };
  if (!res.ok || !json.access_token) throw new GmailError(json.error === "invalid_grant" ? "La autorización expiró o fue revocada; vuelve a conectar Gmail." : "Google rechazó la autorización.");
  return json;
}

export class GmailError extends Error {}

export function exchangeCode(code: string, verifier: string) {
  return tokenRequest({ code, code_verifier: verifier, client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET!, redirect_uri: redirectUri(), grant_type: "authorization_code" });
}

export async function accessTokenFromRefresh(refreshToken: string): Promise<string> {
  return (await tokenRequest({ refresh_token: refreshToken, client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET!, grant_type: "refresh_token" })).access_token!;
}

export async function revoke(token: string): Promise<void> {
  await fetch(REVOKE_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token }) }).catch(() => undefined);
}

async function api<T>(accessToken: string, path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new GmailError(res.status === 401 ? "Acceso a Gmail expirado; vuelve a conectar." : `Gmail respondió ${res.status}`);
  return res.json() as Promise<T>;
}

export const profile = (token: string) => api<{ emailAddress: string }>(token, "/profile");

/** Ids de mensajes que cumplen la consulta (máximo `limit`). */
export async function listMessageIds(token: string, query: string, limit = 200): Promise<string[]> {
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const p = new URLSearchParams({ q: query, maxResults: "100", ...(pageToken ? { pageToken } : {}) });
    const page = await api<{ messages?: { id: string }[]; nextPageToken?: string }>(token, `/messages?${p}`);
    ids.push(...(page.messages ?? []).map((m) => m.id));
    pageToken = page.nextPageToken;
  } while (pageToken && ids.length < limit);
  return ids.slice(0, limit);
}

/** Mensaje completo en formato RFC 822 (se procesa con el mismo lector que los .eml subidos). */
export async function rawMessage(token: string, id: string): Promise<Buffer> {
  const m = await api<{ raw: string }>(token, `/messages/${id}?format=raw`);
  return Buffer.from(m.raw, "base64url");
}
