import { CORS, admin, isAllowedRedirect, json, oauthError, randomToken } from "@/lib/oauth";

export const dynamic = "force-dynamic";

/**
 * RFC 7591 dynamic client registration. An AI app registers itself before asking the
 * landlord to sign in. Registering gives it nothing: the landlord still has to approve it.
 */
export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return oauthError("invalid_client_metadata", "Send the registration as JSON.");
  }
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.filter((u): u is string => typeof u === "string") : [];
  if (!uris.length || uris.length > 10 || !uris.every((u) => u.length <= 2000 && isAllowedRedirect(u))) {
    return oauthError("invalid_redirect_uri", "Give one to ten https redirect addresses.");
  }
  const name = typeof body.client_name === "string" ? body.client_name.slice(0, 100) : null;
  const client_id = `tm_${randomToken(18)}`;
  const r = await admin().from("oauth_clients").insert({ client_id, client_name: name, redirect_uris: uris });
  if (r.error) return oauthError("server_error", "Couldn't register just now.", 500);
  return json(
    {
      client_id,
      client_name: name,
      redirect_uris: uris,
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      client_id_issued_at: Math.floor(Date.now() / 1000),
    },
    201,
  );
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}
