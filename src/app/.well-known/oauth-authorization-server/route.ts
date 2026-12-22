import { CORS, SCOPE, json, originOf } from "@/lib/oauth";

export const dynamic = "force-dynamic";

/** RFC 8414 metadata: where AI apps register, send people to sign in, and get tokens. */
export function GET(req: Request) {
  const origin = originOf(req);
  return json({
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [SCOPE],
  });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}
