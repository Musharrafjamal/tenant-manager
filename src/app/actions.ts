"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { DOCS_BUCKET, METER_BUCKET } from "@/lib/env";
import { todayIST } from "@/lib/money";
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
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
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

function tenantFields(fd: FormData) {
  const name = str(fd, "name");
  const move_in_date = str(fd, "move_in_date");
  const monthly_rent = num(fd, "monthly_rent");
  const advance_amount = str(fd, "advance_amount") === "" ? 0 : num(fd, "advance_amount");
  if (!name) return { error: "Enter the tenant's name." } as const;
  if (!isDate(move_in_date)) return { error: "Pick a move-in date." } as const;
  if (!Number.isFinite(monthly_rent) || monthly_rent < 0) return { error: "Enter the monthly rent." } as const;
  if (!Number.isFinite(advance_amount) || advance_amount < 0) return { error: "The advance should be a number." } as const;
  return {
    row: { name, phone: optional(fd, "phone"), move_in_date, monthly_rent, advance_amount, note: optional(fd, "note") },
  } as const;
}

export async function createTenant(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const parsed = tenantFields(fd);
  if ("error" in parsed) return fail(parsed.error ?? "Check the form.");
  const supabase = await db();
  const roomIds = [...new Set(fd.getAll("room_id").map(String).filter(Boolean))];
  if (roomIds.length) {
    const busy = await supabase.from("tenancies").select("id").in("room_id", roomIds).is("end_date", null);
    if (busy.data?.length) return fail("One of those rooms already has a tenant. Move them out first.");
  }
  const ins = await supabase.from("tenants").insert(parsed.row).select("id").single();
  if (ins.error) return fail(ins.error.message);
  if (roomIds.length) {
    const stay = await supabase
      .from("tenancies")
      .insert(roomIds.map((room_id) => ({ tenant_id: ins.data.id, room_id, start_date: parsed.row.move_in_date })));
    if (stay.error) return fail(stay.error.message);
  }
  return done(ins.data.id);
}

export async function updateTenant(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "id");
  const parsed = tenantFields(fd);
  if ("error" in parsed) return fail(parsed.error ?? "Check the form.");
  const supabase = await db();
  const res = await supabase.from("tenants").update(parsed.row).eq("id", id);
  if (res.error) return fail(res.error.message);
  return done(id);
}

export async function deleteTenant(id: string): Promise<ActionResult> {
  const supabase = await db();
  const photos = await supabase.from("electricity_bills").select("photo_path").eq("tenant_id", id);
  const paths = (photos.data ?? []).map((p) => p.photo_path).filter(Boolean) as string[];
  if (paths.length) await supabase.storage.from(METER_BUCKET).remove(paths);
  const docs = await supabase.from("tenant_documents").select("file_path").eq("tenant_id", id);
  const docPaths = (docs.data ?? []).map((d) => d.file_path).filter(Boolean) as string[];
  if (docPaths.length) await supabase.storage.from(DOCS_BUCKET).remove(docPaths);
  const res = await supabase.from("tenants").delete().eq("id", id);
  if (res.error) return fail(res.error.message);
  return done();
}

/**
 * Gives a tenant a room. mode "add" keeps their other rooms (one combined rent);
 * mode "shift" moves them out of from_room_id on the same date.
 */
export async function assignRoom(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const tenantId = str(fd, "tenant_id");
  const roomId = str(fd, "room_id");
  const mode = str(fd, "mode") === "shift" ? "shift" : "add";
  const fromRoomId = str(fd, "from_room_id");
  const date = str(fd, "date") || todayIST();
  if (!tenantId || !roomId) return fail("Pick a room.");
  if (!isDate(date)) return fail("Pick a date.");
  const supabase = await db();
  const busy = await supabase.from("tenancies").select("id, tenant_id").eq("room_id", roomId).is("end_date", null);
  if (busy.data?.some((b) => b.tenant_id !== tenantId)) return fail("That room already has a tenant.");
  if (busy.data?.length) return done(); // already theirs
  const tenant = await supabase.from("tenants").select("move_in_date, move_out_date").eq("id", tenantId).single();
  if (tenant.error) return fail(tenant.error.message);
  if (tenant.data.move_out_date) return fail("This tenant has moved out. Add them again as a new tenant.");
  if (date < tenant.data.move_in_date) return fail("The date can't be before they moved in.");
  if (mode === "shift") {
    const current = await supabase.from("tenancies").select("id, room_id, start_date").eq("tenant_id", tenantId).is("end_date", null);
    const from = (current.data ?? []).find((x) => x.room_id === fromRoomId) ?? (current.data?.length === 1 ? current.data[0] : null);
    if (!from) return fail("Pick the room they're leaving.");
    if (date < from.start_date) return fail("The date can't be before they moved into that room.");
    const end = await supabase.from("tenancies").update({ end_date: date }).eq("id", from.id);
    if (end.error) return fail(end.error.message);
  }
  const res = await supabase.from("tenancies").insert({ tenant_id: tenantId, room_id: roomId, start_date: date });
  if (res.error) return fail(res.error.message);
  return done();
}

/** Ends one of a tenant's rooms; they keep the others and their combined rent. */
export async function releaseRoom(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const tenantId = str(fd, "tenant_id");
  const roomId = str(fd, "room_id");
  const date = str(fd, "date");
  if (!isDate(date)) return fail("Pick the date.");
  const supabase = await db();
  const current = await supabase.from("tenancies").select("id, room_id, start_date").eq("tenant_id", tenantId).is("end_date", null);
  const stay = (current.data ?? []).find((x) => x.room_id === roomId);
  if (!stay) return fail("They don't have that room now.");
  if ((current.data ?? []).length === 1) return fail("This is their only room. Use Move out instead.");
  if (date < stay.start_date) return fail("The date can't be before they took that room.");
  const res = await supabase.from("tenancies").update({ end_date: date }).eq("id", stay.id);
  if (res.error) return fail(res.error.message);
  return done();
}

export async function moveOut(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const tenantId = str(fd, "tenant_id");
  const date = str(fd, "date");
  if (!isDate(date)) return fail("Pick the move-out date.");
  const supabase = await db();
  const tenant = await supabase.from("tenants").select("move_in_date").eq("id", tenantId).single();
  if (tenant.error) return fail(tenant.error.message);
  if (date < tenant.data.move_in_date) return fail("Move-out can't be before move-in.");
  const current = await supabase.from("tenancies").select("id, start_date").eq("tenant_id", tenantId).is("end_date", null);
  for (const stay of current.data ?? []) {
    const end = await supabase
      .from("tenancies")
      .update({ end_date: date < stay.start_date ? stay.start_date : date })
      .eq("id", stay.id);
    if (end.error) return fail(end.error.message);
  }
  const res = await supabase.from("tenants").update({ move_out_date: date }).eq("id", tenantId);
  if (res.error) return fail(res.error.message);
  return done();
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
  const tenantId = str(fd, "tenant_id");
  const month = str(fd, "bill_month"); // YYYY-MM
  const rate = num(fd, "rate_per_unit");
  if (!/^\d{4}-\d{2}$/.test(month)) return fail("Pick the month this bill is for.");
  if (!Number.isFinite(rate) || rate < 0) return fail("Enter the rate per unit.");
  const all = (k: string) => fd.getAll(k).map((v) => (typeof v === "string" ? v.trim() : ""));
  const roomIds = all("room_id");
  const prevs = all("previous_reading");
  const currs = all("current_reading");
  const photos = all("photo_path");
  if (!currs.length) return fail("Enter the current meter reading.");

  const supabase = await db();
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  const open = await supabase.from("tenancies").select("room_id").eq("tenant_id", tenantId).is("end_date", null);
  const openRooms = new Set((open.data ?? []).map((x) => x.room_id));

  const rows = [];
  for (let i = 0; i < currs.length; i++) {
    const previous = Number((prevs[i] ?? "").replace(/,/g, ""));
    const current = Number((currs[i] ?? "").replace(/,/g, ""));
    const roomId = roomIds[i] || null;
    const label = currs.length > 1 ? ` for meter ${i + 1}` : "";
    if (prevs[i] === "" || !Number.isFinite(previous) || previous < 0) return fail(`Enter the previous reading${label}.`);
    if (currs[i] === "" || !Number.isFinite(current)) return fail(`Enter the current reading${label}.`);
    if (current < previous) return fail(`The current reading${label} should be at least the previous one.`);
    if (roomId && !openRooms.has(roomId)) return fail("That room isn't theirs now.");
    const photo = photos[i] || null;
    if (photo && !photo.startsWith(`${uid}/`)) return fail("That photo upload didn't look right. Try again.");
    rows.push({
      tenant_id: tenantId,
      room_id: roomId ?? (openRooms.size === 1 ? [...openRooms][0] : null),
      bill_month: `${month}-01`,
      previous_reading: previous,
      current_reading: current,
      rate_per_unit: rate,
      photo_path: photo,
      note: optional(fd, "note"),
    });
  }
  const res = await supabase.from("electricity_bills").insert(rows).select("id");
  if (res.error) return fail(res.error.message);
  return done(res.data?.[0]?.id);
}

export async function deleteBill(id: string): Promise<ActionResult> {
  const supabase = await db();
  const bill = await supabase.from("electricity_bills").select("photo_path").eq("id", id).single();
  if (bill.data?.photo_path) await supabase.storage.from(METER_BUCKET).remove([bill.data.photo_path]);
  const res = await supabase.from("electricity_bills").delete().eq("id", id);
  if (res.error) return fail(res.error.message);
  return done();
}

// ---------------------------------------------------------------- payments

const METHODS = ["cash", "upi", "bank", "advance", "other"];

export async function addPayment(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const tenantId = str(fd, "tenant_id");
  const amount = num(fd, "amount");
  const paidOn = str(fd, "paid_on");
  const method = str(fd, "method") || "cash";
  if (!Number.isFinite(amount) || amount <= 0) return fail("Enter the amount paid.");
  if (!isDate(paidOn)) return fail("Pick the date it was paid.");
  if (!METHODS.includes(method)) return fail("Pick how it was paid.");
  const supabase = await db();
  if (method === "advance") {
    const t = await supabase.from("tenants").select("advance_amount").eq("id", tenantId).single();
    const used = await supabase.from("payments").select("amount").eq("tenant_id", tenantId).eq("method", "advance");
    const left = Number(t.data?.advance_amount ?? 0) - (used.data ?? []).reduce((s, p) => s + Number(p.amount), 0);
    if (amount > left + 0.001) return fail(`Only ₹${left.toLocaleString("en-IN")} of the advance is left.`);
  }
  const res = await supabase
    .from("payments")
    .insert({ tenant_id: tenantId, amount, paid_on: paidOn, method, note: optional(fd, "note") })
    .select("id")
    .single();
  if (res.error) return fail(res.error.message);
  return done(res.data.id);
}

export async function deletePayment(id: string): Promise<ActionResult> {
  const supabase = await db();
  const res = await supabase.from("payments").delete().eq("id", id);
  if (res.error) return fail(res.error.message);
  return done();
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
  const supabase = await db();
  const doc = await supabase.from("tenant_documents").select("file_path").eq("id", id).single();
  if (doc.error) return fail(doc.error.message);
  await supabase.storage.from(DOCS_BUCKET).remove([doc.data.file_path]);
  const res = await supabase.from("tenant_documents").delete().eq("id", id);
  if (res.error) return fail(res.error.message);
  return done();
}
