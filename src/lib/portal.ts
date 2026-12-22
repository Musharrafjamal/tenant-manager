import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { METER_BUCKET } from "@/lib/env";
import { summarize, todayIST, type ExtraMoney } from "@/lib/money";
import type { Bill, Payment, Room, Tenancy, Tenant } from "@/lib/types";

const TOKEN_RE = /^[a-f0-9]{32,128}$/;

/**
 * Everything a tenant may see on their own page, looked up by their share token.
 * Runs on the server only, with the service role key. Only this tenant's rows are read,
 * and only the fields the page shows are returned.
 */
export async function getPortal(token: string) {
  if (!TOKEN_RE.test(token)) return { status: "not-found" as const };
  const admin = createAdminClient();
  if (!admin) return { status: "not-configured" as const };

  const t = await admin.from("tenants").select("*").eq("share_token", token).maybeSingle();
  if (t.error || !t.data || t.data.deleted_at) return { status: "not-found" as const };
  const tenant = t.data as Tenant;

  const [stays, bills, payments, extras, settlements] = await Promise.all([
    admin.from("tenancies").select("*").eq("tenant_id", tenant.id).order("start_date", { ascending: false }),
    admin.from("electricity_bills").select("*").eq("tenant_id", tenant.id).order("bill_month", { ascending: false }),
    admin.from("payments").select("*").eq("tenant_id", tenant.id).order("paid_on", { ascending: false }),
    admin.from("extra_charges").select("id, kind, amount, charged_on, note, deleted_at").eq("tenant_id", tenant.id),
    admin.from("settlements").select("settled_on, refund_amount, refund_paid_on, collect_amount, deleted_at").eq("tenant_id", tenant.id),
  ]);
  const extraRows = (extras.error ? [] : extras.data ?? []).filter((x) => !x.deleted_at) as ExtraMoney[];
  const settlementRows = (settlements.error ? [] : settlements.data ?? []).filter((x) => !x.deleted_at);
  const tenancies = (stays.data ?? []) as Tenancy[];
  const roomIds = [...new Set(tenancies.map((s) => s.room_id))];
  const rooms = roomIds.length
    ? (((await admin.from("rooms").select("id, name").in("id", roomIds)).data ?? []) as Pick<Room, "id" | "name">[])
    : [];

  const billRows = ((bills.data ?? []) as Bill[]).filter((b) => !b.deleted_at);
  const paymentRows = ((payments.data ?? []) as Payment[]).filter((p) => !p.deleted_at);
  const paths = billRows.map((b) => b.photo_path).filter(Boolean) as string[];
  const photos: Record<string, string> = {};
  if (paths.length) {
    const { data } = await admin.storage.from(METER_BUCKET).createSignedUrls(paths, 60 * 30);
    for (const item of data ?? []) if (item.path && item.signedUrl) photos[item.path] = item.signedUrl;
  }

  const asOf = todayIST();
  const openRoomIds = tenancies.filter((s) => !s.end_date).map((s) => s.room_id);
  const multiMeter = new Set(billRows.map((b) => b.room_id)).size > 1;
  const nameOf = (id: string | null) => rooms.find((r) => r.id === id)?.name ?? null;
  const named = billRows.map((b) => ({ ...b, room_name: multiMeter ? nameOf(b.room_id) : null }));
  return {
    status: "ok" as const,
    asOf,
    tenant: {
      name: tenant.name,
      move_in_date: tenant.move_in_date,
      move_out_date: tenant.move_out_date,
      monthly_rent: tenant.monthly_rent,
    },
    roomNames: openRoomIds.map(nameOf).filter(Boolean) as string[],
    summary: summarize(tenant, named, paymentRows, asOf, extraRows, settlementRows),
    settlement: settlementRows.sort((a, b) => (a.settled_on < b.settled_on ? 1 : -1))[0] ?? null,
    bills: named.map((b) => ({ ...b, owner_id: undefined, deleted_at: undefined, photoUrl: b.photo_path ? photos[b.photo_path] ?? null : null })),
    payments: paymentRows.map((p) => ({ ...p, owner_id: undefined, deleted_at: undefined })),
  };
}
