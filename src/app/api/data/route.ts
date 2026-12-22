import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { DOCS_BUCKET, METER_BUCKET } from "@/lib/env";
import type { Dataset } from "@/lib/derive";

export const dynamic = "force-dynamic";

const LINK_SECONDS = 60 * 60 * 6; // links to private photos last 6 hours

/**
 * All of the signed-in landlord's data in one response. Row level security limits every
 * query to his own rows. The response is private and never stored by any shared cache.
 */
export async function GET() {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
  if (!userId) return NextResponse.json({ error: "signed-out" }, { status: 401, headers });

  const [rooms, tenants, tenancies, bills, payments, documents] = await Promise.all([
    supabase.from("rooms").select("*"),
    supabase.from("tenants").select("*"),
    supabase.from("tenancies").select("*"),
    supabase.from("electricity_bills").select("*"),
    supabase.from("payments").select("*"),
    supabase.from("tenant_documents").select("*"),
  ]);
  // Tables added later: if one is missing, the rest of the app still works.
  const [extras, settlements] = await Promise.all([
    supabase.from("extra_charges").select("*"),
    supabase.from("settlements").select("*"),
  ]);
  const err = rooms.error ?? tenants.error ?? tenancies.error ?? bills.error ?? payments.error ?? documents.error;
  if (err) return NextResponse.json({ error: err.message }, { status: 500, headers });

  const photoPaths = (bills.data ?? []).map((b) => b.photo_path).filter(Boolean) as string[];
  const docPaths = (documents.data ?? []).map((d) => d.file_path).filter(Boolean) as string[];
  const [photoLinks, docLinks] = await Promise.all([
    photoPaths.length ? supabase.storage.from(METER_BUCKET).createSignedUrls(photoPaths, LINK_SECONDS) : null,
    docPaths.length ? supabase.storage.from(DOCS_BUCKET).createSignedUrls(docPaths, LINK_SECONDS) : null,
  ]);
  const toMap = (res: typeof photoLinks): Record<string, string> =>
    Object.fromEntries((res?.data ?? []).filter((x) => x.path && x.signedUrl).map((x) => [x.path as string, x.signedUrl as string]));

  const body: Dataset = {
    userId,
    fetchedAt: Date.now(),
    rooms: rooms.data ?? [],
    tenants: tenants.data ?? [],
    tenancies: tenancies.data ?? [],
    bills: bills.data ?? [],
    payments: payments.data ?? [],
    documents: documents.data ?? [],
    extras: extras.error ? [] : extras.data ?? [],
    settlements: settlements.error ? [] : settlements.data ?? [],
    photoUrls: toMap(photoLinks),
    docUrls: toMap(docLinks),
  };
  return NextResponse.json(body, { headers });
}
