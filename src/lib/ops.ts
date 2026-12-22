import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DOCS_BUCKET, METER_BUCKET } from "@/lib/env";
import { settle, summarize, toPaise, todayIST, type ExtraKind } from "@/lib/money";
import type { Bill, ExtraCharge, Payment, Settlement, Tenant } from "@/lib/types";

/**
 * The changes the app can make, shared by the app's own forms and by the AI connector.
 *
 * Every query is limited to one landlord's rows with owner_id. The app's forms use the
 * signed-in client (row level security also applies); the AI connector uses the server key,
 * so this filter is what keeps it to the landlord who signed it in.
 *
 * Deleting never removes anything: rows get deleted_at and can be restored from Trash.
 * Only purge(), offered in the app's Trash, removes a row and its files for good.
 */
export type Ctx = { sb: SupabaseClient; owner: string };
export type Result<T = { id?: string }> = ({ ok: true } & T) | { ok: false; error: string };

const fail = (error: string) => ({ ok: false as const, error });
const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const clean = (s: unknown) => (typeof s === "string" && s.trim() ? s.trim() : null);
const money = (n: unknown) => (typeof n === "number" ? n : Number(String(n ?? "").replace(/,/g, "")));

export const METHODS = ["cash", "upi", "bank", "advance", "other"] as const;
export const EXTRA_KINDS = ["past_dues", "damage", "cleaning", "other"] as const;

export async function ownTenant(ctx: Ctx, id: string): Promise<Result<{ tenant: Tenant }>> {
  if (!id) return fail("Pick a tenant.");
  const t = await ctx.sb.from("tenants").select("*").eq("owner_id", ctx.owner).eq("id", id).maybeSingle();
  if (t.error) return fail(t.error.message);
  if (!t.data || t.data.deleted_at) return fail("That tenant wasn't found.");
  return { ok: true, tenant: t.data as Tenant };
}

// ---------------------------------------------------------------- tenants and rooms

export type TenantInput = {
  name: string;
  phone?: string | null;
  move_in_date: string;
  monthly_rent: number;
  advance_amount?: number;
  note?: string | null;
};

export function checkTenant(input: Partial<TenantInput>): Result<{ row: TenantInput }> {
  const name = clean(input.name);
  const rent = money(input.monthly_rent);
  const advance = input.advance_amount === undefined || (input.advance_amount as unknown) === "" ? 0 : money(input.advance_amount);
  if (!name) return fail("Enter the tenant's name.");
  if (!isDate(input.move_in_date)) return fail("Pick a move-in date.");
  if (!Number.isFinite(rent) || rent < 0) return fail("Enter the monthly rent.");
  if (!Number.isFinite(advance) || advance < 0) return fail("The advance should be a number.");
  return {
    ok: true,
    row: { name, phone: clean(input.phone), move_in_date: input.move_in_date, monthly_rent: rent, advance_amount: advance, note: clean(input.note) },
  };
}

export async function createTenant(ctx: Ctx, input: Partial<TenantInput> & { room_ids?: string[] }): Promise<Result> {
  const parsed = checkTenant(input);
  if (!parsed.ok) return parsed;
  const roomIds = [...new Set((input.room_ids ?? []).filter(Boolean))];
  if (roomIds.length) {
    const own = await ctx.sb.from("rooms").select("id").eq("owner_id", ctx.owner).in("id", roomIds);
    if ((own.data ?? []).length !== roomIds.length) return fail("One of those rooms wasn't found.");
    const busy = await ctx.sb.from("tenancies").select("id").eq("owner_id", ctx.owner).in("room_id", roomIds).is("end_date", null);
    if (busy.data?.length) return fail("One of those rooms already has a tenant. Move them out first.");
  }
  const ins = await ctx.sb.from("tenants").insert({ ...parsed.row, owner_id: ctx.owner }).select("id").single();
  if (ins.error) return fail(ins.error.message);
  if (roomIds.length) {
    const stay = await ctx.sb.from("tenancies").insert(
      roomIds.map((room_id) => ({ owner_id: ctx.owner, tenant_id: ins.data.id, room_id, start_date: parsed.row.move_in_date })),
    );
    if (stay.error) return fail(stay.error.message);
  }
  return { ok: true, id: ins.data.id };
}

export async function updateTenant(ctx: Ctx, id: string, patch: Partial<TenantInput>): Promise<Result> {
  const current = await ownTenant(ctx, id);
  if (!current.ok) return current;
  const t = current.tenant;
  const parsed = checkTenant({
    name: patch.name ?? t.name,
    phone: patch.phone === undefined ? t.phone : patch.phone,
    move_in_date: patch.move_in_date ?? t.move_in_date,
    monthly_rent: patch.monthly_rent ?? Number(t.monthly_rent),
    advance_amount: patch.advance_amount ?? Number(t.advance_amount),
    note: patch.note === undefined ? t.note : patch.note,
  });
  if (!parsed.ok) return parsed;
  const res = await ctx.sb.from("tenants").update(parsed.row).eq("owner_id", ctx.owner).eq("id", id);
  if (res.error) return fail(res.error.message);
  return { ok: true, id };
}

/** Gives a tenant a room. "add" keeps their other rooms; "shift" moves them out of from_room_id the same day. */
export async function assignRoom(
  ctx: Ctx,
  input: { tenant_id: string; room_id: string; mode?: "add" | "shift"; from_room_id?: string | null; date?: string },
): Promise<Result> {
  const date = input.date || todayIST();
  if (!input.room_id) return fail("Pick a room.");
  if (!isDate(date)) return fail("Pick a date.");
  const own = await ownTenant(ctx, input.tenant_id);
  if (!own.ok) return own;
  const room = await ctx.sb.from("rooms").select("id, archived").eq("owner_id", ctx.owner).eq("id", input.room_id).maybeSingle();
  if (!room.data || room.data.archived) return fail("That room wasn't found.");
  const busy = await ctx.sb.from("tenancies").select("id, tenant_id").eq("owner_id", ctx.owner).eq("room_id", input.room_id).is("end_date", null);
  if (busy.data?.some((b) => b.tenant_id !== input.tenant_id)) return fail("That room already has a tenant.");
  if (busy.data?.length) return { ok: true };
  if (own.tenant.move_out_date) return fail("This tenant has moved out. Add them again as a new tenant.");
  if (date < own.tenant.move_in_date) return fail("The date can't be before they moved in.");
  if (input.mode === "shift") {
    const current = await ctx.sb
      .from("tenancies")
      .select("id, room_id, start_date")
      .eq("owner_id", ctx.owner)
      .eq("tenant_id", input.tenant_id)
      .is("end_date", null);
    const list = current.data ?? [];
    const from = list.find((x) => x.room_id === input.from_room_id) ?? (list.length === 1 ? list[0] : null);
    if (!from) return fail("Pick the room they're leaving.");
    if (date < from.start_date) return fail("The date can't be before they moved into that room.");
    const end = await ctx.sb.from("tenancies").update({ end_date: date }).eq("owner_id", ctx.owner).eq("id", from.id);
    if (end.error) return fail(end.error.message);
  }
  const res = await ctx.sb
    .from("tenancies")
    .insert({ owner_id: ctx.owner, tenant_id: input.tenant_id, room_id: input.room_id, start_date: date });
  if (res.error) return fail(res.error.message);
  return { ok: true };
}

/** Ends one of a tenant's rooms; they keep the others and their combined rent. */
export async function releaseRoom(ctx: Ctx, input: { tenant_id: string; room_id: string; date: string }): Promise<Result> {
  if (!isDate(input.date)) return fail("Pick the date.");
  const current = await ctx.sb
    .from("tenancies")
    .select("id, room_id, start_date")
    .eq("owner_id", ctx.owner)
    .eq("tenant_id", input.tenant_id)
    .is("end_date", null);
  const stay = (current.data ?? []).find((x) => x.room_id === input.room_id);
  if (!stay) return fail("They don't have that room now.");
  if ((current.data ?? []).length === 1) return fail("This is their only room. Use Move out instead.");
  if (input.date < stay.start_date) return fail("The date can't be before they took that room.");
  const res = await ctx.sb.from("tenancies").update({ end_date: input.date }).eq("owner_id", ctx.owner).eq("id", stay.id);
  if (res.error) return fail(res.error.message);
  return { ok: true };
}

// ---------------------------------------------------------------- money in and out

async function advanceLeft(ctx: Ctx, tenant: Tenant) {
  const [used, refunds] = await Promise.all([
    ctx.sb.from("payments").select("amount, deleted_at").eq("owner_id", ctx.owner).eq("tenant_id", tenant.id).eq("method", "advance"),
    ctx.sb.from("settlements").select("refund_amount, deleted_at").eq("owner_id", ctx.owner).eq("tenant_id", tenant.id),
  ]);
  const spent = (used.data ?? []).filter((p) => !p.deleted_at).reduce((s, p) => s + toPaise(p.amount), 0);
  const back = (refunds.error ? [] : refunds.data ?? []).filter((x) => !x.deleted_at).reduce((s, x) => s + toPaise(x.refund_amount), 0);
  return Math.max(0, toPaise(tenant.advance_amount) - spent - back);
}

export async function addPayment(
  ctx: Ctx,
  input: { tenant_id: string; amount: number; paid_on?: string; method?: string; note?: string | null },
): Promise<Result> {
  const amount = money(input.amount);
  const paidOn = input.paid_on || todayIST();
  const method = input.method || "cash";
  if (!Number.isFinite(amount) || amount <= 0) return fail("Enter the amount paid.");
  if (!isDate(paidOn)) return fail("Pick the date it was paid.");
  if (!(METHODS as readonly string[]).includes(method)) return fail("Pick how it was paid.");
  const own = await ownTenant(ctx, input.tenant_id);
  if (!own.ok) return own;
  if (method === "advance") {
    const left = await advanceLeft(ctx, own.tenant);
    if (toPaise(amount) > left) return fail(`Only ₹${(left / 100).toLocaleString("en-IN")} of the advance is left.`);
  }
  const res = await ctx.sb
    .from("payments")
    .insert({ owner_id: ctx.owner, tenant_id: input.tenant_id, amount, paid_on: paidOn, method, note: clean(input.note) })
    .select("id")
    .single();
  if (res.error) return fail(res.error.message);
  return { ok: true, id: res.data.id };
}

export type MeterInput = { room_id?: string | null; previous_reading?: number | null; current_reading: number; photo_path?: string | null };

/**
 * One bill per meter for a month. Left out, the previous reading is the meter's last reading.
 * A tenant with two rooms reads two meters; the rows share the month and rate.
 */
export async function addBill(
  ctx: Ctx,
  input: { tenant_id: string; bill_month: string; rate_per_unit: number; meters: MeterInput[]; note?: string | null },
): Promise<Result> {
  const month = input.bill_month?.slice(0, 7);
  const rate = money(input.rate_per_unit);
  if (!/^\d{4}-\d{2}$/.test(month ?? "")) return fail("Pick the month this bill is for.");
  if (!Number.isFinite(rate) || rate < 0) return fail("Enter the rate per unit.");
  if (!input.meters?.length) return fail("Enter the current meter reading.");
  const own = await ownTenant(ctx, input.tenant_id);
  if (!own.ok) return own;
  const open = await ctx.sb.from("tenancies").select("room_id").eq("owner_id", ctx.owner).eq("tenant_id", input.tenant_id).is("end_date", null);
  const openRooms = [...new Set((open.data ?? []).map((x) => x.room_id as string))];

  const rows = [];
  for (let i = 0; i < input.meters.length; i++) {
    const m = input.meters[i];
    const label = input.meters.length > 1 ? ` for meter ${i + 1}` : "";
    const roomId = m.room_id || (openRooms.length === 1 ? openRooms[0] : null);
    if (m.room_id && !openRooms.includes(m.room_id)) return fail("That room isn't theirs now.");
    if (!roomId && openRooms.length > 1) return fail("Say which room each meter reading is for.");
    let previous = m.previous_reading === null || m.previous_reading === undefined ? NaN : money(m.previous_reading);
    if (!Number.isFinite(previous) && roomId) {
      const last = await ctx.sb
        .from("electricity_bills")
        .select("current_reading, deleted_at")
        .eq("owner_id", ctx.owner)
        .eq("room_id", roomId)
        .order("bill_month", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(5);
      const row = (last.data ?? []).find((b) => !b.deleted_at);
      if (row) previous = Number(row.current_reading);
    }
    const current = money(m.current_reading);
    if (!Number.isFinite(previous) || previous < 0) return fail(`Enter the previous reading${label}.`);
    if (!Number.isFinite(current)) return fail(`Enter the current reading${label}.`);
    if (current < previous) return fail(`The current reading${label} should be at least the previous one (${previous}).`);
    const photo = m.photo_path || null;
    if (photo && (!photo.startsWith(`${ctx.owner}/`) || photo.includes(".."))) return fail("That photo upload didn't look right. Try again.");
    rows.push({
      owner_id: ctx.owner,
      tenant_id: input.tenant_id,
      room_id: roomId,
      bill_month: `${month}-01`,
      previous_reading: previous,
      current_reading: current,
      rate_per_unit: rate,
      photo_path: photo,
      note: clean(input.note),
    });
  }
  const res = await ctx.sb.from("electricity_bills").insert(rows).select("id");
  if (res.error) return fail(res.error.message);
  return { ok: true, id: res.data?.[0]?.id };
}

export async function addCharge(
  ctx: Ctx,
  input: { tenant_id: string; kind: ExtraKind; amount: number; charged_on?: string; note?: string | null },
): Promise<Result> {
  const amount = money(input.amount);
  const date = input.charged_on || todayIST();
  if (!(EXTRA_KINDS as readonly string[]).includes(input.kind)) return fail("Pick what the charge is for.");
  if (!Number.isFinite(amount) || amount <= 0) return fail("Enter the amount.");
  if (!isDate(date)) return fail("Pick the date.");
  const own = await ownTenant(ctx, input.tenant_id);
  if (!own.ok) return own;
  const res = await ctx.sb
    .from("extra_charges")
    .insert({ owner_id: ctx.owner, tenant_id: input.tenant_id, kind: input.kind, amount, charged_on: date, note: clean(input.note) })
    .select("id")
    .single();
  if (res.error) return fail(res.error.message);
  return { ok: true, id: res.data.id };
}

/**
 * Dues from before the app: the app counts rent from `ledger_start`, and whatever was
 * pending before that goes in as one charge dated the day before. Saving again replaces it.
 * An empty start date goes back to counting rent from move-in.
 */
export async function setOpeningBalance(
  ctx: Ctx,
  input: { tenant_id: string; ledger_start?: string | null; amount?: number; note?: string | null },
): Promise<Result> {
  const own = await ownTenant(ctx, input.tenant_id);
  if (!own.ok) return own;
  const start = input.ledger_start || null;
  const amount = input.amount === undefined || (input.amount as unknown) === "" ? 0 : money(input.amount);
  if (start && !isDate(start)) return fail("Pick the date the app should count rent from.");
  if (start && start < own.tenant.move_in_date) return fail("That date is before they moved in. Leave it empty to count from move-in.");
  if (!Number.isFinite(amount) || amount < 0) return fail("Enter the pending amount, or 0.");
  const up = await ctx.sb.from("tenants").update({ ledger_start: start }).eq("owner_id", ctx.owner).eq("id", input.tenant_id);
  if (up.error) return fail(up.error.message);
  // The old figure goes to Trash, so it can be brought back.
  const old = await ctx.sb
    .from("extra_charges")
    .update({ deleted_at: new Date().toISOString() })
    .eq("owner_id", ctx.owner)
    .eq("tenant_id", input.tenant_id)
    .eq("kind", "past_dues")
    .is("deleted_at", null);
  if (old.error) return fail(old.error.message);
  if (amount > 0) {
    const day = addDays(start ?? own.tenant.move_in_date, -1);
    const res = await ctx.sb
      .from("extra_charges")
      .insert({ owner_id: ctx.owner, tenant_id: input.tenant_id, kind: "past_dues", amount, charged_on: day, note: clean(input.note) })
      .select("id")
      .single();
    if (res.error) return fail(res.error.message);
    return { ok: true, id: res.data.id };
  }
  return { ok: true };
}

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// ---------------------------------------------------------------- reading one tenant's account

export async function tenantMoney(ctx: Ctx, tenant: Tenant, asOf = todayIST()) {
  const q = <T>(table: string) =>
    ctx.sb.from(table).select("*").eq("owner_id", ctx.owner).eq("tenant_id", tenant.id) as unknown as Promise<{ data: T[] | null; error: unknown }>;
  const [bills, payments, extras, settlements] = await Promise.all([
    q<Bill>("electricity_bills"),
    q<Payment>("payments"),
    q<ExtraCharge>("extra_charges"),
    q<Settlement>("settlements"),
  ]);
  const live = <T extends { deleted_at?: string | null }>(r: { data: T[] | null; error: unknown }) =>
    (r.error ? [] : r.data ?? []).filter((x) => !x.deleted_at);
  const b = live(bills);
  const p = live(payments);
  const x = live(extras);
  const s = live(settlements);
  return { bills: b, payments: p, extras: x, settlements: s, summary: summarize(tenant, b, p, asOf, x, s) };
}

// ---------------------------------------------------------------- moving out and settling up

export type Deduction = { kind: Exclude<ExtraKind, "past_dues">; amount: number; note?: string | null };

export type SettleInput = {
  tenant_id: string;
  date?: string;
  deductions?: Deduction[];
  /** Set the advance against what's owed and record the result. Default true. */
  settle?: boolean;
  refund_given?: boolean;
  refund_method?: "cash" | "upi" | "bank" | "other";
  note?: string | null;
};

/** Ends all of a tenant's rooms on the date, then settles their advance against what they owe. */
export async function moveOut(ctx: Ctx, input: SettleInput): Promise<Result<{ id?: string; settlement?: SettlementResult }>> {
  const date = input.date || todayIST();
  if (!isDate(date)) return fail("Pick the move-out date.");
  const own = await ownTenant(ctx, input.tenant_id);
  if (!own.ok) return own;
  if (date < own.tenant.move_in_date) return fail("Move-out can't be before move-in.");
  const bad = checkDeductions(input.deductions);
  if (bad) return fail(bad);
  const current = await ctx.sb
    .from("tenancies")
    .select("id, start_date")
    .eq("owner_id", ctx.owner)
    .eq("tenant_id", input.tenant_id)
    .is("end_date", null);
  for (const stay of current.data ?? []) {
    const end = await ctx.sb
      .from("tenancies")
      .update({ end_date: date < stay.start_date ? stay.start_date : date })
      .eq("owner_id", ctx.owner)
      .eq("id", stay.id);
    if (end.error) return fail(end.error.message);
  }
  const res = await ctx.sb.from("tenants").update({ move_out_date: date }).eq("owner_id", ctx.owner).eq("id", input.tenant_id);
  if (res.error) return fail(res.error.message);
  if (input.settle === false) {
    for (const d of input.deductions ?? []) {
      const r = await addCharge(ctx, { tenant_id: input.tenant_id, kind: d.kind, amount: d.amount, charged_on: date, note: d.note });
      if (!r.ok) return r;
    }
    return { ok: true, id: input.tenant_id };
  }
  const s = await settleTenant(ctx, { ...input, date });
  if (!s.ok) return s;
  return { ok: true, id: input.tenant_id, settlement: s.settlement };
}

function checkDeductions(list: Deduction[] | undefined) {
  for (const d of list ?? []) {
    if (!["damage", "cleaning", "other"].includes(d.kind)) return "Pick what each deduction is for.";
    const n = money(d.amount);
    if (!Number.isFinite(n) || n <= 0) return "Enter an amount for each deduction.";
  }
  return null;
}

export type SettlementResult = { dues: number; held: number; used: number; refund: number; collect: number; creditBack: number };

/**
 * Sets the advance left against everything owed: rent, electricity, dues from before
 * and any deductions. The part of the advance used is recorded as a payment from the
 * advance; the rest is a refund owed (or given), or the balance is still to collect.
 */
export async function settleTenant(ctx: Ctx, input: SettleInput): Promise<Result<{ id?: string; settlement?: SettlementResult }>> {
  const date = input.date || todayIST();
  if (!isDate(date)) return fail("Pick the date.");
  const own = await ownTenant(ctx, input.tenant_id);
  if (!own.ok) return own;
  const bad = checkDeductions(input.deductions);
  if (bad) return fail(bad);
  const existing = await ctx.sb
    .from("settlements")
    .select("id, deleted_at")
    .eq("owner_id", ctx.owner)
    .eq("tenant_id", input.tenant_id);
  if (existing.error) return fail(existing.error.message);
  if ((existing.data ?? []).some((x) => !x.deleted_at)) return fail("This tenant is already settled. Delete that settlement first to redo it.");
  for (const d of input.deductions ?? []) {
    const r = await addCharge(ctx, { tenant_id: input.tenant_id, kind: d.kind, amount: d.amount, charged_on: date, note: d.note });
    if (!r.ok) return r;
  }
  const { summary } = await tenantMoney(ctx, own.tenant, date > todayIST() ? date : todayIST());
  const out = settle(summary);
  let paymentId: string | null = null;
  if (out.used > 0) {
    const pay = await ctx.sb
      .from("payments")
      .insert({
        owner_id: ctx.owner,
        tenant_id: input.tenant_id,
        amount: out.used / 100,
        paid_on: date,
        method: "advance",
        note: "Set against dues at move-out",
      })
      .select("id")
      .single();
    if (pay.error) return fail(pay.error.message);
    paymentId = pay.data.id;
  }
  const row = await ctx.sb
    .from("settlements")
    .insert({
      owner_id: ctx.owner,
      tenant_id: input.tenant_id,
      settled_on: date,
      dues: out.dues / 100,
      advance_held: out.held / 100,
      advance_used: out.used / 100,
      refund_amount: out.refund / 100,
      collect_amount: out.collect / 100,
      payment_id: paymentId,
      refund_paid_on: input.refund_given && out.refund > 0 ? date : null,
      refund_method: input.refund_given && out.refund > 0 ? input.refund_method ?? "cash" : null,
      note: clean(input.note),
    })
    .select("id")
    .single();
  if (row.error) return fail(row.error.message);
  return { ok: true, id: row.data.id, settlement: out };
}

export async function markRefundGiven(
  ctx: Ctx,
  input: { settlement_id: string; date?: string; method?: "cash" | "upi" | "bank" | "other" },
): Promise<Result> {
  const date = input.date || todayIST();
  if (!isDate(date)) return fail("Pick the date.");
  const res = await ctx.sb
    .from("settlements")
    .update({ refund_paid_on: date, refund_method: input.method ?? "cash" })
    .eq("owner_id", ctx.owner)
    .eq("id", input.settlement_id)
    .is("deleted_at", null)
    .select("id");
  if (res.error) return fail(res.error.message);
  if (!res.data?.length) return fail("That settlement wasn't found.");
  return { ok: true, id: input.settlement_id };
}

// ---------------------------------------------------------------- trash

export const TRASH_KINDS = ["tenant", "payment", "bill", "charge", "document", "settlement"] as const;
export type TrashKind = (typeof TRASH_KINDS)[number];
const TABLE: Record<TrashKind, string> = {
  tenant: "tenants",
  payment: "payments",
  bill: "electricity_bills",
  charge: "extra_charges",
  document: "tenant_documents",
  settlement: "settlements",
};

/** Moves a row to Trash. A tenant's rooms are freed; the rest of their records go with them. */
export async function softDelete(ctx: Ctx, kind: TrashKind, id: string): Promise<Result> {
  if (!TABLE[kind] || !id) return fail("Nothing to delete.");
  const now = new Date().toISOString();
  const res = await ctx.sb.from(TABLE[kind]).update({ deleted_at: now }).eq("owner_id", ctx.owner).eq("id", id).is("deleted_at", null).select("id");
  if (res.error) return fail(res.error.message);
  if (!res.data?.length) return fail("That wasn't found, or it's already in Trash.");
  if (kind === "tenant") {
    const today = todayIST();
    const open = await ctx.sb.from("tenancies").select("id, start_date").eq("owner_id", ctx.owner).eq("tenant_id", id).is("end_date", null);
    for (const s of open.data ?? []) {
      await ctx.sb.from("tenancies").update({ end_date: today < s.start_date ? s.start_date : today }).eq("owner_id", ctx.owner).eq("id", s.id);
    }
  }
  if (kind === "settlement") {
    // The payment taken from the advance goes with the settlement.
    const s = await ctx.sb.from("settlements").select("payment_id").eq("owner_id", ctx.owner).eq("id", id).single();
    if (s.data?.payment_id) await ctx.sb.from("payments").update({ deleted_at: now }).eq("owner_id", ctx.owner).eq("id", s.data.payment_id);
  }
  return { ok: true, id };
}

export async function restore(ctx: Ctx, kind: TrashKind, id: string): Promise<Result> {
  if (!TABLE[kind] || !id) return fail("Nothing to restore.");
  const res = await ctx.sb.from(TABLE[kind]).update({ deleted_at: null }).eq("owner_id", ctx.owner).eq("id", id).select("id");
  if (res.error) return fail(res.error.message);
  if (!res.data?.length) return fail("That wasn't found.");
  if (kind === "settlement") {
    const s = await ctx.sb.from("settlements").select("payment_id").eq("owner_id", ctx.owner).eq("id", id).single();
    if (s.data?.payment_id) await ctx.sb.from("payments").update({ deleted_at: null }).eq("owner_id", ctx.owner).eq("id", s.data.payment_id);
  }
  return { ok: true, id };
}

/** Deletes a row in Trash for good, with its photos and files. Only offered in the app's Trash. */
export async function purge(ctx: Ctx, kind: TrashKind, id: string): Promise<Result> {
  if (!TABLE[kind] || !id) return fail("Nothing to delete.");
  const row = await ctx.sb.from(TABLE[kind]).select("deleted_at").eq("owner_id", ctx.owner).eq("id", id).maybeSingle();
  if (!row.data?.deleted_at) return fail("Only things in Trash can be deleted for good.");
  if (kind === "tenant" || kind === "bill") {
    const q = ctx.sb.from("electricity_bills").select("photo_path").eq("owner_id", ctx.owner);
    const photos = await (kind === "tenant" ? q.eq("tenant_id", id) : q.eq("id", id));
    const paths = (photos.data ?? []).map((p) => p.photo_path).filter(Boolean) as string[];
    if (paths.length) await ctx.sb.storage.from(METER_BUCKET).remove(paths);
  }
  if (kind === "tenant" || kind === "document") {
    const q = ctx.sb.from("tenant_documents").select("file_path").eq("owner_id", ctx.owner);
    const docs = await (kind === "tenant" ? q.eq("tenant_id", id) : q.eq("id", id));
    const paths = (docs.data ?? []).map((d) => d.file_path).filter(Boolean) as string[];
    if (paths.length) await ctx.sb.storage.from(DOCS_BUCKET).remove(paths);
  }
  const res = await ctx.sb.from(TABLE[kind]).delete().eq("owner_id", ctx.owner).eq("id", id);
  if (res.error) return fail(res.error.message);
  return { ok: true };
}
