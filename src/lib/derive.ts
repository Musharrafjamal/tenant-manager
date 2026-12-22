/**
 * Everything the landlord screens show, worked out from one copy of the data.
 * Pure functions with no I/O, so they run in the browser on the cached copy:
 * moving between screens needs no trip to the server.
 */
import { summarize, type Summary } from "@/lib/money";
import { compareUnits } from "@/lib/units";
import type { Bill, EntryHints, ExtraCharge, Payment, Room, Settlement, Tenancy, Tenant, TenantDocument } from "@/lib/types";

export type Dataset = {
  userId: string;
  fetchedAt: number;
  rooms: Room[];
  tenants: Tenant[];
  tenancies: Tenancy[];
  bills: Bill[];
  payments: Payment[];
  documents: TenantDocument[];
  /** Absent in copies saved on the phone before these were added. */
  extras?: ExtraCharge[];
  settlements?: Settlement[];
  /** Short-lived links to private files, by storage path. */
  photoUrls: Record<string, string>;
  docUrls: Record<string, string>;
};

const liveCache = new WeakMap<Dataset, Dataset>();

/**
 * The data with deleted rows taken out. Deleted rows stay in the copy so Trash can list them,
 * and everything else on the screens works from this view.
 */
export function live(ds: Dataset): Dataset {
  const hit = liveCache.get(ds);
  if (hit) return hit;
  const tenants = ds.tenants.filter((t) => !t.deleted_at);
  const ids = new Set(tenants.map((t) => t.id));
  const out: Dataset = {
    ...ds,
    tenants,
    tenancies: ds.tenancies.filter((x) => ids.has(x.tenant_id)),
    bills: ds.bills.filter((b) => !b.deleted_at && ids.has(b.tenant_id)),
    payments: ds.payments.filter((p) => !p.deleted_at && ids.has(p.tenant_id)),
    documents: ds.documents.filter((d) => !d.deleted_at && ids.has(d.tenant_id)),
    extras: (ds.extras ?? []).filter((x) => !x.deleted_at && ids.has(x.tenant_id)),
    settlements: (ds.settlements ?? []).filter((x) => !x.deleted_at && ids.has(x.tenant_id)),
  };
  liveCache.set(ds, out);
  liveCache.set(out, out);
  return out;
}

export type TrashItem = {
  kind: "tenant" | "payment" | "bill" | "charge" | "document" | "settlement";
  id: string;
  title: string;
  detail: string;
  deletedAt: string;
};

/** Everything deleted, newest first. Items of a deleted tenant come back with the tenant. */
export function trash(ds: Dataset): TrashItem[] {
  const name = (id: string) => ds.tenants.find((t) => t.id === id)?.name ?? "A tenant";
  const gone = new Set(ds.tenants.filter((t) => t.deleted_at).map((t) => t.id));
  const rupee = (n: number) => `₹${Number(n).toLocaleString("en-IN")}`;
  const items: TrashItem[] = [
    ...ds.tenants.filter((t) => t.deleted_at).map((t) => ({
      kind: "tenant" as const, id: t.id, title: t.name, detail: "Tenant, with their bills, payments and documents", deletedAt: t.deleted_at!,
    })),
    ...ds.payments.filter((p) => p.deleted_at && !gone.has(p.tenant_id)).map((p) => ({
      kind: "payment" as const, id: p.id, title: `Payment of ${rupee(p.amount)}`, detail: `${name(p.tenant_id)}, paid ${p.paid_on}`, deletedAt: p.deleted_at!,
    })),
    ...ds.bills.filter((b) => b.deleted_at && !gone.has(b.tenant_id)).map((b) => ({
      kind: "bill" as const, id: b.id, title: `Electricity bill of ${rupee(b.amount)}`, detail: `${name(b.tenant_id)}, ${b.bill_month.slice(0, 7)}`, deletedAt: b.deleted_at!,
    })),
    ...(ds.extras ?? []).filter((x) => x.deleted_at && !gone.has(x.tenant_id)).map((x) => ({
      kind: "charge" as const, id: x.id, title: `Charge of ${rupee(x.amount)}`, detail: `${name(x.tenant_id)}${x.note ? `, ${x.note}` : ""}`, deletedAt: x.deleted_at!,
    })),
    ...(ds.settlements ?? []).filter((x) => x.deleted_at && !gone.has(x.tenant_id)).map((x) => ({
      kind: "settlement" as const, id: x.id, title: "Move-out settlement", detail: `${name(x.tenant_id)}, ${x.settled_on}`, deletedAt: x.deleted_at!,
    })),
    ...ds.documents.filter((d) => d.deleted_at && !gone.has(d.tenant_id)).map((d) => ({
      kind: "document" as const, id: d.id, title: "Document", detail: name(d.tenant_id), deletedAt: d.deleted_at!,
    })),
  ];
  return items.sort((a, b) => (a.deletedAt < b.deletedAt ? 1 : -1));
}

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
  const extras = (ds.extras ?? []).filter((x) => x.tenant_id === t.id);
  const settlements = (ds.settlements ?? []).filter((x) => x.tenant_id === t.id);
  return { ...t, rooms, summary: summarize(t, bills, payments, asOf, extras, settlements), hints };
}

/** Home and tenant list: every unit with its tenant, and the totals. */
export function overview(ds: Dataset, asOf: string) {
  ds = live(ds);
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
  ds = live(ds);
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
  ds = live(ds);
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
  const extras = (ds.extras ?? [])
    .filter((x) => x.tenant_id === id)
    .sort((a, b) => (a.charged_on < b.charged_on ? 1 : -1));
  const settlement =
    (ds.settlements ?? []).filter((x) => x.tenant_id === id).sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0] ?? null;
  return { tenant: t, bills, payments, stays, freeRooms, docs, extras, settlement };
}
