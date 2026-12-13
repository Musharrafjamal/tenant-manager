"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  addBill,
  addPayment,
  assignRoom,
  createTenant,
  moveOut,
  saveRoom,
  updateTenant,
} from "@/app/actions";
import { billAmount, billUnits, formatINR, todayIST } from "@/lib/money";
import { createClient } from "@/lib/supabase/client";
import { METER_BUCKET } from "@/lib/env";
import type { Room, Tenant } from "@/lib/types";
import { Sheet, SheetForm } from "./sheet";
import { Field, Input, Select, TextArea, cx } from "./ui";

type SheetProps = { open: boolean; onClose: () => void };

// ---------------------------------------------------------------- rooms

export function RoomSheet({ open, onClose, room }: SheetProps & { room?: Room }) {
  return (
    <Sheet open={open} onClose={onClose} title={room ? "Edit room" : "Add a room"}>
      <SheetForm action={saveRoom} onDone={onClose} submitLabel={room ? "Save room" : "Add room"} savedMessage={room ? "Room saved" : "Room added"}>
        {room ? <input type="hidden" name="id" value={room.id} /> : null}
        <Field label="Room name">
          <Input name="name" defaultValue={room?.name} placeholder="Room 101" required autoFocus={!room} />
        </Field>
        <Field label="Note (optional)">
          <TextArea name="note" defaultValue={room?.note ?? ""} placeholder="First floor, attached bathroom" />
        </Field>
      </SheetForm>
    </Sheet>
  );
}

// ---------------------------------------------------------------- tenants

export function TenantSheet({
  open,
  onClose,
  tenant,
  freeRooms = [],
  presetRoomId,
  suggestedRent,
}: SheetProps & { tenant?: Tenant; freeRooms?: Room[]; presetRoomId?: string; suggestedRent?: number }) {
  const router = useRouter();
  const done = useCallback(
    (r: { ok: true; id?: string } | { ok: false }) => {
      onClose();
      if (!tenant && r.ok && r.id) router.push(`/tenants/${r.id}`);
    },
    [onClose, router, tenant],
  );
  return (
    <Sheet open={open} onClose={onClose} title={tenant ? "Edit tenant" : "Add a tenant"}>
      <SheetForm action={tenant ? updateTenant : createTenant} onDone={done} submitLabel={tenant ? "Save tenant" : "Add tenant"} savedMessage={tenant ? "Tenant saved" : "Tenant added"}>
        {tenant ? <input type="hidden" name="id" value={tenant.id} /> : null}
        <Field label="Full name">
          <Input name="name" defaultValue={tenant?.name} placeholder="Ravi Kumar" required autoComplete="off" autoCapitalize="words" enterKeyHint="next" autoFocus={!tenant} />
        </Field>
        <Field label="Phone">
          <Input name="phone" type="tel" inputMode="tel" autoComplete="off" enterKeyHint="next" defaultValue={tenant?.phone ?? ""} placeholder="98765 43210" />
        </Field>
        {!tenant ? (
          <Field label="Room">
            <Select name="room_id" defaultValue={presetRoomId ?? ""}>
              <option value="">No room yet</option>
              {freeRooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Monthly rent (₹)">
            <Input name="monthly_rent" inputMode="decimal" enterKeyHint="next" defaultValue={tenant?.monthly_rent ?? (suggestedRent ? String(suggestedRent) : "")} placeholder="5000" required />
          </Field>
          <Field label="Advance paid (₹)">
            <Input name="advance_amount" inputMode="decimal" enterKeyHint="done" defaultValue={tenant?.advance_amount ?? ""} placeholder="10000" />
          </Field>
        </div>
        <Field label="Move-in date" hint="Rent is due on this day every month.">
          <Input name="move_in_date" type="date" defaultValue={tenant?.move_in_date ?? todayIST()} required />
        </Field>
        <Field label="Note (optional)">
          <TextArea name="note" defaultValue={tenant?.note ?? ""} placeholder="ID checked, works nearby" />
        </Field>
      </SheetForm>
    </Sheet>
  );
}

export function AssignRoomSheet({
  open,
  onClose,
  tenantId,
  rooms,
  moving,
}: SheetProps & { tenantId: string; rooms: Room[]; moving: boolean }) {
  return (
    <Sheet open={open} onClose={onClose} title={moving ? "Shift to another room" : "Give a room"}>
      {rooms.length === 0 ? (
        <p className="pb-8 text-[15px] text-ink-soft">Every room has a tenant right now. Add a room first, or move someone out.</p>
      ) : (
        <SheetForm action={assignRoom} onDone={onClose} submitLabel={moving ? "Shift room" : "Give room"}>
          <input type="hidden" name="tenant_id" value={tenantId} />
          <Field label="Room">
            <Select name="room_id" required defaultValue={rooms[0]?.id}>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={moving ? "Date of shifting" : "From"} hint={moving ? "Their old room becomes free on this date." : undefined}>
            <Input name="date" type="date" defaultValue={todayIST()} required />
          </Field>
        </SheetForm>
      )}
    </Sheet>
  );
}

/** Picks a tenant without a room, for an empty room. */
export function PickTenantSheet({
  open,
  onClose,
  roomId,
  tenants,
  onAddNew,
}: SheetProps & { roomId: string; tenants: Tenant[]; onAddNew: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Who's moving in?">
      <SheetForm action={assignRoom} onDone={onClose} submitLabel="Move in">
        <input type="hidden" name="room_id" value={roomId} />
        <Field label="Tenant">
          <Select name="tenant_id" required defaultValue={tenants[0]?.id}>
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="From">
          <Input name="date" type="date" defaultValue={todayIST()} required />
        </Field>
        <button type="button" onClick={onAddNew} className="text-[15px] font-medium text-neel">
          Add a new tenant instead
        </button>
      </SheetForm>
    </Sheet>
  );
}

export function MoveOutSheet({ open, onClose, tenant }: SheetProps & { tenant: Tenant }) {
  return (
    <Sheet open={open} onClose={onClose} title={`Move ${tenant.name.split(" ")[0]} out`}>
      <SheetForm action={moveOut} onDone={onClose} submitLabel="Move out" savedMessage="Moved out">
        <input type="hidden" name="tenant_id" value={tenant.id} />
        <p className="text-[15px] leading-relaxed text-ink-soft">
          The room becomes free and rent stops after this date. Their bills, payments and link stay, so you can still settle dues.
        </p>
        <Field label="Move-out date">
          <Input name="date" type="date" defaultValue={todayIST()} min={tenant.move_in_date} required />
        </Field>
      </SheetForm>
    </Sheet>
  );
}

// ---------------------------------------------------------------- electricity

/** Shrinks a phone photo to at most 1600px on the long side, as JPEG. */
async function compressImage(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/")) throw new Error("Pick a photo of the meter.");
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.82));
    return blob ?? file;
  } catch {
    return file; // e.g. HEIC on some browsers: upload as is
  }
}

function validateBill(fd: FormData) {
  const n = (k: string) => Number(String(fd.get(k) ?? "").replace(/,/g, "").trim() || NaN);
  if (!/^\d{4}-\d{2}$/.test(String(fd.get("bill_month") ?? ""))) return "Pick the month this bill is for.";
  const prev = n("previous_reading");
  const curr = n("current_reading");
  const rate = n("rate_per_unit");
  if (!Number.isFinite(prev) || prev < 0) return "Enter the previous meter reading.";
  if (!Number.isFinite(curr)) return "Enter the current meter reading.";
  if (curr < prev) return "The current reading should be at least the previous one.";
  if (!Number.isFinite(rate) || rate < 0) return "Enter the rate per unit.";
  return null;
}

/** The month after the last bill, but never later than this month. */
function nextBillMonth(lastBillMonth?: string | null) {
  const thisMonth = todayIST().slice(0, 7);
  if (!lastBillMonth) return thisMonth;
  const [y, m] = lastBillMonth.slice(0, 7).split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return next > thisMonth ? thisMonth : next;
}

export function BillSheet({
  open,
  onClose,
  tenantId,
  tenantName,
  lastReading,
  lastRate,
  lastBillMonth,
}: SheetProps & {
  tenantId: string;
  tenantName?: string;
  lastReading?: number;
  lastRate?: number;
  lastBillMonth?: string | null;
}) {
  const [prev, setPrev] = useState(lastReading !== undefined ? String(lastReading) : "");
  const [curr, setCurr] = useState("");
  const [rate, setRate] = useState(lastRate !== undefined ? String(lastRate) : "");
  const [photo, setPhoto] = useState<File | null>(null);
  const preview = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);

  const units = curr && prev ? billUnits(prev, curr) : null;
  const amount = curr && prev && rate ? billAmount(prev, curr, rate) : null;

  const upload = useCallback(
    async (fd: FormData) => {
      if (!photo) return null;
      try {
        const supabase = createClient();
        const { data } = await supabase.auth.getUser();
        if (!data.user) return "Please sign in again.";
        const blob = await compressImage(photo);
        const ext = blob.type === "image/jpeg" ? "jpg" : photo.name.split(".").pop() || "jpg";
        const path = `${data.user.id}/${crypto.randomUUID()}.${ext}`;
        const { error } = await supabase.storage.from(METER_BUCKET).upload(path, blob, {
          contentType: blob.type || "image/jpeg",
          upsert: false,
        });
        if (error) return `The photo didn't upload: ${error.message}`;
        fd.set("photo_path", path);
        return null;
      } catch (e) {
        return e instanceof Error ? e.message : "The photo didn't upload.";
      }
    },
    [photo],
  );

  return (
    <Sheet open={open} onClose={onClose} title={tenantName ? `Electricity for ${tenantName.split(" ")[0]}` : "Electricity bill"}>
      <SheetForm
        action={addBill}
        onDone={onClose}
        submitLabel="Save bill"
        beforeSubmit={upload}
        validate={validateBill}
        optimistic={{ saving: photo ? "Uploading photo and saving bill…" : "Saving bill…" }}
        savedMessage="Bill saved"
      >
        <input type="hidden" name="tenant_id" value={tenantId} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Previous reading">
            <Input
              name="previous_reading"
              inputMode="decimal"
              enterKeyHint="next"
              value={prev}
              onChange={(e) => setPrev(e.target.value)}
              required
              autoFocus={lastReading === undefined}
            />
          </Field>
          <Field label="Current reading">
            <Input
              name="current_reading"
              inputMode="decimal"
              enterKeyHint={rate ? "done" : "next"}
              value={curr}
              onChange={(e) => setCurr(e.target.value)}
              required
              autoFocus={lastReading !== undefined}
              className="font-semibold"
            />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Rate per unit (₹)">
            <Input name="rate_per_unit" inputMode="decimal" enterKeyHint="done" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="8" required />
          </Field>
          <Field label="Bill for">
            <Input name="bill_month" type="month" defaultValue={nextBillMonth(lastBillMonth)} required />
          </Field>
        </div>

        <div className="flex items-baseline justify-between rounded-2xl bg-paper px-4 py-3">
          <span className="text-[14px] text-ink-soft">{units !== null && units >= 0 ? `${units} units` : "Bill amount"}</span>
          <span className="figures text-[22px] font-semibold tracking-[-0.02em]">
            {amount !== null && units !== null && units >= 0 ? formatINR(amount) : "₹0"}
          </span>
        </div>

        <div>
          <span className="mb-1.5 block text-[13px] font-medium text-ink-soft">Meter photo</span>
          <label
            className={cx(
              "relative flex cursor-pointer items-center justify-center overflow-hidden rounded-2xl border border-dashed border-line-strong bg-paper text-[15px] text-ink-soft",
              preview ? "h-44" : "h-24",
            )}
          >
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview} alt="Meter photo to upload" className="absolute inset-0 h-full w-full object-cover" />
            ) : (
              <span className="flex items-center gap-2">
                <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7">
                  <path d="M4 8h3l2-3h6l2 3h3v11H4z" strokeLinejoin="round" />
                  <circle cx="12" cy="13" r="3.5" />
                </svg>
                Take or choose a photo
              </span>
            )}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
            />
          </label>
        </div>
        <Field label="Note (optional)">
          <Input name="note" placeholder="Meter replaced this month" />
        </Field>
      </SheetForm>
    </Sheet>
  );
}

// ---------------------------------------------------------------- payments

const METHOD_CHOICES = [
  { value: "upi", label: "UPI" },
  { value: "cash", label: "Cash" },
  { value: "bank", label: "Bank" },
  { value: "advance", label: "From advance" },
  { value: "other", label: "Other" },
];

const rupees = (paise: number) => String(Math.round(paise) / 100);

function validatePayment(fd: FormData, advanceLeft: number) {
  const amount = Number(String(fd.get("amount") ?? "").replace(/,/g, ""));
  if (!Number.isFinite(amount) || amount <= 0) return "Enter the amount paid.";
  if (!String(fd.get("paid_on") ?? "")) return "Pick the date it was paid.";
  if (fd.get("method") === "advance" && Math.round(amount * 100) > advanceLeft)
    return `Only ${formatINR(advanceLeft)} of the advance is left.`;
  return null;
}

export function PaymentSheet({
  open,
  onClose,
  tenantId,
  tenantName,
  suggested,
  advanceLeft,
  monthlyRent,
  lastMethod,
}: SheetProps & {
  tenantId: string;
  tenantName?: string;
  suggested: number;
  advanceLeft: number;
  monthlyRent?: number;
  lastMethod?: string | null;
}) {
  const [method, setMethod] = useState(lastMethod && lastMethod !== "advance" ? lastMethod : "upi");
  const [amount, setAmount] = useState(suggested > 0 ? rupees(suggested) : monthlyRent ? rupees(monthlyRent) : "");
  const quick = [
    suggested > 0 ? { label: `All dues ${formatINR(suggested)}`, paise: suggested } : null,
    monthlyRent && monthlyRent !== suggested ? { label: `One month ${formatINR(monthlyRent)}`, paise: monthlyRent } : null,
  ].filter(Boolean) as { label: string; paise: number }[];

  return (
    <Sheet open={open} onClose={onClose} title={tenantName ? `Payment from ${tenantName.split(" ")[0]}` : "Record a payment"}>
      <SheetForm
        action={addPayment}
        onDone={onClose}
        submitLabel="Save payment"
        optimistic={{ saving: "Saving payment…" }}
        savedMessage="Payment saved"
        validate={(fd) => validatePayment(fd, advanceLeft)}
      >
        <input type="hidden" name="tenant_id" value={tenantId} />
        <input type="hidden" name="method" value={method} />
        <Field label="Amount (₹)">
          <Input
            name="amount"
            inputMode="decimal"
            enterKeyHint="done"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            className="figures h-14 text-[24px] font-semibold"
            autoFocus
            required
          />
        </Field>
        {quick.length ? (
          <div className="-mt-1 flex flex-wrap gap-2">
            {quick.map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => setAmount(rupees(q.paise))}
                className={cx(
                  "figures h-9 rounded-full px-3.5 text-[13px] font-medium transition-colors",
                  amount === rupees(q.paise) ? "bg-neel text-white" : "bg-neel-soft text-neel",
                )}
              >
                {q.label}
              </button>
            ))}
          </div>
        ) : null}
        <div>
          <span className="mb-1.5 block text-[13px] font-medium text-ink-soft">Paid by</span>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Paid by">
            {METHOD_CHOICES.filter((m) => m.value !== "advance" || advanceLeft > 0).map((m) => (
              <button
                key={m.value}
                type="button"
                role="radio"
                aria-checked={method === m.value}
                onClick={() => setMethod(m.value)}
                className={cx(
                  "h-10 rounded-full px-4 text-[14px] font-medium transition-colors",
                  method === m.value ? "bg-ink text-white" : "bg-paper text-ink-soft",
                )}
              >
                {m.label}
              </button>
            ))}
          </div>
          {method === "advance" ? (
            <p className="mt-2 text-[13px] text-muted">{formatINR(advanceLeft)} of the advance is left to use.</p>
          ) : null}
        </div>
        <DateWithToday name="paid_on" label="Paid on" />
        <Field label="Note (optional)">
          <Input name="note" placeholder="UPI ref or month" enterKeyHint="done" />
        </Field>
      </SheetForm>
    </Sheet>
  );
}

/** A date field that starts on today, with one-tap Today and Yesterday. */
export function DateWithToday({ name, label, min }: { name: string; label: string; min?: string }) {
  const today = todayIST();
  const yesterday = addDays(today, -1);
  const [value, setValue] = useState(today);
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[13px] font-medium text-ink-soft">{label}</span>
        <div className="flex gap-1">
          {[
            { v: today, l: "Today" },
            { v: yesterday, l: "Yesterday" },
          ].map((d) => (
            <button
              key={d.l}
              type="button"
              onClick={() => setValue(d.v)}
              className={cx("h-7 rounded-full px-2.5 text-[12px] font-medium", value === d.v ? "bg-ink text-white" : "text-ink-soft")}
            >
              {d.l}
            </button>
          ))}
        </div>
      </div>
      <Input name={name} type="date" value={value} min={min} onChange={(e) => setValue(e.target.value)} required />
    </div>
  );
}

function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
