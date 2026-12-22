import type { AuthInfo } from "@modelcontextprotocol/server";
import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { registerTools } from "@/lib/mcp-tools";
import { ownerForAccessToken, SCOPE } from "@/lib/oauth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The AI connector. Claude, ChatGPT or Gemini connect here with the address
 * https://<this app>/mcp and sign in through /oauth/authorize. Every tool works only
 * on the data of the landlord who approved the app.
 */
const handler = createMcpHandler((server) => registerTools(server), {
  serverInfo: { name: "tenant-manager", version: "1.0.0" },
  instructions:
    "Tenant Manager: a landlord's own app for rooms, tenants, rent, electricity bills, payments and advances. " +
    "Amounts are in Indian rupees. Rent is charged once a month on the move-in anniversary day. " +
    "Payments always clear the oldest unpaid charge first; anything extra is kept as credit. " +
    "Look tenants and rooms up by name or id. Before recording money or moving someone out, read the tenant first " +
    "and confirm the details with the landlord. Deleting moves things to Trash, where they can be restored.",
});

async function verify(_req: Request, token?: string): Promise<AuthInfo | undefined> {
  const found = await ownerForAccessToken(token);
  if (!found) return undefined;
  return { token: token!, clientId: found.clientId, scopes: [found.scope], extra: { owner: found.owner } };
}

const authed = withMcpAuth(handler, verify, {
  required: true,
  requiredScopes: [SCOPE],
  resourceMetadataPath: "/.well-known/oauth-protected-resource/mcp",
});

export { authed as GET, authed as POST, authed as DELETE };
