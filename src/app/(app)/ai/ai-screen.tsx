"use client";

import { useEffect, useState, useTransition } from "react";
import { disconnectAiApp, listAiApps, type AiApp } from "@/app/actions";
import { useOrigin } from "@/components/use-client";
import { BackLink, Button, ErrorText } from "@/components/ui";
import { useToast } from "@/components/toast";
import { formatDate } from "@/lib/money";

/** How to connect Claude, ChatGPT or Gemini, and which AI apps are connected now. */
export function AiScreen() {
  const origin = useOrigin();
  const url = origin ? `${origin}/mcp` : "";
  const [apps, setApps] = useState<AiApp[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();

  useEffect(() => {
    let live = true;
    listAiApps()
      .then((a) => live && setApps(a))
      .catch(() => live && setApps([]));
    return () => {
      live = false;
    };
  }, []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.show("Address copied");
    } catch {
      toast.show("Couldn't copy. Press and hold the address instead.");
    }
  };

  return (
    <>
      <div className="pt-4">
        <BackLink href="/tenants" label="Tenants" />
      </div>
      <h1 className="mt-4 text-[32px] font-semibold leading-[1.05] tracking-[-0.035em]">Connect an AI app</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">
        Tell Claude, ChatGPT or Gemini things like &ldquo;Ravi paid 6,000 by UPI today&rdquo; or &ldquo;who owes rent this
        month?&rdquo; and it updates the app for you. It can&apos;t see tenant documents, and anything it deletes goes to Trash.
      </p>

      <div className="mt-6 rounded-[22px] bg-surface p-5">
        <p className="text-[13px] text-muted">Connector address</p>
        <p className="figures mt-1 select-all break-all text-[16px] font-medium">{url || "…"}</p>
        <Button className="mt-4 w-full" onClick={copy} disabled={!url}>
          Copy address
        </Button>
      </div>

      <ol className="mt-6 space-y-4 text-[15px] leading-relaxed">
        <li className="rounded-[22px] bg-surface p-5">
          <p className="font-semibold">Claude</p>
          <p className="mt-1 text-ink-soft">
            In Claude, open Settings, then Connectors, and choose Add custom connector. Paste the address, then sign in here and
            press Allow. Free plans can add one custom connector.
          </p>
        </li>
        <li className="rounded-[22px] bg-surface p-5">
          <p className="font-semibold">ChatGPT</p>
          <p className="mt-1 text-ink-soft">
            Custom connectors that can make changes need developer mode, which OpenAI offers on some plans. Turn it on in
            Settings, add a connector with this address, then sign in here and press Allow.
          </p>
        </li>
        <li className="rounded-[22px] bg-surface p-5">
          <p className="font-semibold">Gemini</p>
          <p className="mt-1 text-ink-soft">
            Where Google offers custom apps in Gemini, add one with this address. Google limits it to some countries and
            personal accounts for now, so it may not show for you yet.
          </p>
        </li>
      </ol>

      <section className="mt-8">
        <h2 className="mb-3 px-1 text-[17px] font-semibold tracking-[-0.01em]">Connected now</h2>
        <ErrorText>{error}</ErrorText>
        {apps === null ? (
          <p className="rounded-[22px] bg-surface px-5 py-6 text-[15px] text-muted">Checking…</p>
        ) : apps.length ? (
          <ul className="divide-y divide-line overflow-hidden rounded-[22px] bg-surface">
            {apps.map((a) => (
              <li key={a.client_id} className="flex items-center justify-between gap-3 px-5 py-4">
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-medium">{a.name}</p>
                  <p className="text-[13px] text-muted">
                    Connected {formatDate(a.connected.slice(0, 10))}
                    {a.last_used ? `, last used ${formatDate(a.last_used.slice(0, 10))}` : ""}
                  </p>
                </div>
                <button
                  disabled={pending}
                  onClick={() => {
                    if (!confirm(`Disconnect ${a.name}? It stops working straight away.`)) return;
                    start(async () => {
                      const r = await disconnectAiApp(a.client_id);
                      if (!r.ok) return setError(r.error);
                      setApps((list) => (list ?? []).filter((x) => x.client_id !== a.client_id));
                    });
                  }}
                  className="shrink-0 text-[14px] font-medium text-due"
                >
                  Disconnect
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-[22px] bg-surface px-5 py-6 text-[15px] text-muted">No AI app is connected yet.</p>
        )}
      </section>
    </>
  );
}
