/**
 * Everything the landlord screens show, worked out from one copy of the data.
 * Pure functions with no I/O, so they run in the browser on the cached copy:
 * moving between screens needs no trip to the server.
 */
import { summarize, type Summary } from "@/lib/money";
import { compareUnits } from "@/lib/units";
import type { Bill, EntryHints, Payment, Room, Tenancy, Tenant, TenantDocument } from "@/lib/types";

export type Dataset = {
  userId: string;
  fetchedAt: number;
  rooms: Room[];
  tenants: Tenant[];
  tenancies: Tenancy[];
  bills: Bill[];
  payments: Payment[];
  documents: TenantDocument[];
  /** Short-lived links to private files, by storage path. */
  photoUrls: Record<string, string>;
  docUrls: Record<string, string>;
};

export type TenantWithMoney = Tenant & { summary: Summary; rooms: Room[]; hints: EntryHints };
export type RoomOverview = Room & { tenant: TenantWithMoney | null; pastCount: number };

const newestBill = <T extends Bill>(list: T[]) =>
  [...list].sort((a, b) =>
    a.bill_month < b.bill_month ? 1 : a.bill_month > b.bill_month ? -1 : a.created_at < b.created_at ? 1 : -1,
  )[0];

/** Bills with their room's name, so a tenant with two meters sees which is which. */
export function billsFor(tenantId: string, ds: Dataset) {
  const own = ds.bills.filter((b) => b.tenant_id === tenantId);
  const multi = new Set(own.map((b) => b.room_id)).size > 1;
  return own.map((b) => ({
    ...b,
    room_name: multi ? ds.rooms.find((r) => r.id === b.room_id)?.name ?? null : null,
    photoUrl: b.photo_path ? ds.photoUrls[b.photo_path] ?? null : null,
  }));
}

function withMoney(t: Tenant, ds: Dataset, asOf: string): TenantWithMoney {
  const bills = billsFor(t.id, ds);
  const payments = ds.payments.filter((p) => p.tenant_id === t.id);
  const openRoomIds = ds.tenancies.filter((x) => x.tenant_id === t.id && !x.end_date).map((x) => x.room_id);
  const rooms = ds.rooms.filter((r) => openRoomIds.includes(r.id));
  const lastPayment = [...payments].sort((a, b) =>
    a.paid_on < b.paid_on ? 1 : a.paid_on > b.paid_on ? -1 : a.created_at < b.created_at ? 1 : -1,
  )[0];
  const ownBill = newestBill(bills);
  // Each meter belongs to its room, so the last reading comes from that room's last bill.
  const meters = rooms.map((r) => {
    const last = newestBill(ds.bills.filter((b) => b.room_id === r.id));
    return { roomId: r.id, roomName: r.name, lastReading: last ? Number(last.current_reading) : undefined };
  });
  const anyRoomBill = newestBill(ds.bills.filter((b) => b.room_id && openRoomIds.includes(b.room_id)));
  const hints: EntryHints = {
    lastMethod: lastPayment?.method ?? null,
    meters,
    lastRate: ownBill ? Number(ownBill.rate_per_unit) : anyRoomBill ? Number(anyRoomBill.rate_per_unit) : undefined,
    lastBillMonth: ownBill?.bill_month ?? null,
  };
  return { ...t, rooms, summary: summarize(t, bills, payments, asOf), hints };
}

/** Home and tenant list: every unit with its tenant, and the totals. */
export function overview(ds: Dataset, asOf: string) {
  const sortedRooms = [...ds.rooms].sort(compareUnits);
  const tenants = ds.tenants.map((t) => withMoney(t, ds, asOf)).sort((a, b) => a.name.localeCompare(b.name));
  const rooms: RoomOverview[] = sortedRooms
    .filter((r) => !r.archived)
    .map((r) => {
      const open = ds.tenancies.find((x) => x.room_id === r.id && !x.end_date);
      const tenant = open ? tenants.find((t) => t.id === open.tenant_id) ?? null : null;
      const pastCount = new Set(ds.tenancies.filter((x) => x.room_id === r.id && x.end_date).map((x) => x.tenant_id)).size;
      return { ...r, tenant, pastCount };
    });
  // A tenant with two rooms owes once, not once per room.
  const totalDues = tenants.reduce((s, t) => s + t.summary.dues, 0);
  const monthPrefix = asOf.slice(0, 7);
  const collectedThisMonth = ds.payments
    .filter((p) => p.paid_on.startsWith(monthPrefix) && p.method !== "advance")
    .reduce((s, p) => s + Math.round(Number(p.amount) * 100), 0);
  const occupied = rooms.filter((r) => r.tenant).length;
  const freeRooms = sortedRooms.filter((r) => !r.archived && !rooms.find((x) => x.id === r.id)?.tenant);
  return { rooms, tenants, totalDues, collectedThisMonth, occupied, freeRooms };
}

export function roomDetail(ds: Dataset, id: string, asOf: string) {
  const room = ds.rooms.find((r) => r.id === id);
  if (!room) return null;
  const stays = ds.tenancies
    .filter((x) => x.room_id === id)
    .sort((a, b) => (a.start_date < b.start_date ? 1 : -1))
    .map((x) => {
      const t = ds.tenants.find((tt) => tt.id === x.tenant_id);
      return t ? { ...x, tenant: withMoney(t, ds, asOf) } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  const current = stays.find((s) => !s.end_date) ?? null;
  // Anyone still living here can take this room too, as a second room.
  const candidates = ds.tenants.filter((t) => !t.move_out_date).map((t) => withMoney(t, ds, asOf));
  return { room, stays, current, candidates };
}

export function tenantDetail(ds: Dataset, id: string, asOf: string) {
  const tenant = ds.tenants.find((t) => t.id === id);
  if (!tenant) return null;
  const t = withMoney(tenant, ds, asOf);
  const bills = billsFor(id, ds).sort((a, b) =>
    a.bill_month < b.bill_month
      ? 1
      : a.bill_month > b.bill_month
        ? -1
        : (a.room_name ?? "").localeCompare(b.room_name ?? "", "en", { numeric: true }),
  );
  const payments = ds.payments
    .filter((p) => p.tenant_id === id)
    .sort((a, b) => (a.paid_on < b.paid_on ? 1 : a.paid_on > b.paid_on ? -1 : a.created_at < b.created_at ? 1 : -1));
  const stays = ds.tenancies
    .filter((x) => x.tenant_id === id)
    .sort((a, b) => (a.start_date < b.start_date ? 1 : -1))
    .map((x) => ({ ...x, room: ds.rooms.find((r) => r.id === x.room_id) ?? null }));
  const occupied = new Set(ds.tenancies.filter((x) => !x.end_date).map((x) => x.room_id));
  const freeRooms = [...ds.rooms].sort(compareUnits).filter((r) => !r.archived && !occupied.has(r.id));
  const docs = ds.documents
    .filter((d) => d.tenant_id === id)
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    .map((d) => ({ ...d, url: ds.docUrls[d.file_path] ?? null }));
  return { tenant: t, bills, payments, stays, freeRooms, docs };
}
