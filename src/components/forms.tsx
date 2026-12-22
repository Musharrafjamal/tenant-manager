"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  addBill,
  addPayment,
  assignRoom,
  createTenant,
  moveOut,
  releaseRoom,
  saveRoom,
  updateTenant,
} from "@/app/actions";
import { billAmount, billUnits, formatINR, previewPayment, todayIST, type Charge } from "@/lib/money";
import { METER_BUCKET } from "@/lib/env";
import type { EntryHints, Payment, Room, Tenant } from "@/lib/types";
import { ALL_SLOTS, CAPACITY, FLOORS, slotKey, slotLabel, unitName, type Slot, type UnitKind } from "@/lib/units";
import { compressImage } from "@/lib/image";
import { Sheet, SheetForm } from "./sheet";
import { Field, Input, TextArea, cx } from "./ui";

type SheetProps = { open: boolean; onClose: () => void };

/** A row of one-tap choices; used instead of dropdowns because it saves a tap each time. */
function Chips<T extends string | number>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T | null;
  onChange: (v: T) => void;
  options: { value: T; label: string; disabled?: boolean; hint?: string }[];
}) {
  return (
    <div>
      <span className="mb-1.5 block text-[13px] font-medium text-ink-soft">{label}</span>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            disabled={o.disabled}
            onClick={() => onChange(o.value)}
            className={cx(
              "h-10 rounded-full px-4 text-[14px] font-medium transition-colors disabled:opacity-35",
              value === o.value ? "bg-ink text-white" : "bg-paper text-ink-soft",
            )}
          >
            {o.label}
            {o.hint ? <span className="ml-1 font-normal opacity-70">{o.hint}</span> : null}
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- rooms

/**
 * Add or edit a room or shop: pick the floor, then the spot on it.
 * Spots that already have a room are greyed out, and the name fills itself in.
 */
export function RoomSheet({
  open,
  onClose,
  room,
  taken = [],
  preset,
}: SheetProps & { room?: Room; taken?: Slot[]; preset?: Slot }) {
  const start = room && room.floor !== null && room.position !== null
    ? { floor: room.floor, kind: room.kind, position: room.position }
    : preset ?? null;
  const [floor, setFloor] = useState<number | null>(start?.floor ?? null);
  const [kind, setKind] = useState<UnitKind>(start?.kind ?? "room");
  const [position, setPosition] = useState<number | null>(start?.position ?? null);
  const takenKeys = new Set(
    taken.filter((t) => !start || slotKey(t) !== slotKey(start)).map(slotKey),
  );

  const firstFree = (f: number, k: UnitKind) =>
    ALL_SLOTS.find((s) => s.floor === f && s.kind === k && !takenKeys.has(slotKey(s)))?.position ?? null;

  const pickFloor = (f: number) => {
    setFloor(f);
    const k = CAPACITY[f][kind] ? kind : "room";
    setKind(k);
    setPosition(firstFree(f, k));
  };
  const pickKind = (k: UnitKind) => {
    setKind(k);
    if (floor !== null) setPosition(firstFree(floor, k));
  };

  const slot = floor !== null && position !== null ? { floor, kind, position } : null;
  const isLegacy = Boolean(room && room.floor === null);

  return (
    <Sheet open={open} onClose={onClose} title={room ? `Edit ${room.name}` : "Add a room or shop"}>
      <SheetForm
        action={saveRoom}
        onDone={onClose}
        submitLabel={room ? "Save" : slot ? `Add ${unitName(slot)}` : "Add"}
        savedMessage={room ? "Saved" : "Added"}
        validate={() => (slot || isLegacy ? null : "Pick a floor and a spot.")}
      >
        {room ? <input type="hidden" name="id" value={room.id} /> : null}
        {slot ? (
          <>
            <input type="hidden" name="floor" value={slot.floor} />
            <input type="hidden" name="kind" value={slot.kind} />
            <input type="hidden" name="position" value={slot.position} />
          </>
        ) : null}
        {isLegacy && !slot ? <input type="hidden" name="name" value={room!.name} /> : null}

        <Chips
          label="Floor"
          value={floor}
          onChange={pickFloor}
          options={FLOORS.map((f) => ({ value: f.floor, label: f.short }))}
        />
        {floor === 0 ? (
          <Chips
            label="Type"
            value={kind}
            onChange={pickKind}
            options={[
              { value: "room", label: "Room" },
              { value: "shop", label: "Shop" },
            ]}
          />
        ) : null}
        {floor !== null ? (
          <Chips
            label={kind === "shop" ? "Which shop" : "Which room"}
            value={position}
            onChange={setPosition}
            options={ALL_SLOTS.filter((s) => s.floor === floor && s.kind === kind).map((s) => ({
              value: s.position,
              label: slotLabel(s),
              disabled: takenKeys.has(slotKey(s)),
              hint: `(${unitName(s)})`,
            }))}
          />
        ) : null}
        {isLegacy && !slot ? (
          <p className="text-[13px] text-muted">Pick where {room!.name} is, and it gets its proper name.</p>
        ) : null}
        <Field label="Note (optional)">
          <TextArea name="note" defaultValue={room?.note ?? ""} placeholder="Attached bathroom" />
        </Field>
      </SheetForm>
    </Sheet>
  );
}

// ---------------------------------------------------------------- tenants

/** Tap to pick one or more rooms. */
function RoomPicker({ rooms, initial = [] }: { rooms: Room[]; initial?: string[] }) {
  const [picked, setPicked] = useState<string[]>(initial);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  if (!rooms.length) return <p className="text-[14px] text-muted">Every room is taken. You can give a room later.</p>;
  return (
    <div>
      <span className="mb-1.5 block text-[13px] font-medium text-ink-soft">
        Rooms {picked.length > 1 ? <span className="font-normal text-muted">(one combined rent)</span> : null}
      </span>
      {picked.map((id) => (
        <input key={id} type="hidden" name="room_id" value={id} />
      ))}
      <div className="flex flex-wrap gap-2">
        {rooms.map((r) => {
          const on = picked.includes(r.id);
          return (
            <button
              key={r.id}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(r.id)}
              className={cx("h-10 min-w-12 rounded-full px-4 text-[14px] font-medium transition-colors", on ? "bg-ink text-white" : "bg-paper text-ink-soft")}
            >
              {r.name}
            </button>
          );
        })}
      </div>
    </div>
  );
}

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
        {!tenant ? <RoomPicker rooms={freeRooms} initial={presetRoomId ? [presetRoomId] : []} /> : null}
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

/**
 * Give a tenant another room (kept with their others, one rent) or shift them from one room to another.
 */
export function AssignRoomSheet({
  open,
  onClose,
  tenantId,
  rooms,
  currentRooms,
  mode,
}: SheetProps & { tenantId: string; rooms: Room[]; currentRooms: Room[]; mode: "add" | "shift" }) {
  const [roomId, setRoomId] = useState<string | null>(rooms[0]?.id ?? null);
  const [fromId, setFromId] = useState<string | null>(currentRooms[0]?.id ?? null);
  const title = mode === "shift" ? "Shift to another room" : currentRooms.length ? "Add another room" : "Give a room";
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {rooms.length === 0 ? (
        <p className="pb-8 text-[15px] text-ink-soft">Every room has a tenant right now. Add a room first, or move someone out.</p>
      ) : (
        <SheetForm
          action={assignRoom}
          onDone={onClose}
          submitLabel={mode === "shift" ? "Shift room" : "Give room"}
          savedMessage={mode === "shift" ? "Room shifted" : "Room added"}
          optimistic={{ saving: "Saving…" }}
          validate={() => (!roomId ? "Pick a room." : mode === "shift" && !fromId ? "Pick the room they're leaving." : null)}
        >
          <input type="hidden" name="tenant_id" value={tenantId} />
          <input type="hidden" name="mode" value={mode} />
          {roomId ? <input type="hidden" name="room_id" value={roomId} /> : null}
          {fromId && mode === "shift" ? <input type="hidden" name="from_room_id" value={fromId} /> : null}
          {mode === "shift" && currentRooms.length > 1 ? (
            <Chips label="Leaving" value={fromId} onChange={setFromId} options={currentRooms.map((r) => ({ value: r.id, label: r.name }))} />
          ) : null}
          <Chips label={mode === "shift" ? "Moving to" : "Room"} value={roomId} onChange={setRoomId} options={rooms.map((r) => ({ value: r.id, label: r.name }))} />
          {mode === "add" && currentRooms.length ? (
            <p className="text-[13px] text-muted">Their rent stays one combined amount. Edit the tenant to change it.</p>
          ) : null}
          <DateWithToday name="date" label={mode === "shift" ? "Date of shifting" : "From"} />
        </SheetForm>
      )}
    </Sheet>
  );
}

/** Gives up one of several rooms; the tenant keeps the rest. */
export function ReleaseRoomSheet({ open, onClose, tenantId, room }: SheetProps & { tenantId: string; room: Room | null }) {
  if (!room) return null;
  return (
    <Sheet open={open} onClose={onClose} title={`Free ${room.name}`}>
      <SheetForm action={releaseRoom} onDone={onClose} submitLabel={`Free ${room.name}`} savedMessage={`${room.name} is free`} optimistic={{ saving: "Saving…" }}>
        <input type="hidden" name="tenant_id" value={tenantId} />
        <input type="hidden" name="room_id" value={room.id} />
        <p className="text-[15px] leading-relaxed text-ink-soft">
          They keep their other rooms. Their rent stays the same until you edit it.
        </p>
        <DateWithToday name="date" label="Date" />
      </SheetForm>
    </Sheet>
  );
}

/** For an empty room: a new tenant, or a current tenant taking it as another room. */
export function PickTenantSheet({
  open,
  onClose,
  roomId,
  tenants,
  onAddNew,
}: SheetProps & { roomId: string; tenants: (Tenant & { roomNames: string })[]; onAddNew: () => void }) {
  const [tenantId, setTenantId] = useState<string | null>(null);
  return (
    <Sheet open={open} onClose={onClose} title="Who's taking it?">
      <SheetForm
        action={assignRoom}
        onDone={onClose}
        submitLabel="Give room"
        savedMessage="Room given"
        optimistic={{ saving: "Saving…" }}
        validate={() => (tenantId ? null : "Pick a tenant.")}
      >
        <input type="hidden" name="room_id" value={roomId} />
        <input type="hidden" name="mode" value="add" />
        {tenantId ? <input type="hidden" name="tenant_id" value={tenantId} /> : null}
        <div className="-mx-2">
          {tenants.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTenantId(t.id)}
              aria-pressed={tenantId === t.id}
              className={cx("flex w-full items-center justify-between rounded-2xl px-3 py-3 text-left", tenantId === t.id ? "bg-neel-soft" : "active:bg-paper")}
            >
              <span className="text-[16px] font-medium">{t.name}</span>
              <span className="text-[13px] text-muted">{t.roomNames || "No room"}</span>
            </button>
          ))}
        </div>
        <DateWithToday name="date" label="From" />
        <button type="button" onClick={onAddNew} className="text-[15px] font-medium text-neel">
          Add a new tenant instead
        </button>
      </SheetForm>
    </Sheet>
  );
}

export function MoveOutSheet({ open, onClose, tenant, roomCount = 1 }: SheetProps & { tenant: Tenant; roomCount?: number }) {
  return (
    <Sheet open={open} onClose={onClose} title={`Move ${tenant.name.split(" ")[0]} out`}>
      <SheetForm action={moveOut} onDone={onClose} submitLabel="Move out" savedMessage="Moved out">
        <input type="hidden" name="tenant_id" value={tenant.id} />
        <p className="text-[15px] leading-relaxed text-ink-soft">
          {roomCount > 1 ? `All ${roomCount} of their rooms become free` : "The room becomes free"} and rent stops after this
          date. Their bills, payments and link stay, so you can still settle dues.
        </p>
        <Field label="Move-out date">
          <Input name="date" type="date" defaultValue={todayIST()} min={tenant.move_in_date} required />
        </Field>
      </SheetForm>
    </Sheet>
  );
}

// ---------------------------------------------------------------- electricity

/** The month after the last bill, but never later than this month. */
function nextBillMonth(lastBillMonth?: string | null) {
  const thisMonth = todayIST().slice(0, 7);
  if (!lastBillMonth) return thisMonth;
  const [y, m] = lastBillMonth.slice(0, 7).split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return next > thisMonth ? thisMonth : next;
}

type MeterRow = { roomId: string; roomName: string; prev: string; curr: string; photo: File | null };

/**
 * One reading per meter. A tenant with two rooms reads both meters here, and the bill
 * is saved and shown as one combined amount for the month.
 */
export function BillSheet({
  open,
  onClose,
  tenantId,
  tenantName,
  hints,
}: SheetProps & { tenantId: string; tenantName?: string; hints: EntryHints }) {
  const [rows, setRows] = useState<MeterRow[]>(() =>
    (hints.meters.length ? hints.meters : [{ roomId: "", roomName: "", lastReading: undefined }]).map((m) => ({
      roomId: m.roomId,
      roomName: m.roomName,
      prev: m.lastReading !== undefined ? String(m.lastReading) : "",
      curr: "",
      photo: null,
    })),
  );
  const [rate, setRate] = useState(hints.lastRate !== undefined ? String(hints.lastRate) : "");
  const multi = rows.length > 1;
  const setRow = (i: number, patch: Partial<MeterRow>) => setRows((r) => r.map((row, j) => (j === i ? { ...row, ...patch } : row)));

  const lines = rows.map((r) => {
    const ok = r.prev !== "" && r.curr !== "" && rate !== "";
    const units = ok ? billUnits(r.prev, r.curr) : null;
    return { units, amount: ok && units !== null && units >= 0 ? billAmount(r.prev, r.curr, rate) : null };
  });
  const total = lines.every((l) => l.amount !== null) ? lines.reduce((s, l) => s + (l.amount ?? 0), 0) : null;

  const upload = useCallback(
    async (fd: FormData) => {
      fd.delete("photo_path");
      if (!rows.some((r) => r.photo)) {
        rows.forEach(() => fd.append("photo_path", ""));
        return null;
      }
      try {
        // Loaded only when a file is uploaded, so the app opens lighter.
        const { createClient } = await import("@/lib/supabase/client");
        const supabase = createClient();
        const { data } = await supabase.auth.getUser();
        if (!data.user) return "Please sign in again.";
        const paths = await Promise.all(
          rows.map(async (r) => {
            if (!r.photo) return "";
            const blob = await compressImage(r.photo);
            const ext = blob.type === "image/jpeg" ? "jpg" : r.photo.name.split(".").pop() || "jpg";
            const path = `${data.user!.id}/${crypto.randomUUID()}.${ext}`;
            const { error } = await supabase.storage.from(METER_BUCKET).upload(path, blob, { contentType: blob.type || "image/jpeg", upsert: false });
            if (error) throw new Error(`The photo didn't upload: ${error.message}`);
            return path;
          }),
        );
        paths.forEach((p) => fd.append("photo_path", p));
        return null;
      } catch (e) {
        return e instanceof Error ? e.message : "The photo didn't upload.";
      }
    },
    [rows],
  );

  const validate = () => {
    if (rate === "" || !(Number(rate) >= 0)) return "Enter the rate per unit.";
    for (const r of rows) {
      const which = multi ? ` for ${r.roomName}` : "";
      if (r.prev === "" || !(Number(r.prev) >= 0)) return `Enter the previous reading${which}.`;
      if (r.curr === "" || !Number.isFinite(Number(r.curr))) return `Enter the current reading${which}.`;
      if (Number(r.curr) < Number(r.prev)) return `The current reading${which} should be at least the previous one.`;
    }
    return null;
  };

  return (
    <Sheet open={open} onClose={onClose} title={tenantName ? `Electricity for ${tenantName.split(" ")[0]}` : "Electricity bill"}>
      <SheetForm
        action={addBill}
        onDone={onClose}
        submitLabel="Save bill"
        beforeSubmit={upload}
        validate={validate}
        optimistic={{ saving: rows.some((r) => r.photo) ? "Uploading photo and saving bill…" : "Saving bill…" }}
        savedMessage="Bill saved"
        patch={(fd) => (ds) => ({
          ...ds,
          bills: [
            ...ds.bills,
            ...rows.map((r, i) => ({
              id: `pending-${Date.now()}-${i}`,
              tenant_id: tenantId,
              room_id: r.roomId || null,
              bill_month: `${String(fd.get("bill_month"))}-01`,
              previous_reading: Number(r.prev),
              current_reading: Number(r.curr),
              rate_per_unit: Number(rate),
              units: billUnits(r.prev, r.curr),
              amount: billAmount(r.prev, r.curr, rate) / 100,
              photo_path: null,
              note: String(fd.get("note") ?? "") || null,
              created_at: new Date().toISOString(),
            })),
          ],
        })}
      >
        <input type="hidden" name="tenant_id" value={tenantId} />
        {rows.map((r, i) => (
          <div key={r.roomId || i} className={cx(multi && "rounded-2xl bg-paper/60 p-3")}>
            {multi ? (
              <div className="mb-2 flex items-baseline justify-between">
                <span className="text-[15px] font-semibold">{r.roomName}</span>
                {lines[i].amount !== null ? <span className="figures text-[14px] text-ink-soft">{formatINR(lines[i].amount!)}</span> : null}
              </div>
            ) : null}
            <input type="hidden" name="room_id" value={r.roomId} />
            <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
              <Field label="Previous">
                <Input
                  name="previous_reading"
                  inputMode="decimal"
                  enterKeyHint="next"
                  value={r.prev}
                  onChange={(e) => setRow(i, { prev: e.target.value })}
                  autoFocus={i === 0 && r.prev === ""}
                  className={cx(multi && "bg-surface")}
                />
              </Field>
              <Field label="Current">
                <Input
                  name="current_reading"
                  inputMode="decimal"
                  enterKeyHint="next"
                  value={r.curr}
                  onChange={(e) => setRow(i, { curr: e.target.value })}
                  autoFocus={i === 0 && r.prev !== ""}
                  className={cx("font-semibold", multi && "bg-surface")}
                />
              </Field>
              <PhotoButton file={r.photo} onPick={(f) => setRow(i, { photo: f })} label={r.roomName || "the meter"} />
            </div>
          </div>
        ))}

        <div className="grid grid-cols-2 gap-3">
          <Field label="Rate per unit (₹)">
            <Input name="rate_per_unit" inputMode="decimal" enterKeyHint="done" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="8" />
          </Field>
          <Field label="Bill for">
            <Input name="bill_month" type="month" defaultValue={nextBillMonth(hints.lastBillMonth)} required />
          </Field>
        </div>

        <div className="flex items-baseline justify-between rounded-2xl bg-paper px-4 py-3">
          <span className="text-[14px] text-ink-soft">
            {multi ? (rows.length === 2 ? "Total for both meters" : `Total for all ${rows.length} meters`) : lines[0].units !== null && lines[0].units >= 0 ? `${lines[0].units} units` : "Bill amount"}
          </span>
          <span className="figures text-[22px] font-semibold tracking-[-0.02em]">{total !== null ? formatINR(total) : "₹0"}</span>
        </div>
        <Field label="Note (optional)">
          <Input name="note" placeholder="Meter replaced this month" />
        </Field>
      </SheetForm>
    </Sheet>
  );
}

/** A small square button that takes a meter photo and shows it once taken. */
function PhotoButton({ file, onPick, label }: { file: File | null; onPick: (f: File | null) => void; label: string }) {
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  return (
    <label
      className="relative grid size-12 shrink-0 cursor-pointer place-items-center overflow-hidden rounded-[var(--radius-field)] border border-dashed border-line-strong bg-paper text-ink-soft"
      aria-label={`Photo of ${label}`}
    >
      {preview ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={preview} alt="" className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7">
          <path d="M4 8h3l2-3h6l2 3h3v11H4z" strokeLinejoin="round" />
          <circle cx="12" cy="13" r="3.5" />
        </svg>
      )}
      <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => onPick(e.target.files?.[0] ?? null)} />
    </label>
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

/** "Clears Rent for Oct 2026 and ₹500 of Electricity for Nov 2026", oldest first. */
function ClearsPreview({ charges, amount }: { charges: Charge[]; amount: string }) {
  const paise = Math.round(Number(amount.replace(/,/g, "")) * 100);
  if (!Number.isFinite(paise) || paise <= 0) return null;
  const { lines, credit } = previewPayment(charges, paise);
  if (!lines.length && !credit) return null;
  const shown = lines.slice(0, 4);
  return (
    <div className="rounded-2xl bg-paper px-4 py-3 text-[13px] text-ink-soft" aria-live="polite">
      <p className="font-medium text-ink">{lines.length ? "This clears, oldest first" : "Nothing is due"}</p>
      <ul className="figures mt-1.5 space-y-1">
        {shown.map((l) => (
          <li key={l.key} className="flex justify-between gap-3">
            <span className="min-w-0 truncate">{l.clears ? l.label : `Part of ${l.label}`}</span>
            <span className="shrink-0">{formatINR(l.amount)}</span>
          </li>
        ))}
        {lines.length > shown.length ? (
          <li className="flex justify-between gap-3">
            <span>{lines.length - shown.length} more</span>
            <span className="shrink-0">{formatINR(lines.slice(shown.length).reduce((s, l) => s + l.amount, 0))}</span>
          </li>
        ) : null}
        {credit > 0 ? (
          <li className="flex justify-between gap-3 text-paid">
            <span>Kept as credit for next month</span>
            <span className="shrink-0">{formatINR(credit)}</span>
          </li>
        ) : null}
      </ul>
    </div>
  );
}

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
  charges,
}: SheetProps & {
  tenantId: string;
  tenantName?: string;
  suggested: number;
  /** The tenant's charges, so the sheet can show which months this payment clears. */
  charges?: Charge[];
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
        patch={(fd) => (ds) => ({
          ...ds,
          payments: [
            ...ds.payments,
            {
              id: `pending-${Date.now()}`,
              tenant_id: tenantId,
              amount: Number(String(fd.get("amount")).replace(/,/g, "")),
              paid_on: String(fd.get("paid_on")),
              method: String(fd.get("method")) as Payment["method"],
              note: String(fd.get("note") ?? "") || null,
              created_at: new Date().toISOString(),
            },
          ],
        })}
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
        {charges ? <ClearsPreview charges={charges} amount={amount} /> : null}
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
