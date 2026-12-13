import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { summarize, todayIST, type Summary } from "@/lib/money";
import { compareUnits } from "@/lib/units";
import type { Bill, EntryHints, Payment, Room, Tenancy, Tenant, TenantDocument } from "@/lib/types";
import { DOCS_BUCKET } from "@/lib/env";

export type TenantWithMoney = Tenant & {
  summary: Summary;
  /** Rooms and shops the tenant holds now. */
  rooms: Room[];
  hints: EntryHints;
};

export type RoomOverview = Room & {
  tenant: TenantWithMoney | null;
  pastCount: number;
};

/** One read of everything per request, shared by the page and its metadata. */
const loadAll = cache(async function loadAll() {
  const supabase = await createClient();
  const [rooms, tenants, tenancies, bills, payments] = await Promise.all([
    supabase.from("rooms").select("*"),
    supabase.from("tenants").select("*").order("name"),
    supabase.from("tenancies").select("*").order("start_date"),
    supabase.from("electricity_bills").select("*"),
    supabase.from("payments").select("*"),
  ]);
  const err = rooms.error ?? tenants.error ?? tenancies.error ?? bills.error ?? payments.error;
  if (err) throw new Error(err.message);
  return {
    rooms: ((rooms.data ?? []) as Room[]).sort(compareUnits),
    tenants: (tenants.data ?? []) as Tenant[],
    tenancies: (tenancies.data ?? []) as Tenancy[],
    bills: (bills.data ?? []) as Bill[],
    payments: (payments.data ?? []) as Payment[],
  };
});

type All = Awaited<ReturnType<typeof loadAll>>;

const newestBill = (list: Bill[]) => [...list].sort((a, b) => (a.bill_month < b.bill_month ? 1 : a.bill_month > b.bill_month ? -1 : a.created_at < b.created_at ? 1 : -1))[0];

/** Bills with their room's name, so a tenant with two meters sees which is which. */
function billsFor(tenantId: string, all: All) {
  const own = all.bills.filter((b) => b.tenant_id === tenantId);
  const multi = new Set(own.map((b) => b.room_id)).size > 1;
  return own.map((b) => ({ ...b, room_name: multi ? all.rooms.find((r) => r.id === b.room_id)?.name ?? null : null }));
}

function withMoney(t: Tenant, all: All, asOf: string): TenantWithMoney {
  const bills = billsFor(t.id, all);
  const payments = all.payments.filter((p) => p.tenant_id === t.id);
  const openRoomIds = all.tenancies.filter((x) => x.tenant_id === t.id && !x.end_date).map((x) => x.room_id);
  const rooms = all.rooms.filter((r) => openRoomIds.includes(r.id));
  const lastPayment = [...payments].sort((a, b) => (a.paid_on < b.paid_on ? 1 : a.paid_on > b.paid_on ? -1 : a.created_at < b.created_at ? 1 : -1))[0];
  const ownBill = newestBill(bills);
  // Each meter belongs to its room, so the last reading comes from that room's last bill.
  const meters = rooms.map((r) => {
    const last = newestBill(all.bills.filter((b) => b.room_id === r.id));
    return { roomId: r.id, roomName: r.name, lastReading: last ? Number(last.current_reading) : undefined };
  });
  const anyRoomBill = rooms.length ? newestBill(all.bills.filter((b) => b.room_id && openRoomIds.includes(b.room_id))) : undefined;
  const hints: EntryHints = {
    lastMethod: lastPayment?.method ?? null,
    meters,
    lastRate: ownBill ? Number(ownBill.rate_per_unit) : anyRoomBill ? Number(anyRoomBill.rate_per_unit) : undefined,
    lastBillMonth: ownBill?.bill_month ?? null,
  };
  return { ...t, rooms, summary: summarize(t, bills, payments, asOf), hints };
}

/** Home screen: every unit with its current tenant and what they owe. */
export const getOverview = cache(async () => {
  const all = await loadAll();
  const asOf = todayIST();
  const tenants = all.tenants.map((t) => withMoney(t, all, asOf));
  const rooms: RoomOverview[] = all.rooms
    .filter((r) => !r.archived)
    .map((r) => {
      const open = all.tenancies.find((x) => x.room_id === r.id && !x.end_date);
      const tenant = open ? tenants.find((t) => t.id === open.tenant_id) ?? null : null;
      const pastCount = new Set(all.tenancies.filter((x) => x.room_id === r.id && x.end_date).map((x) => x.tenant_id)).size;
      return { ...r, tenant, pastCount };
    });
  // A tenant with two rooms owes once, not once per room.
  const totalDues = tenants.reduce((s, t) => s + t.summary.dues, 0);
  const monthPrefix = asOf.slice(0, 7);
  const collectedThisMonth = all.payments
    .filter((p) => p.paid_on.startsWith(monthPrefix) && p.method !== "advance")
    .reduce((s, p) => s + Math.round(Number(p.amount) * 100), 0);
  const occupied = rooms.filter((r) => r.tenant).length;
  const freeIds = new Set(rooms.filter((r) => !r.tenant).map((r) => r.id));
  const freeRooms = all.rooms.filter((r) => freeIds.has(r.id));
  return { rooms, tenants, totalDues, collectedThisMonth, occupied, asOf, freeRooms };
});

export const getRoomDetail = cache(async (id: string) => {
  const all = await loadAll();
  const room = all.rooms.find((r) => r.id === id);
  if (!room) return null;
  const asOf = todayIST();
  const stays = all.tenancies
    .filter((x) => x.room_id === id)
    .sort((a, b) => (a.start_date < b.start_date ? 1 : -1))
    .map((x) => {
      const t = all.tenants.find((tt) => tt.id === x.tenant_id);
      return t ? { ...x, tenant: withMoney(t, all, asOf) } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  const current = stays.find((s) => !s.end_date) ?? null;
  // Anyone still living here can take this room too, as a second room.
  const candidates = all.tenants.filter((t) => !t.move_out_date).map((t) => withMoney(t, all, asOf));
  const lastBill = newestBill(all.bills.filter((b) => b.room_id === id)) ?? null;
  return { room, stays, current, candidates, lastBill };
});

export const getTenantDetail = cache(async (id: string) => {
  const all = await loadAll();
  const tenant = all.tenants.find((t) => t.id === id);
  if (!tenant) return null;
  const asOf = todayIST();
  const t = withMoney(tenant, all, asOf);
  const bills = billsFor(id, all).sort((a, b) => (a.bill_month < b.bill_month ? 1 : a.bill_month > b.bill_month ? -1 : (a.room_name ?? "").localeCompare(b.room_name ?? "", "en", { numeric: true })));
  const payments = all.payments
    .filter((p) => p.tenant_id === id)
    .sort((a, b) => (a.paid_on < b.paid_on ? 1 : a.paid_on > b.paid_on ? -1 : a.created_at < b.created_at ? 1 : -1));
  const stays = all.tenancies
    .filter((x) => x.tenant_id === id)
    .sort((a, b) => (a.start_date < b.start_date ? 1 : -1))
    .map((x) => ({ ...x, room: all.rooms.find((r) => r.id === x.room_id) ?? null }));
  const occupiedRoomIds = new Set(all.tenancies.filter((x) => !x.end_date).map((x) => x.room_id));
  const freeRooms = all.rooms.filter((r) => !r.archived && !occupiedRoomIds.has(r.id));
  return { tenant: t, bills, payments, stays, freeRooms, asOf };
});

/** A tenant's documents with short-lived links (1 hour). Landlord only: RLS checks his login. */
export const getTenantDocuments = cache(async (tenantId: string) => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tenant_documents")
    .select("*")
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  const docs = (data ?? []) as TenantDocument[];
  const urls: Record<string, string> = {};
  if (docs.length) {
    const signed = await supabase.storage.from(DOCS_BUCKET).createSignedUrls(docs.map((d) => d.file_path), 60 * 60);
    for (const item of signed.data ?? []) if (item.path && item.signedUrl) urls[item.path] = item.signedUrl;
  }
  return docs.map((d) => ({ ...d, url: urls[d.file_path] ?? null }));
});
