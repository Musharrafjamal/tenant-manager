import { CORS, admin, checkPkce, issueTokens, json, oauthError, sha256, SCOPE } from "@/lib/oauth";

export const dynamic = "force-dynamic";

async function readBody(req: Request): Promise<Record<string, string>> {
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(b).map(([k, v]) => [k, String(v ?? "")]));
  }
  const text = await req.text();
  return Object.fromEntries(new URLSearchParams(text));
}

/** Swaps a sign-in code (with its PKCE verifier) or a refresh token for new tokens. */
export async function POST(req: Request) {
  const b = await readBody(req);
  const db = admin();
  if (b.grant_type === "authorization_code") {
    if (!b.code || !b.code_verifier || !b.client_id) return oauthError("invalid_request", "Missing code, code_verifier or client_id.");
    const hash = sha256(b.code);
    const found = await db.from("oauth_codes").select("*").eq("code_hash", hash).maybeSingle();
    const c = found.data;
    if (!c || c.used_at || new Date(c.expires_at).getTime() < Date.now()) return oauthError("invalid_grant", "That sign-in code isn't valid any more.");
    if (c.client_id !== b.client_id) return oauthError("invalid_grant", "That code was given to another app.");
    if (b.redirect_uri && b.redirect_uri !== c.redirect_uri) return oauthError("invalid_grant", "The redirect address doesn't match.");
    if (!checkPkce(b.code_verifier, c.code_challenge)) return oauthError("invalid_grant", "The code verifier doesn't match.");
    // One use only: mark it used before handing out tokens.
    const used = await db.from("oauth_codes").update({ used_at: new Date().toISOString() }).eq("code_hash", hash).is("used_at", null).select("code_hash");
    if (!used.data?.length) return oauthError("invalid_grant", "That sign-in code was already used.");
    return json(await issueTokens(c.client_id, c.owner_id, c.scope ?? SCOPE));
  }
  if (b.grant_type === "refresh_token") {
    if (!b.refresh_token) return oauthError("invalid_request", "Missing refresh_token.");
    const hash = sha256(b.refresh_token);
    const found = await db.from("oauth_tokens").select("*").eq("token_hash", hash).eq("kind", "refresh").maybeSingle();
    const t = found.data;
    if (!t || t.revoked_at || new Date(t.expires_at).getTime() < Date.now()) return oauthError("invalid_grant", "Please connect the app again.");
    if (b.client_id && b.client_id !== t.client_id) return oauthError("invalid_grant", "That token belongs to another app.");
    // Each refresh token works once; a new one comes with the new access token.
    const spent = await db.from("oauth_tokens").update({ revoked_at: new Date().toISOString() }).eq("token_hash", hash).is("revoked_at", null).select("token_hash");
    if (!spent.data?.length) return oauthError("invalid_grant", "Please connect the app again.");
    return json(await issueTokens(t.client_id, t.owner_id, t.scope ?? SCOPE));
  }
  return oauthError("unsupported_grant_type", "Use authorization_code or refresh_token.");
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}
