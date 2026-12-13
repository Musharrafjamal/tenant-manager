"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { METER_BUCKET } from "@/lib/env";
import { todayIST } from "@/lib/money";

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
const done = (id?: string): ActionResult => {
  revalidatePath("/", "layout");
  return { ok: true, id };
};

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

export async function saveRoom(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "id");
  const name = str(fd, "name");
  if (!name) return fail("Give the room a name, like Room 101.");
  const supabase = await db();
  const row = { name, note: optional(fd, "note") };
  const res = id
    ? await supabase.from("rooms").update(row).eq("id", id).select("id").single()
    : await supabase.from("rooms").insert(row).select("id").single();
  if (res.error) return fail(res.error.message);
  return done(res.data.id);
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
  const roomId = str(fd, "room_id");
  if (roomId) {
    const busy = await supabase.from("tenancies").select("id").eq("room_id", roomId).is("end_date", null);
    if (busy.data?.length) return fail("That room already has a tenant. Move them out first.");
  }
  const ins = await supabase.from("tenants").insert(parsed.row).select("id").single();
  if (ins.error) return fail(ins.error.message);
  if (roomId) {
    const stay = await supabase
      .from("tenancies")
      .insert({ tenant_id: ins.data.id, room_id: roomId, start_date: parsed.row.move_in_date });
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
  const res = await supabase.from("tenants").delete().eq("id", id);
  if (res.error) return fail(res.error.message);
  revalidatePath("/", "layout");
  redirect("/tenants");
}

/** Puts a tenant in a room. If they are in another room, that stay ends on the same date. */
export async function assignRoom(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const tenantId = str(fd, "tenant_id");
  const roomId = str(fd, "room_id");
  const date = str(fd, "date") || todayIST();
  if (!tenantId || !roomId) return fail("Pick a room.");
  if (!isDate(date)) return fail("Pick a date.");
  const supabase = await db();
  const busy = await supabase.from("tenancies").select("id, tenant_id").eq("room_id", roomId).is("end_date", null);
  if (busy.data?.some((b) => b.tenant_id !== tenantId)) return fail("That room already has a tenant.");
  if (busy.data?.length) return done(); // already there
  const tenant = await supabase.from("tenants").select("move_in_date, move_out_date").eq("id", tenantId).single();
  if (tenant.error) return fail(tenant.error.message);
  if (tenant.data.move_out_date) return fail("This tenant has moved out. Add them again as a new tenant.");
  if (date < tenant.data.move_in_date) return fail("The date can't be before they moved in.");
  const current = await supabase.from("tenancies").select("id, start_date").eq("tenant_id", tenantId).is("end_date", null);
  for (const stay of current.data ?? []) {
    if (date < stay.start_date) return fail("The date can't be before they moved into their current room.");
    const end = await supabase.from("tenancies").update({ end_date: date }).eq("id", stay.id);
    if (end.error) return fail(end.error.message);
  }
  const res = await supabase.from("tenancies").insert({ tenant_id: tenantId, room_id: roomId, start_date: date });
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

export async function addBill(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const tenantId = str(fd, "tenant_id");
  const month = str(fd, "bill_month"); // YYYY-MM
  const previous = num(fd, "previous_reading");
  const current = num(fd, "current_reading");
  const rate = num(fd, "rate_per_unit");
  if (!/^\d{4}-\d{2}$/.test(month)) return fail("Pick the month this bill is for.");
  if (!Number.isFinite(previous) || previous < 0) return fail("Enter the previous meter reading.");
  if (!Number.isFinite(current)) return fail("Enter the current meter reading.");
  if (current < previous) return fail("The current reading should be at least the previous one.");
  if (!Number.isFinite(rate) || rate < 0) return fail("Enter the rate per unit.");
  const photo = str(fd, "photo_path");
  const supabase = await db();
  const { data: claims } = await supabase.auth.getClaims();
  if (photo && !photo.startsWith(`${claims?.claims?.sub}/`)) return fail("That photo upload didn't look right. Try again.");
  const stay = await supabase.from("tenancies").select("room_id").eq("tenant_id", tenantId).is("end_date", null).maybeSingle();
  const res = await supabase
    .from("electricity_bills")
    .insert({
      tenant_id: tenantId,
      room_id: stay.data?.room_id ?? null,
      bill_month: `${month}-01`,
      previous_reading: previous,
      current_reading: current,
      rate_per_unit: rate,
      photo_path: photo || null,
      note: optional(fd, "note"),
    })
    .select("id")
    .single();
  if (res.error) return fail(res.error.message);
  return done(res.data.id);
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
