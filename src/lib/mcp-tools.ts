import "server-only";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { live, overview, tenantDetail, trash, type Dataset } from "@/lib/derive";
import { fromPaise, settle, todayIST } from "@/lib/money";
import * as ops from "@/lib/ops";
import { admin } from "@/lib/oauth";
import type { Room } from "@/lib/types";

/**
 * Tools the AI apps can use. Everything is limited to the landlord who approved the app.
 * Tenant documents (ID proof and the like) are never read here.
 */

type Extra = { http?: { authInfo?: { extra?: Record<string, unknown> } } };

const ownerOf = (ctx: unknown) => {
  const owner = (ctx as Extra)?.http?.authInfo?.extra?.owner;
  if (typeof owner !== "string") throw new Error("Not signed in.");
  return owner;
};
const opsCtx = (ctx: unknown): ops.Ctx => ({ sb: admin(), owner: ownerOf(ctx) });

async function dataset(owner: string): Promise<Dataset> {
  const sb = admin();
  const q = (table: string) => sb.from(table).select("*").eq("owner_id", owner);
  const [rooms, tenants, tenancies, bills, payments, extras, settlements] = await Promise.all([
    q("rooms"),
    q("tenants"),
    q("tenancies"),
    q("electricity_bills"),
    q("payments"),
    q("extra_charges"),
    q("settlements"),
  ]);
  const err = rooms.error ?? tenants.error ?? tenancies.error ?? bills.error ?? payments.error;
  if (err) throw new Error(err.message);
  return {
    userId: owner,
    fetchedAt: Date.now(),
    rooms: rooms.data ?? [],
    tenants: tenants.data ?? [],
    tenancies: tenancies.data ?? [],
    bills: bills.data ?? [],
    payments: payments.data ?? [],
    documents: [],
    extras: extras.error ? [] : extras.data ?? [],
    settlements: settlements.error ? [] : settlements.data ?? [],
    photoUrls: {},
    docUrls: {},
  };
}

const rs = (paise: number) => fromPaise(paise);
const text = (value: unknown) => ({ content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 1) }] });
const problem = (message: string) => ({ content: [{ type: "text" as const, text: message }], isError: true });
const done = (r: ops.Result<{ id?: string }>, ok: string) => (r.ok ? text({ ok, id: r.id }) : problem(r.error));

/** Finds a tenant by id or by name (any part of it, any case). */
function findTenant(ds: Dataset, who: string, includeTrash = false) {
  const list = includeTrash ? ds.tenants : live(ds).tenants;
  const exact = list.find((t) => t.id === who);
  if (exact) return { tenant: exact };
  const q = who.trim().toLowerCase();
  const hits = list.filter((t) => t.name.toLowerCase() === q);
  const loose = hits.length ? hits : list.filter((t) => t.name.toLowerCase().includes(q));
  if (loose.length === 1) return { tenant: loose[0] };
  if (!loose.length) return { error: `No tenant called "${who}". Use list_tenants to see their names.` };
  return { error: `More than one tenant matches "${who}": ${loose.map((t) => `${t.name} (${t.id})`).join(", ")}. Use the id.` };
}

/** Finds a room or shop by id or name, such as "G1", "101" or "Shop 1". */
function findRoom(ds: Dataset, which: string) {
  const list = ds.rooms.filter((r) => !r.archived);
  const q = which.trim().toLowerCase();
  const hit = list.find((r) => r.id === which) ?? list.find((r) => r.name.toLowerCase() === q) ?? list.find((r) => r.name.toLowerCase() === `room ${q}`);
  return hit ? { room: hit } : { error: `No room called "${which}". Use list_rooms to see them.` };
}

const roomName = (r: Pick<Room, "name">) => r.name;

const tenantRef = z.string().min(1).describe("The tenant's name or id");
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("A date as YYYY-MM-DD");
const amount = z.number().positive().describe("Amount in rupees");
const READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;

export function registerTools(server: McpServer) {
  // ------------------------------------------------------------ reading

  server.registerTool(
    "get_overview",
    {
      title: "Overview",
      description: "Every room and shop with its tenant and dues, plus total dues and money collected this month.",
      inputSchema: z.object({}),
      annotations: READ,
    },
    async (_args, ctx) => {
      const ds = await dataset(ownerOf(ctx));
      const asOf = todayIST();
      const o = overview(ds, asOf);
      return text({
        as_of: asOf,
        total_dues: rs(o.totalDues),
        collected_this_month: rs(o.collectedThisMonth),
        occupied: `${o.occupied} of ${o.rooms.length}`,
        rooms: o.rooms.map((r) => ({
          room: r.name,
          tenant: r.tenant?.name ?? null,
          dues: r.tenant ? rs(r.tenant.summary.dues) : null,
        })),
      });
    },
  );

  server.registerTool(
    "list_tenants",
    {
      title: "List tenants",
      description: "All tenants with their rooms, rent, what they owe, credit and advance left. Includes people who moved out.",
      inputSchema: z.object({ include_moved_out: z.boolean().optional().describe("Default true") }),
      annotations: READ,
    },
    async ({ include_moved_out }, ctx) => {
      const ds = await dataset(ownerOf(ctx));
      const o = overview(ds, todayIST());
      return text(
        o.tenants
          .filter((t) => include_moved_out !== false || !t.move_out_date)
          .map((t) => ({
            id: t.id,
            name: t.name,
            phone: t.phone,
            rooms: t.rooms.map(roomName),
            monthly_rent: Number(t.monthly_rent),
            moved_in: t.move_in_date,
            moved_out: t.move_out_date,
            owes: rs(t.summary.dues),
            credit: rs(t.summary.credit),
            advance_left: rs(t.summary.advanceBalance),
          })),
      );
    },
  );

  server.registerTool(
    "list_rooms",
    {
      title: "List rooms",
      description: "Rooms and shops by floor, with who is in each.",
      inputSchema: z.object({}),
      annotations: READ,
    },
    async (_args, ctx) => {
      const ds = await dataset(ownerOf(ctx));
      const o = overview(ds, todayIST());
      return text(o.rooms.map((r) => ({ id: r.id, name: r.name, kind: r.kind, floor: r.floor, tenant: r.tenant?.name ?? null, tenant_id: r.tenant?.id ?? null })));
    },
  );

  server.registerTool(
    "get_tenant",
    {
      title: "Tenant account",
      description:
        "One tenant's account: rooms, rent, advance, what they owe, a month-by-month statement (carried in, charged, paid, carried forward), " +
        "unpaid charges oldest first, recent payments and bills, extra charges and any move-out settlement.",
      inputSchema: z.object({ tenant: tenantRef, months: z.number().int().min(1).max(60).optional().describe("How many recent months to show. Default 6") }),
      annotations: READ,
    },
    async ({ tenant, months }, ctx) => {
      const ds = await dataset(ownerOf(ctx));
      const f = findTenant(ds, tenant);
      if ("error" in f) return problem(f.error!);
      const asOf = todayIST();
      const d = tenantDetail(ds, f.tenant.id, asOf)!;
      const s = d.tenant.summary;
      return text({
        id: d.tenant.id,
        name: d.tenant.name,
        phone: d.tenant.phone,
        rooms: d.tenant.rooms.map(roomName),
        monthly_rent: Number(d.tenant.monthly_rent),
        moved_in: d.tenant.move_in_date,
        moved_out: d.tenant.move_out_date,
        rent_counted_from: d.tenant.ledger_start ?? d.tenant.move_in_date,
        as_of: asOf,
        owes: rs(s.dues),
        credit: rs(s.credit),
        advance: { paid: rs(s.advancePaid), used: rs(s.advanceUsed), refunded: rs(s.advanceRefunded), left: rs(s.advanceBalance) },
        unpaid: s.charges.filter((c) => c.status !== "paid").map((c) => ({ charge: c.label, due: c.date, amount: rs(c.amount), still_owed: rs(c.amount - c.paid) })),
        months: s.months.slice(-(months ?? 6)).map((m) => ({
          month: m.month.slice(0, 7),
          carried_in: rs(m.opening),
          charged: m.charges.map((c) => ({ charge: c.label, amount: rs(c.amount), status: c.status })),
          paid_this_month: rs(m.received),
          carried_forward: rs(m.closing),
        })),
        recent_payments: d.payments.slice(0, 10).map((p) => ({ id: p.id, amount: Number(p.amount), paid_on: p.paid_on, method: p.method, note: p.note })),
        recent_bills: d.bills.slice(0, 6).map((b) => ({
          id: b.id,
          month: b.bill_month.slice(0, 7),
          room: b.room_name ?? null,
          readings: `${Number(b.previous_reading)} to ${Number(b.current_reading)}`,
          units: Number(b.units),
          rate: Number(b.rate_per_unit),
          amount: Number(b.amount),
        })),
        last_meter_readings: d.tenant.hints.meters.map((m) => ({ room: m.roomName, room_id: m.roomId, last_reading: m.lastReading ?? null })),
        last_rate: d.tenant.hints.lastRate ?? null,
        extra_charges: d.extras.map((x) => ({ id: x.id, kind: x.kind, amount: Number(x.amount), date: x.charged_on, note: x.note })),
        settlement: d.settlement,
      });
    },
  );

  server.registerTool(
    "list_trash",
    {
      title: "Trash",
      description: "Things that were deleted and can be restored with restore_item.",
      inputSchema: z.object({}),
      annotations: READ,
    },
    async (_args, ctx) => text(trash(await dataset(ownerOf(ctx))).filter((i) => i.kind !== "document")),
  );

  // ------------------------------------------------------------ money

  server.registerTool(
    "record_payment",
    {
      title: "Record a payment",
      description:
        "Records money a tenant paid. It clears their oldest unpaid charge first, then the next; anything extra is kept as credit. " +
        'Use method "advance" only to pay from the advance they gave. Returns what the payment cleared.',
      inputSchema: z.object({
        tenant: tenantRef,
        amount,
        paid_on: dateStr.optional().describe("Default today"),
        method: z.enum(["cash", "upi", "bank", "advance", "other"]).optional().describe("Default cash"),
        note: z.string().max(300).optional(),
      }),
      annotations: WRITE,
    },
    async ({ tenant, amount, paid_on, method, note }, ctx) => {
      const c = opsCtx(ctx);
      const ds = await dataset(c.owner);
      const f = findTenant(ds, tenant);
      if ("error" in f) return problem(f.error!);
      const r = await ops.addPayment(c, { tenant_id: f.tenant.id, amount, paid_on, method, note });
      if (!r.ok) return problem(r.error);
      const after = tenantDetail(await dataset(c.owner), f.tenant.id, todayIST())!.tenant.summary;
      return text({ ok: `Recorded ₹${amount} from ${f.tenant.name}.`, payment_id: r.id, now_owes: rs(after.dues), credit: rs(after.credit) });
    },
  );

  server.registerTool(
    "add_electricity_bill",
    {
      title: "Add an electricity bill",
      description:
        "Adds a month's electricity bill from meter readings and the rate per unit. Leave previous_reading out to use the meter's last reading. " +
        "A tenant with two rooms has one reading per room.",
      inputSchema: z.object({
        tenant: tenantRef,
        month: z.string().regex(/^\d{4}-\d{2}$/).describe("The month the bill is for, as YYYY-MM"),
        rate_per_unit: z.number().min(0).describe("Rupees per unit"),
        readings: z
          .array(
            z.object({
              room: z.string().optional().describe("Room name or id; needed when the tenant has more than one room"),
              previous_reading: z.number().min(0).optional(),
              current_reading: z.number().min(0),
            }),
          )
          .min(1)
          .max(6),
        note: z.string().max(300).optional(),
      }),
      annotations: WRITE,
    },
    async ({ tenant, month, rate_per_unit, readings, note }, ctx) => {
      const c = opsCtx(ctx);
      const ds = await dataset(c.owner);
      const f = findTenant(ds, tenant);
      if ("error" in f) return problem(f.error!);
      const meters: ops.MeterInput[] = [];
      for (const r of readings) {
        let room_id: string | null = null;
        if (r.room) {
          const fr = findRoom(ds, r.room);
          if ("error" in fr) return problem(fr.error!);
          room_id = fr.room!.id;
        }
        meters.push({ room_id, previous_reading: r.previous_reading ?? null, current_reading: r.current_reading });
      }
      const res = await ops.addBill(c, { tenant_id: f.tenant.id, bill_month: month, rate_per_unit, meters, note });
      return done(res, `Added the ${month} electricity bill for ${f.tenant.name}.`);
    },
  );

  server.registerTool(
    "add_charge",
    {
      title: "Add a charge",
      description: "Adds a one-off charge to what a tenant owes, such as damage or cleaning.",
      inputSchema: z.object({
        tenant: tenantRef,
        kind: z.enum(["damage", "cleaning", "other"]),
        amount,
        date: dateStr.optional().describe("Default today"),
        note: z.string().max(300).optional().describe("What it's for"),
      }),
      annotations: WRITE,
    },
    async ({ tenant, kind, amount, date, note }, ctx) => {
      const c = opsCtx(ctx);
      const f = findTenant(await dataset(c.owner), tenant);
      if ("error" in f) return problem(f.error!);
      return done(await ops.addCharge(c, { tenant_id: f.tenant.id, kind, amount, charged_on: date, note }), `Added a ₹${amount} charge for ${f.tenant.name}.`);
    },
  );

  server.registerTool(
    "set_dues_from_before",
    {
      title: "Dues from before the app",
      description:
        "Sets what a tenant still owed from before the app was used. The app counts rent from rent_counted_from on; " +
        "the pending amount is one charge just before that date, cleared first by payments. Saving again replaces it.",
      inputSchema: z.object({
        tenant: tenantRef,
        rent_counted_from: dateStr,
        pending_amount: z.number().min(0).describe("Rupees still owed from before that date; 0 for nothing"),
        note: z.string().max(300).optional(),
      }),
      annotations: WRITE,
    },
    async ({ tenant, rent_counted_from, pending_amount, note }, ctx) => {
      const c = opsCtx(ctx);
      const f = findTenant(await dataset(c.owner), tenant);
      if ("error" in f) return problem(f.error!);
      return done(
        await ops.setOpeningBalance(c, { tenant_id: f.tenant.id, ledger_start: rent_counted_from, amount: pending_amount, note }),
        `Saved ${f.tenant.name}'s dues from before ${rent_counted_from}.`,
      );
    },
  );

  // ------------------------------------------------------------ tenants and rooms

  server.registerTool(
    "add_tenant",
    {
      title: "Add a tenant",
      description: "Adds a new tenant with their rent and advance, and optionally gives them rooms (several rooms share one combined rent).",
      inputSchema: z.object({
        name: z.string().min(1),
        phone: z.string().max(30).optional(),
        move_in_date: dateStr,
        monthly_rent: z.number().min(0).describe("Rupees a month, for all their rooms together"),
        advance_amount: z.number().min(0).optional(),
        rooms: z.array(z.string()).optional().describe("Room names or ids"),
        note: z.string().max(500).optional(),
      }),
      annotations: WRITE,
    },
    async ({ rooms, ...input }, ctx) => {
      const c = opsCtx(ctx);
      const ds = await dataset(c.owner);
      const room_ids: string[] = [];
      for (const r of rooms ?? []) {
        const fr = findRoom(ds, r);
        if ("error" in fr) return problem(fr.error!);
        room_ids.push(fr.room!.id);
      }
      return done(await ops.createTenant(c, { ...input, room_ids }), `Added ${input.name}.`);
    },
  );

  server.registerTool(
    "update_tenant",
    {
      title: "Edit a tenant",
      description: "Changes a tenant's name, phone, move-in date, rent, advance or note. Only the fields given change.",
      inputSchema: z.object({
        tenant: tenantRef,
        name: z.string().min(1).optional(),
        phone: z.string().max(30).nullable().optional(),
        move_in_date: dateStr.optional(),
        monthly_rent: z.number().min(0).optional(),
        advance_amount: z.number().min(0).optional(),
        note: z.string().max(500).nullable().optional(),
      }),
      annotations: WRITE,
    },
    async ({ tenant, ...patch }, ctx) => {
      const c = opsCtx(ctx);
      const f = findTenant(await dataset(c.owner), tenant);
      if ("error" in f) return problem(f.error!);
      return done(await ops.updateTenant(c, f.tenant.id, patch), `Updated ${f.tenant.name}.`);
    },
  );

  server.registerTool(
    "assign_room",
    {
      title: "Give a room",
      description: 'Gives a tenant a room. mode "add" keeps their other rooms; "shift" moves them out of from_room on the same date.',
      inputSchema: z.object({
        tenant: tenantRef,
        room: z.string().describe("Room name or id"),
        mode: z.enum(["add", "shift"]).optional(),
        from_room: z.string().optional(),
        date: dateStr.optional().describe("Default today"),
      }),
      annotations: WRITE,
    },
    async ({ tenant, room, mode, from_room, date }, ctx) => {
      const c = opsCtx(ctx);
      const ds = await dataset(c.owner);
      const f = findTenant(ds, tenant);
      if ("error" in f) return problem(f.error!);
      const r = findRoom(ds, room);
      if ("error" in r) return problem(r.error!);
      const from = from_room ? findRoom(ds, from_room) : null;
      if (from && "error" in from) return problem(from.error!);
      return done(
        await ops.assignRoom(c, { tenant_id: f.tenant.id, room_id: r.room!.id, mode, from_room_id: from?.room?.id ?? null, date }),
        `${f.tenant.name} now has ${r.room!.name}.`,
      );
    },
  );

  server.registerTool(
    "release_room",
    {
      title: "Free one room",
      description: "Ends one of a tenant's rooms when they keep others. For their last room, use move_out.",
      inputSchema: z.object({ tenant: tenantRef, room: z.string(), date: dateStr }),
      annotations: WRITE,
    },
    async ({ tenant, room, date }, ctx) => {
      const c = opsCtx(ctx);
      const ds = await dataset(c.owner);
      const f = findTenant(ds, tenant);
      if ("error" in f) return problem(f.error!);
      const r = findRoom(ds, room);
      if ("error" in r) return problem(r.error!);
      return done(await ops.releaseRoom(c, { tenant_id: f.tenant.id, room_id: r.room!.id, date }), `Freed ${r.room!.name}.`);
    },
  );

  const deduction = z.object({ kind: z.enum(["damage", "cleaning", "other"]), amount, note: z.string().max(300).optional() });

  server.registerTool(
    "preview_settlement",
    {
      title: "Preview a move-out settlement",
      description:
        "Works out, without saving, what a move-out settlement would be on a date: everything owed (with deductions), " +
        "the advance held, the part taken from the advance, and the refund owed or the balance still to collect.",
      inputSchema: z.object({ tenant: tenantRef, date: dateStr.optional(), deductions: z.array(deduction).max(10).optional() }),
      annotations: READ,
    },
    async ({ tenant, date, deductions }, ctx) => {
      const ds = await dataset(ownerOf(ctx));
      const f = findTenant(ds, tenant);
      if ("error" in f) return problem(f.error!);
      const day = date ?? todayIST();
      const fake = {
        ...ds,
        tenants: ds.tenants.map((t) => (t.id === f.tenant.id && !t.move_out_date ? { ...t, move_out_date: day } : t)),
        extras: [
          ...(ds.extras ?? []),
          ...(deductions ?? []).map((d, i) => ({
            id: `preview-${i}`, tenant_id: f.tenant.id, kind: d.kind, amount: d.amount, charged_on: day, note: d.note ?? null, created_at: "",
          })),
        ],
      };
      const s = tenantDetail(fake, f.tenant.id, day > todayIST() ? day : todayIST())!.tenant.summary;
      const out = settle(s);
      return text({
        date: day,
        owed_in_all: rs(out.dues),
        advance_held: rs(out.held),
        taken_from_advance: rs(out.used),
        refund_to_tenant: rs(out.refund),
        still_to_collect: rs(out.collect),
        paid_ahead_not_included: rs(out.creditBack),
      });
    },
  );

  server.registerTool(
    "move_out",
    {
      title: "Move a tenant out",
      description:
        "Ends all of a tenant's rooms on the date and, unless settle is false, settles their advance: deductions (damage, cleaning, other) " +
        "are added, the advance is set against everything owed, and the refund owed or balance to collect is recorded. " +
        "Use preview_settlement first and confirm the numbers with the landlord.",
      inputSchema: z.object({
        tenant: tenantRef,
        date: dateStr,
        deductions: z.array(deduction).max(10).optional(),
        settle: z.boolean().optional().describe("Default true"),
        refund_given: z.boolean().optional().describe("True if the refund was handed over on the date"),
        refund_method: z.enum(["cash", "upi", "bank", "other"]).optional(),
        note: z.string().max(300).optional(),
      }),
      annotations: { ...WRITE, destructiveHint: true },
    },
    async ({ tenant, ...input }, ctx) => {
      const c = opsCtx(ctx);
      const f = findTenant(await dataset(c.owner), tenant);
      if ("error" in f) return problem(f.error!);
      const r = await ops.moveOut(c, { tenant_id: f.tenant.id, ...input });
      if (!r.ok) return problem(r.error);
      const s = r.settlement;
      return text({
        ok: `${f.tenant.name} moved out on ${input.date}.`,
        settlement: s
          ? { owed_in_all: rs(s.dues), taken_from_advance: rs(s.used), refund_to_tenant: rs(s.refund), still_to_collect: rs(s.collect) }
          : "not settled",
      });
    },
  );

  server.registerTool(
    "settle_advance",
    {
      title: "Settle the advance",
      description: "Settles the advance of a tenant who already moved out, the same way move_out does.",
      inputSchema: z.object({
        tenant: tenantRef,
        date: dateStr.optional(),
        deductions: z.array(deduction).max(10).optional(),
        refund_given: z.boolean().optional(),
        refund_method: z.enum(["cash", "upi", "bank", "other"]).optional(),
        note: z.string().max(300).optional(),
      }),
      annotations: WRITE,
    },
    async ({ tenant, ...input }, ctx) => {
      const c = opsCtx(ctx);
      const f = findTenant(await dataset(c.owner), tenant);
      if ("error" in f) return problem(f.error!);
      const r = await ops.settleTenant(c, { tenant_id: f.tenant.id, ...input });
      if (!r.ok) return problem(r.error);
      const s = r.settlement!;
      return text({ ok: `Settled ${f.tenant.name}.`, refund_to_tenant: rs(s.refund), still_to_collect: rs(s.collect), settlement_id: r.id });
    },
  );

  server.registerTool(
    "mark_refund_given",
    {
      title: "Mark the refund given",
      description: "Records that the advance refund from a move-out settlement was handed over.",
      inputSchema: z.object({ tenant: tenantRef, date: dateStr.optional(), method: z.enum(["cash", "upi", "bank", "other"]).optional() }),
      annotations: WRITE,
    },
    async ({ tenant, date, method }, ctx) => {
      const c = opsCtx(ctx);
      const ds = await dataset(c.owner);
      const f = findTenant(ds, tenant);
      if ("error" in f) return problem(f.error!);
      const s = live(ds).settlements?.find((x) => x.tenant_id === f.tenant.id);
      if (!s) return problem(`${f.tenant.name} has no settlement yet.`);
      return done(await ops.markRefundGiven(c, { settlement_id: s.id, date, method }), `Marked ${f.tenant.name}'s refund as given.`);
    },
  );

  // ------------------------------------------------------------ trash

  const kinds = z.enum(["tenant", "payment", "bill", "charge", "settlement"]);

  server.registerTool(
    "delete_item",
    {
      title: "Move to Trash",
      description:
        "Moves a tenant, payment, bill, charge or settlement to Trash. Nothing is lost: restore_item brings it back. " +
        "A tenant's rooms become free. Get the id from get_tenant or list_tenants.",
      inputSchema: z.object({ kind: kinds, id: z.string().uuid() }),
      annotations: { ...WRITE, destructiveHint: true },
    },
    async ({ kind, id }, ctx) => done(await ops.softDelete(opsCtx(ctx), kind, id), `Moved the ${kind} to Trash. It can be restored.`),
  );

  server.registerTool(
    "restore_item",
    {
      title: "Restore from Trash",
      description: "Brings something back from Trash. Use list_trash to find it.",
      inputSchema: z.object({ kind: kinds, id: z.string().uuid() }),
      annotations: WRITE,
    },
    async ({ kind, id }, ctx) => done(await ops.restore(opsCtx(ctx), kind, id), `Restored the ${kind}.`),
  );
}
