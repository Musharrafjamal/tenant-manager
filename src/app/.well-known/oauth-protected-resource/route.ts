import { CORS, SCOPE, json, originOf } from "@/lib/oauth";

export const dynamic = "force-dynamic";

/** RFC 9728 metadata for the AI connector at /mcp. */
export function GET(req: Request) {
  const origin = originOf(req);
  return json({
    resource: `${origin}/mcp`,
    authorization_servers: [origin],
    scopes_supported: [SCOPE],
    bearer_methods_supported: ["header"],
    resource_name: "Tenant Manager",
  });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}
