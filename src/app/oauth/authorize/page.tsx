import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getClient, SCOPE } from "@/lib/oauth";

export const metadata: Metadata = { title: "Connect an AI app" };
export const dynamic = "force-dynamic";

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/**
 * Where an AI app sends the landlord to approve it. Signed out, it goes to sign-in first
 * and comes back here. Nothing is shared until Allow is pressed.
 */
export default async function AuthorizePage(props: PageProps<"/oauth/authorize">) {
  const sp = await props.searchParams;
  const p = {
    response_type: one(sp.response_type),
    client_id: one(sp.client_id),
    redirect_uri: one(sp.redirect_uri),
    state: one(sp.state) ?? "",
    code_challenge: one(sp.code_challenge),
    code_challenge_method: one(sp.code_challenge_method),
    scope: one(sp.scope) ?? SCOPE,
  };

  const client = await getClient(p.client_id ?? null);
  if (!client || !p.redirect_uri || !client.redirect_uris.includes(p.redirect_uri)) {
    return <Problem text="This connection link isn't valid. Start connecting again from the AI app." />;
  }
  const back = (error: string) => {
    const u = new URL(p.redirect_uri!);
    u.searchParams.set("error", error);
    if (p.state) u.searchParams.set("state", p.state);
    redirect(u.toString());
  };
  if (p.response_type !== "code") back("unsupported_response_type");
  if (!p.code_challenge || p.code_challenge_method !== "S256") back("invalid_request");

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) {
    const here = `/oauth/authorize?${new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])))}`;
    redirect(`/login?next=${encodeURIComponent(here)}`);
  }
  const email = typeof data.claims.email === "string" ? data.claims.email : null;
  const appName = client.client_name || "An AI app";
  const host = new URL(p.redirect_uri).host;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-end px-5 pb-10 pt-safe sm:justify-center">
      <h1 className="text-[30px] font-semibold leading-[1.1] tracking-[-0.035em]">Let {appName} use your tenant app?</h1>
      <p className="mt-3 text-[15px] leading-relaxed text-ink-soft">
        It will be able to read your rooms, tenants, bills, payments and dues, and add or change them when you ask it to.
        Anything it deletes goes to Trash, where you can restore it. It can&apos;t see tenant documents.
      </p>
      <dl className="mt-5 space-y-1 rounded-[22px] bg-surface p-5 text-[14px]">
        <div className="flex justify-between gap-3">
          <dt className="text-muted">App</dt>
          <dd className="truncate font-medium">{appName}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted">Sends you back to</dt>
          <dd className="truncate font-medium">{host}</dd>
        </div>
        {email ? (
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Your account</dt>
            <dd className="truncate font-medium">{email}</dd>
          </div>
        ) : null}
      </dl>
      <form method="post" action="/oauth/approve" className="mt-6 grid grid-cols-2 gap-2">
        {Object.entries({ ...p, scope: SCOPE }).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v ?? ""} />
        ))}
        <button name="decision" value="deny" className="h-12 rounded-full bg-paper text-[15px] font-medium text-ink-soft">
          Cancel
        </button>
        <button name="decision" value="allow" className="h-12 rounded-full bg-neel text-[15px] font-medium text-white">
          Allow
        </button>
      </form>
      <p className="mt-4 text-center text-[13px] text-muted">You can disconnect it any time in the app, under Connect an AI app.</p>
    </main>
  );
}

function Problem({ text }: { text: string }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-5">
      <h1 className="text-[26px] font-semibold tracking-[-0.03em]">Couldn&apos;t connect</h1>
      <p className="mt-3 text-[15px] text-ink-soft">{text}</p>
    </main>
  );
}
