import { createClient } from "@/lib/supabase/server";
import { getClient, issueCode, originOf, SCOPE } from "@/lib/oauth";

export const dynamic = "force-dynamic";

/** The Allow or Cancel press on the approval screen. Only the signed-in landlord can approve. */
export async function POST(req: Request) {
  const origin = originOf(req);
  const from = req.headers.get("origin");
  if (from && from !== origin) return new Response("Forbidden", { status: 403 });
  const fd = await req.formData();
  const get = (k: string) => {
    const v = fd.get(k);
    return typeof v === "string" ? v : "";
  };
  const client = await getClient(get("client_id"));
  const redirectUri = get("redirect_uri");
  if (!client || !client.redirect_uris.includes(redirectUri)) return new Response("This connection link isn't valid.", { status: 400 });

  const back = new URL(redirectUri);
  const state = get("state");
  if (state) back.searchParams.set("state", state);

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const owner = data?.claims?.sub;
  if (!owner) return Response.redirect(`${origin}/login`, 303);

  const challenge = get("code_challenge");
  if (get("decision") !== "allow") {
    back.searchParams.set("error", "access_denied");
  } else if (!challenge || get("code_challenge_method") !== "S256") {
    back.searchParams.set("error", "invalid_request");
  } else {
    const code = await issueCode({ client_id: client.client_id, owner_id: owner, redirect_uri: redirectUri, code_challenge: challenge, scope: SCOPE });
    back.searchParams.set("code", code);
    back.searchParams.set("iss", origin);
  }
  return new Response(null, { status: 303, headers: { Location: back.toString(), "Cache-Control": "no-store" } });
}
