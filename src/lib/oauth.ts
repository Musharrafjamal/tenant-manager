import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * A small OAuth 2.1 server, so AI apps (Claude, ChatGPT, Gemini) can sign in to this app
 * the way their connectors expect: dynamic client registration, the authorization code
 * flow with PKCE (S256), and rotating refresh tokens. Codes and tokens are random and
 * only their SHA-256 hashes are stored.
 */

export const SCOPE = "tenants";
export const ACCESS_SECONDS = 60 * 60; // 1 hour
export const REFRESH_SECONDS = 60 * 60 * 24 * 60; // 60 days
const CODE_SECONDS = 60 * 10;

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");
const b64url = (buf: Buffer) => buf.toString("base64url");

export function admin() {
  const a = createAdminClient();
  if (!a) throw new Error("The server key isn't set up.");
  return a;
}

/** The app's public address, from the request (Vercel sets the forwarding headers). */
export function originOf(req: Request) {
  const h = req.headers;
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
  return host ? `${proto}://${host}` : new URL(req.url).origin;
}

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "*",
};

export const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS, ...extra },
  });

export const oauthError = (error: string, description: string, status = 400) =>
  json({ error, error_description: description }, status);

/** Redirect addresses a connector may use: https anywhere, or http on this computer only. */
export function isAllowedRedirect(uri: string) {
  try {
    const u = new URL(uri);
    if (u.hash) return false;
    if (u.protocol === "https:") return true;
    return u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]");
  } catch {
    return false;
  }
}

export type Client = { client_id: string; client_name: string | null; redirect_uris: string[] };

export async function getClient(clientId: string | null): Promise<Client | null> {
  if (!clientId || clientId.length > 200) return null;
  const r = await admin().from("oauth_clients").select("client_id, client_name, redirect_uris").eq("client_id", clientId).maybeSingle();
  return (r.data as Client | null) ?? null;
}

export function checkPkce(verifier: string, challenge: string) {
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return false;
  return b64url(createHash("sha256").update(verifier).digest()) === challenge;
}

export async function issueCode(input: { client_id: string; owner_id: string; redirect_uri: string; code_challenge: string; scope: string }) {
  const code = randomToken();
  const r = await admin()
    .from("oauth_codes")
    .insert({ ...input, code_hash: sha256(code), expires_at: new Date(Date.now() + CODE_SECONDS * 1000).toISOString() });
  if (r.error) throw new Error(r.error.message);
  return code;
}

export async function issueTokens(client_id: string, owner_id: string, scope: string) {
  const access = randomToken();
  const refresh = randomToken();
  const now = Date.now();
  const r = await admin()
    .from("oauth_tokens")
    .insert([
      { token_hash: sha256(access), kind: "access", client_id, owner_id, scope, expires_at: new Date(now + ACCESS_SECONDS * 1000).toISOString() },
      { token_hash: sha256(refresh), kind: "refresh", client_id, owner_id, scope, expires_at: new Date(now + REFRESH_SECONDS * 1000).toISOString() },
    ]);
  if (r.error) throw new Error(r.error.message);
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_SECONDS, refresh_token: refresh, scope };
}

/** The landlord an access token belongs to, or null when it is unknown, expired or switched off. */
export async function ownerForAccessToken(token: string | undefined) {
  if (!token || token.length > 200) return null;
  const db = admin();
  const r = await db
    .from("oauth_tokens")
    .select("owner_id, client_id, scope, expires_at, revoked_at")
    .eq("token_hash", sha256(token))
    .eq("kind", "access")
    .maybeSingle();
  const row = r.data;
  if (!row || row.revoked_at || new Date(row.expires_at).getTime() < Date.now()) return null;
  void db.from("oauth_tokens").update({ last_used_at: new Date().toISOString() }).eq("token_hash", sha256(token)).then(() => undefined);
  return { owner: row.owner_id as string, clientId: row.client_id as string, scope: (row.scope as string | null) ?? SCOPE };
}
