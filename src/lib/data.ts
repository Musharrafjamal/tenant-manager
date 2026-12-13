import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { summarize, todayIST, type Summary } from "@/lib/money";
import type { Bill, EntryHints, Payment, Room, Tenancy, Tenant } from "@/lib/types";

export type TenantWithMoney = Tenant & { summary: Summary; room: Room | null; hints: EntryHints };

export type RoomOverview = Room & {
  tenant: TenantWithMoney | null;
  pastCount: number;
};

/** One read of everything per request, shared by the page and its metadata. */
const loadAll = cache(async function loadAll() {
  const supabase = await createClient();
  const [rooms, tenants, tenancies, bills, payments] = await Promise.all([
    supabase.from("rooms").select("*").order("name"),
    supabase.from("tenants").select("*").order("name"),
    supabase.from("tenancies").select("*").order("start_date"),
    supabase.from("electricity_bills").select("*"),
    supabase.from("payments").select("*"),
  ]);
  const err = rooms.error ?? tenants.error ?? tenancies.error ?? bills.error ?? payments.error;
  if (err) throw new Error(err.message);
  return {
    rooms: (rooms.data ?? []) as Room[],
    tenants: (tenants.data ?? []) as Tenant[],
    tenancies: (tenancies.data ?? []) as Tenancy[],
    bills: (bills.data ?? []) as Bill[],
    payments: (payments.data ?? []) as Payment[],
  };
});

function withMoney(
  t: Tenant,
  all: Awaited<ReturnType<typeof loadAll>>,
  asOf: string,
): TenantWithMoney {
  const bills = all.bills.filter((b) => b.tenant_id === t.id);
  const payments = all.payments.filter((p) => p.tenant_id === t.id);
  const open = all.tenancies.find((x) => x.tenant_id === t.id && !x.end_date);
  const room = open ? all.rooms.find((r) => r.id === open.room_id) ?? null : null;
  const lastPayment = [...payments].sort((a, b) => (a.paid_on < b.paid_on ? 1 : a.paid_on > b.paid_on ? -1 : a.created_at < b.created_at ? 1 : -1))[0];
  const newest = (list: Bill[]) => [...list].sort((a, b) => (a.bill_month < b.bill_month ? 1 : -1))[0];
  // The meter belongs to the room, so the last reading comes from the room's last bill.
  const roomBill = room ? newest(all.bills.filter((b) => b.room_id === room.id)) : undefined;
  const ownBill = newest(bills);
  const hints: EntryHints = {
    lastMethod: lastPayment?.method ?? null,
    lastReading: roomBill ? Number(roomBill.current_reading) : undefined,
    lastRate: ownBill ? Number(ownBill.rate_per_unit) : roomBill ? Number(roomBill.rate_per_unit) : undefined,
    lastBillMonth: ownBill?.bill_month ?? null,
  };
  return { ...t, room, summary: summarize(t, bills, payments, asOf), hints };
}

/** Home screen: every room with its current tenant and what they owe. */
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
    .map((x) => ({ ...x, tenant: withMoney(all.tenants.find((t) => t.id === x.tenant_id)!, all, asOf) }))
    .filter((x) => x.tenant);
  const current = stays.find((s) => !s.end_date) ?? null;
  const unassigned = all.tenants
    .filter((t) => !t.move_out_date && !all.tenancies.some((x) => x.tenant_id === t.id && !x.end_date))
    .map((t) => withMoney(t, all, asOf));
  const lastBill = current
    ? all.bills
        .filter((b) => b.room_id === id)
        .sort((a, b) => (a.bill_month < b.bill_month ? 1 : -1))[0] ?? null
    : null;
  return { room, stays, current, unassigned, lastBill, rooms: all.rooms.filter((r) => !r.archived) };
});

export const getTenantDetail = cache(async (id: string) => {
  const all = await loadAll();
  const tenant = all.tenants.find((t) => t.id === id);
  if (!tenant) return null;
  const asOf = todayIST();
  const t = withMoney(tenant, all, asOf);
  const bills = all.bills
    .filter((b) => b.tenant_id === id)
    .sort((a, b) => (a.bill_month < b.bill_month ? 1 : -1));
  const payments = all.payments
    .filter((p) => p.tenant_id === id)
    .sort((a, b) => (a.paid_on < b.paid_on ? 1 : a.paid_on > b.paid_on ? -1 : a.created_at < b.created_at ? 1 : -1));
  const stays = all.tenancies
    .filter((x) => x.tenant_id === id)
    .sort((a, b) => (a.start_date < b.start_date ? 1 : -1))
    .map((x) => ({ ...x, room: all.rooms.find((r) => r.id === x.room_id) ?? null }));
  const occupiedRoomIds = new Set(all.tenancies.filter((x) => !x.end_date).map((x) => x.room_id));
  const freeRooms = all.rooms.filter((r) => !r.archived && !occupiedRoomIds.has(r.id));
  // Last reading in this room, to prefill the next bill.
  const roomId = t.room?.id;
  const lastRoomBill = roomId
    ? all.bills.filter((b) => b.room_id === roomId).sort((a, b) => (a.bill_month < b.bill_month ? 1 : -1))[0] ?? null
    : null;
  return { tenant: t, bills, payments, stays, freeRooms, lastRoomBill, asOf };
});
