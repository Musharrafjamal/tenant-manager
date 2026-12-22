"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { DOCS_BUCKET } from "@/lib/env";
import { todayIST, type ExtraKind } from "@/lib/money";
import * as ops from "@/lib/ops";
import { isValidSlot, unitName, type Slot } from "@/lib/units";

export type ActionResult = { ok: true; id?: string } | { ok: false; error: string };

const str = (fd: FormData, key: string) => {
  const v = fd.get(key);
  return typeof v === "string" ? v.trim() : "";
};
const optional = (fd: FormData, key: string) => str(fd, key) || null;
const num = (fd: FormData, key: string) => {
  const raw = str(fd, key).replace(/,/g, "");
  if (raw === "") return NaN;
  return Number(raw);
};
const fail = (error: string): ActionResult => ({ ok: false, error });
// Screens read from the copy kept on the phone, which refreshes itself after every save,
// so there is no server page cache to clear here.
const done = (id?: string): ActionResult => ({ ok: true, id });

async function db() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) throw new Error("Please sign in again.");
  return supabase;
}

// ---------------------------------------------------------------- auth

export async function signIn(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const email = str(fd, "email");
  const password = str(fd, "password");
  if (!email || !password) return fail("Enter your email and password.");
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return fail("That email and password didn't match.");
  const next = str(fd, "next");
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

// ---------------------------------------------------------------- rooms

function slotFrom(fd: FormData): Slot | null {
  const floor = str(fd, "floor");
  const kind = str(fd, "kind") || "room";
  const position = str(fd, "position");
  if (floor === "" || position === "") return null;
  return { floor: Number(floor), kind: kind === "shop" ? "shop" : "room", position: Number(position) };
}

const slotTaken = (msg: string) =>
  /rooms_slot_unique|duplicate key/.test(msg) ? "That spot already has a room. Pick another one." : msg;

/** Adds or edits a room or shop. With a floor and position, the name is filled in for you. */
export async function saveRoom(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "id");
  const slot = slotFrom(fd);
  if (slot && !isValidSlot(slot)) return fail("That spot doesn't exist on this floor.");
  const name = str(fd, "name") || (slot ? unitName(slot) : "");
  if (!name) return fail("Pick a floor and a room.");
  const supabase = await db();
  const row = {
    name,
    note: optional(fd, "note"),
    floor: slot?.floor ?? null,
    kind: slot?.kind ?? (str(fd, "kind") === "shop" ? "shop" : "room"),
    position: slot?.position ?? null,
  };
  const res = id
    ? await supabase.from("rooms").update(row).eq("id", id).select("id").single()
    : await supabase.from("rooms").insert(row).select("id").single();
  if (res.error) return fail(slotTaken(res.error.message));
  return done(res.data.id);
}

/** One tap on an empty spot on the home screen adds that room or shop (or several at once). */
export async function addUnits(slots: Slot[]): Promise<ActionResult> {
  if (!slots.length) return fail("Nothing to add.");
  if (slots.some((s) => !isValidSlot(s))) return fail("That spot doesn't exist on this floor.");
  const supabase = await db();
  const res = await supabase
    .from("rooms")
    .insert(slots.map((s) => ({ name: unitName(s), floor: s.floor, kind: s.kind, position: s.position })))
    .select("id");
  if (res.error) return fail(slotTaken(res.error.message));
  return done(res.data?.[0]?.id);
}

/** Deletes a room that never had a tenant; a room with history is archived instead. */
export async function removeRoom(id: string): Promise<ActionResult> {
  const supabase = await db();
  const { count } = await supabase.from("tenancies").select("id", { count: "exact", head: true }).eq("room_id", id);
  const open = await supabase.from("tenancies").select("id").eq("room_id", id).is("end_date", null);
  if (open.data?.length) return fail("Move the tenant out before removing this room.");
  const res = count
    ? await supabase.from("rooms").update({ archived: true }).eq("id", id)
    : await supabase.from("rooms").delete().eq("id", id);
  if (res.error) return fail(res.error.message);
  return done();
}

// ---------------------------------------------------------------- tenants

async function ctx(): Promise<ops.Ctx> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const owner = data?.claims?.sub;
  if (!owner) throw new Error("Please sign in again.");
  return { sb: supabase, owner };
}

const result = (r: ops.Result<{ id?: string }>): ActionResult => (r.ok ? done(r.id) : fail(r.error));

const tenantInput = (fd: FormData) => ({
  name: str(fd, "name"),
  phone: optional(fd, "phone"),
  move_in_date: str(fd, "move_in_date"),
  monthly_rent: num(fd, "monthly_rent"),
  advance_amount: str(fd, "advance_amount") === "" ? 0 : num(fd, "advance_amount"),
  note: optional(fd, "note"),
});

export async function createTenant(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const room_ids = [...new Set(fd.getAll("room_id").map(String).filter(Boolean))];
  return result(await ops.createTenant(await ctx(), { ...tenantInput(fd), room_ids }));
}

export async function updateTenant(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return result(await ops.updateTenant(await ctx(), str(fd, "id"), tenantInput(fd)));
}

/** Moves the tenant to Trash, with their bills, payments and documents. */
export async function deleteTenant(id: string): Promise<ActionResult> {
  return result(await ops.softDelete(await ctx(), "tenant", id));
}

/**
 * Gives a tenant a room. mode "add" keeps their other rooms (one combined rent);
 * mode "shift" moves them out of from_room_id on the same date.
 */
export async function assignRoom(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return result(
    await ops.assignRoom(await ctx(), {
      tenant_id: str(fd, "tenant_id"),
      room_id: str(fd, "room_id"),
      mode: str(fd, "mode") === "shift" ? "shift" : "add",
      from_room_id: str(fd, "from_room_id") || null,
      date: str(fd, "date") || todayIST(),
    }),
  );
}

/** Ends one of a tenant's rooms; they keep the others and their combined rent. */
export async function releaseRoom(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return result(await ops.releaseRoom(await ctx(), { tenant_id: str(fd, "tenant_id"), room_id: str(fd, "room_id"), date: str(fd, "date") }));
}

/** Deduction rows from the move-out form; rows left empty are skipped. */
const deductionsFrom = (fd: FormData): ops.Deduction[] => {
  const kinds = fd.getAll("deduction_kind").map(String);
  const amounts = fd.getAll("deduction_amount").map((v) => String(v).replace(/,/g, "").trim());
  const notes = fd.getAll("deduction_note").map((v) => String(v).trim());
  return kinds
    .map((kind, i) => ({ kind: kind as ops.Deduction["kind"], amount: amounts[i] === "" ? NaN : Number(amounts[i]), note: notes[i] || null, blank: amounts[i] === "" && !notes[i] }))
    .filter((d) => !d.blank)
    .map(({ kind, amount, note }) => ({ kind, amount, note }));
};

const settleInput = (fd: FormData): ops.SettleInput => ({
  tenant_id: str(fd, "tenant_id"),
  date: str(fd, "date"),
  deductions: deductionsFrom(fd),
  settle: str(fd, "settle") !== "no",
  refund_given: str(fd, "refund_given") === "yes",
  refund_method: (optional(fd, "refund_method") as ops.SettleInput["refund_method"]) ?? undefined,
  note: optional(fd, "settle_note"),
});

export async function moveOut(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return result(await ops.moveOut(await ctx(), settleInput(fd)));
}

/** Settles a tenant who has already moved out. */
export async function settleTenant(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return result(await ops.settleTenant(await ctx(), settleInput(fd)));
}

export async function markRefundGiven(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return result(
    await ops.markRefundGiven(await ctx(), {
      settlement_id: str(fd, "settlement_id"),
      date: str(fd, "date") || todayIST(),
      method: (optional(fd, "method") as "cash" | "upi" | "bank" | "other" | null) ?? "cash",
    }),
  );
}

/** Makes a new private link; the old one stops working straight away. */
export async function regenerateLink(tenantId: string): Promise<ActionResult> {
  const supabase = await db();
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const token = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const res = await supabase.from("tenants").update({ share_token: token }).eq("id", tenantId);
  if (res.error) return fail(res.error.message);
  return done();
}

// ---------------------------------------------------------------- electricity

/**
 * Saves one bill per meter for a month. A tenant with two rooms reads two meters;
 * the rows share the month and rate and show together as one bill.
 */
export async function addBill(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const all = (k: string) => fd.getAll(k).map((v) => (typeof v === "string" ? v.trim() : ""));
  const roomIds = all("room_id");
  const prevs = all("previous_reading");
  const currs = all("current_reading");
  const photos = all("photo_path");
  const label = (i: number) => (currs.length > 1 ? ` for meter ${i + 1}` : "");
  for (let i = 0; i < currs.length; i++) {
    if (prevs[i] === "") return fail(`Enter the previous reading${label(i)}.`);
    if (currs[i] === "") return fail(`Enter the current reading${label(i)}.`);
  }
  const n = (v: string) => Number(v.replace(/,/g, ""));
  return result(
    await ops.addBill(await ctx(), {
      tenant_id: str(fd, "tenant_id"),
      bill_month: str(fd, "bill_month"),
      rate_per_unit: num(fd, "rate_per_unit"),
      note: optional(fd, "note"),
      meters: currs.map((c, i) => ({
        room_id: roomIds[i] || null,
        previous_reading: n(prevs[i] ?? ""),
        current_reading: n(c),
        photo_path: photos[i] || null,
      })),
    }),
  );
}

export async function deleteBill(id: string): Promise<ActionResult> {
  return result(await ops.softDelete(await ctx(), "bill", id));
}

// ---------------------------------------------------------------- payments and charges

export async function addPayment(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return result(
    await ops.addPayment(await ctx(), {
      tenant_id: str(fd, "tenant_id"),
      amount: num(fd, "amount"),
      paid_on: str(fd, "paid_on"),
      method: str(fd, "method") || "cash",
      note: optional(fd, "note"),
    }),
  );
}

export async function deletePayment(id: string): Promise<ActionResult> {
  return result(await ops.softDelete(await ctx(), "payment", id));
}

export async function addCharge(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return result(
    await ops.addCharge(await ctx(), {
      tenant_id: str(fd, "tenant_id"),
      kind: (str(fd, "kind") || "other") as ExtraKind,
      amount: num(fd, "amount"),
      charged_on: str(fd, "charged_on"),
      note: optional(fd, "note"),
    }),
  );
}

export async function deleteCharge(id: string): Promise<ActionResult> {
  return result(await ops.softDelete(await ctx(), "charge", id));
}

export async function deleteSettlement(id: string): Promise<ActionResult> {
  return result(await ops.softDelete(await ctx(), "settlement", id));
}

/** Dues from before the app: rent counts from ledger_start, older dues go in as one charge. */
export async function setOpeningBalance(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return result(
    await ops.setOpeningBalance(await ctx(), {
      tenant_id: str(fd, "tenant_id"),
      ledger_start: str(fd, "ledger_start") || null,
      amount: str(fd, "amount") === "" ? 0 : num(fd, "amount"),
      note: optional(fd, "note"),
    }),
  );
}

// ---------------------------------------------------------------- trash

export async function restoreItem(kind: ops.TrashKind, id: string): Promise<ActionResult> {
  return result(await ops.restore(await ctx(), kind, id));
}

export async function purgeItem(kind: ops.TrashKind, id: string): Promise<ActionResult> {
  return result(await ops.purge(await ctx(), kind, id));
}

// ---------------------------------------------------------------- documents

const DOC_KINDS = ["id_proof", "agreement", "other"];

/**
 * Records documents the browser has already uploaded to the private bucket.
 * Each path must sit in this landlord's folder for this tenant.
 */
export async function addDocuments(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const tenantId = str(fd, "tenant_id");
  const kind = str(fd, "kind") || "other";
  if (!DOC_KINDS.includes(kind)) return fail("Pick what kind of document it is.");
  const paths = fd.getAll("file_path").map(String).filter(Boolean);
  const types = fd.getAll("mime_type").map(String);
  const sizes = fd.getAll("size_bytes").map((v) => Number(v));
  if (!paths.length) return fail("Pick a photo or PDF.");
  const supabase = await db();
  const { data: claims } = await supabase.auth.getClaims();
  const prefix = `${claims?.claims?.sub}/${tenantId}/`;
  if (paths.some((p) => !p.startsWith(prefix) || p.includes(".."))) return fail("That upload didn't look right. Try again.");
  const note = optional(fd, "note");
  const res = await supabase.from("tenant_documents").insert(
    paths.map((file_path, i) => ({
      tenant_id: tenantId,
      kind,
      note,
      file_path,
      mime_type: types[i] || null,
      size_bytes: Number.isFinite(sizes[i]) ? sizes[i] : null,
    })),
  );
  if (res.error) {
    await supabase.storage.from(DOCS_BUCKET).remove(paths);
    return fail(res.error.message);
  }
  return done();
}

export async function deleteDocument(id: string): Promise<ActionResult> {
  return result(await ops.softDelete(await ctx(), "document", id));
}

// ---------------------------------------------------------------- AI apps

export type AiApp = { client_id: string; name: string; connected: string; last_used: string | null };

/** AI apps signed in to this account, newest first. */
export async function listAiApps(): Promise<AiApp[]> {
  const supabase = await db();
  const now = new Date().toISOString();
  const tokens = await supabase
    .from("oauth_tokens")
    .select("client_id, created_at, last_used_at, expires_at, revoked_at, kind")
    .is("revoked_at", null)
    .gt("expires_at", now);
  if (tokens.error || !tokens.data?.length) return [];
  const ids = [...new Set(tokens.data.map((t) => t.client_id))];
  const clients = await supabase.from("oauth_clients").select("client_id, client_name").in("client_id", ids);
  return ids
    .map((id) => {
      const mine = tokens.data.filter((t) => t.client_id === id);
      const used = mine.map((t) => t.last_used_at).filter(Boolean).sort().at(-1) ?? null;
      return {
        client_id: id,
        name: clients.data?.find((c) => c.client_id === id)?.client_name || "AI app",
        connected: mine.map((t) => t.created_at).sort()[0],
        last_used: used,
      };
    })
    .sort((a, b) => (a.connected < b.connected ? 1 : -1));
}

/** Signs an AI app out: its tokens stop working straight away. */
export async function disconnectAiApp(clientId: string): Promise<ActionResult> {
  const supabase = await db();
  const res = await supabase
    .from("oauth_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .eq("client_id", clientId)
    .is("revoked_at", null);
  if (res.error) return fail(res.error.message);
  return done();
}
