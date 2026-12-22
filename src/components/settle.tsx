"use client";

import { useMemo, useState, useTransition } from "react";
import { addCharge, deleteSettlement, markRefundGiven, moveOut, setOpeningBalance, settleTenant } from "@/app/actions";
import { refreshData, useStore } from "@/lib/store";
import { tenantDetail } from "@/lib/derive";
import { formatDate, formatINR, settle, summarize, toPaise, todayIST, type BillMoney } from "@/lib/money";
import type { ExtraCharge, Payment, Settlement, Tenant } from "@/lib/types";
import { Sheet, SheetForm } from "./sheet";
import { Button, Field, Input, cx } from "./ui";

type SheetProps = { open: boolean; onClose: () => void };

/** What the settle preview needs to work the numbers out on the phone. */
export type Ledger = {
  bills: BillMoney[];
  payments: Payment[];
  extras: ExtraCharge[];
  settlements: Settlement[];
};

type DeductionRow = { kind: "damage" | "cleaning" | "other"; amount: string; note: string };

const KIND_LABEL: Record<DeductionRow["kind"], string> = { damage: "Damage", cleaning: "Cleaning", other: "Other" };
const REFUND_METHODS = [
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "bank", label: "Bank" },
  { value: "other", label: "Other" },
];

const paise = (s: string) => {
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
};

/**
 * Move-out and settling up. Deductions such as damage or cleaning are added to what's owed,
 * the advance left is set against the total, and the sheet shows the refund owed or the
 * balance still to collect before anything is saved.
 */
export function SettleSheet({
  open,
  onClose,
  tenant,
  ledger,
  roomCount = 1,
  mode,
}: SheetProps & { tenant: Tenant; ledger: Ledger; roomCount?: number; mode: "move-out" | "settle" }) {
  const [date, setDate] = useState(mode === "settle" ? todayIST() : todayIST());
  const [rows, setRows] = useState<DeductionRow[]>([]);
  const [doSettle, setDoSettle] = useState(true);
  const [given, setGiven] = useState(false);
  const [method, setMethod] = useState("cash");

  const preview = useMemo(() => {
    const extras = [
      ...ledger.extras,
      ...rows
        .filter((r) => paise(r.amount) > 0)
        .map((r, i) => ({ id: `new-${i}`, kind: r.kind, amount: paise(r.amount) / 100, charged_on: date, note: r.note || null })),
    ];
    const t = mode === "move-out" ? { ...tenant, move_out_date: date } : tenant;
    const asOf = date > todayIST() ? date : todayIST();
    return settle(summarize(t, ledger.bills, ledger.payments, asOf, extras, ledger.settlements));
  }, [ledger, rows, date, tenant, mode]);

  const first = tenant.name.split(" ")[0];
  const showSettle = mode === "settle" || doSettle;

  return (
    <Sheet open={open} onClose={onClose} title={mode === "move-out" ? `Move ${first} out` : `Settle up with ${first}`}>
      <SheetForm
        action={mode === "move-out" ? moveOut : settleTenant}
        onDone={onClose}
        submitLabel={mode === "move-out" ? (doSettle ? "Move out and settle" : "Move out") : "Save settlement"}
        savedMessage={mode === "move-out" ? "Moved out" : "Settled"}
        validate={() => (rows.some((r) => r.amount.trim() !== "" && paise(r.amount) === 0) ? "Check the deduction amounts." : null)}
      >
        <input type="hidden" name="tenant_id" value={tenant.id} />
        <input type="hidden" name="settle" value={showSettle ? "yes" : "no"} />
        <input type="hidden" name="refund_given" value={given && preview.refund > 0 ? "yes" : "no"} />
        <input type="hidden" name="refund_method" value={method} />
        {mode === "move-out" ? (
          <p className="text-[15px] leading-relaxed text-ink-soft">
            {roomCount > 1 ? `All ${roomCount} of their rooms become free` : "The room becomes free"} and rent stops after this date.
            Add their last electricity bill first, so it&apos;s counted.
          </p>
        ) : null}
        <Field label={mode === "move-out" ? "Move-out date" : "Settlement date"}>
          <Input name="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} min={tenant.move_in_date} required />
        </Field>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[13px] font-medium text-ink-soft">Deductions from the advance</span>
            <div className="flex gap-1">
              {(["damage", "cleaning", "other"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setRows((r) => [...r, { kind: k, amount: "", note: "" }])}
                  className="h-7 rounded-full bg-neel-soft px-2.5 text-[12px] font-medium text-neel"
                >
                  + {KIND_LABEL[k]}
                </button>
              ))}
            </div>
          </div>
          {rows.length ? (
            <div className="space-y-2">
              {rows.map((r, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input type="hidden" name="deduction_kind" value={r.kind} />
                  <span className="w-[72px] shrink-0 text-[13px] font-medium">{KIND_LABEL[r.kind]}</span>
                  <Input
                    name="deduction_amount"
                    inputMode="decimal"
                    placeholder="₹"
                    value={r.amount}
                    onChange={(e) => setRows((all) => all.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
                    className="figures w-24 shrink-0"
                    autoFocus
                  />
                  <Input
                    name="deduction_note"
                    placeholder="What for"
                    value={r.note}
                    onChange={(e) => setRows((all) => all.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))}
                    className="min-w-0 flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => setRows((all) => all.filter((_, j) => j !== i))}
                    className="shrink-0 px-1 text-[13px] text-muted"
                    aria-label={`Remove the ${KIND_LABEL[r.kind].toLowerCase()} line`}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[13px] text-muted">None. Tap above to add damage, cleaning or anything else.</p>
          )}
        </div>

        {mode === "move-out" ? (
          <label className="flex items-center justify-between gap-3 rounded-2xl bg-paper px-4 py-3 text-[14px]">
            <span>Settle the advance now</span>
            <input type="checkbox" checked={doSettle} onChange={(e) => setDoSettle(e.target.checked)} className="size-5 accent-[var(--color-neel)]" />
          </label>
        ) : null}

        {showSettle ? (
          <div className="figures rounded-2xl bg-paper px-4 py-3 text-[14px]">
            <Row label="Owed in all, with deductions" value={formatINR(preview.dues)} />
            <Row label="Advance held" value={formatINR(preview.held)} />
            <Row label="Taken from the advance" value={`− ${formatINR(preview.used)}`} />
            <div className="mt-2 flex items-center justify-between border-t border-line pt-2 text-[15px] font-semibold">
              {preview.collect > 0 ? (
                <>
                  <span>Still to collect</span>
                  <span className="text-due">{formatINR(preview.collect)}</span>
                </>
              ) : (
                <>
                  <span>Refund to {first}</span>
                  <span className="text-paid">{formatINR(preview.refund)}</span>
                </>
              )}
            </div>
            {preview.creditBack > 0 ? (
              <p className="mt-2 text-[13px] text-ink-soft">
                They also paid {formatINR(preview.creditBack)} more than was charged. Give it back with the refund if that&apos;s right.
              </p>
            ) : null}
            {preview.refund > 0 ? (
              <div className="mt-3 space-y-2">
                <label className="flex items-center justify-between gap-3">
                  <span>Refund given today</span>
                  <input type="checkbox" checked={given} onChange={(e) => setGiven(e.target.checked)} className="size-5 accent-[var(--color-neel)]" />
                </label>
                {given ? (
                  <div className="flex flex-wrap gap-2">
                    {REFUND_METHODS.map((m) => (
                      <button
                        key={m.value}
                        type="button"
                        onClick={() => setMethod(m.value)}
                        className={cx("h-8 rounded-full px-3 text-[13px] font-medium", method === m.value ? "bg-ink text-white" : "bg-surface text-ink-soft")}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
        <Field label="Note (optional)">
          <Input name="settle_note" placeholder="Anything to remember" />
        </Field>
      </SheetForm>
    </Sheet>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-0.5">
      <span className="text-ink-soft">{label}</span>
      <span>{value}</span>
    </div>
  );
}

/** The settlement on record, with the refund still to hand over or the balance still to collect. */
export function SettlementCard({ settlement, duesNow, tenantName }: { settlement: Settlement; duesNow: number; tenantName: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const refund = toPaise(settlement.refund_amount);
  const first = tenantName.split(" ")[0];
  const act = (fn: () => Promise<{ ok: boolean; error?: string }>, question?: string) => {
    if (question && !confirm(question)) return;
    setError(null);
    start(async () => {
      const r = await fn();
      if (!r.ok) setError(r.error ?? "That didn't work.");
      else await refreshData();
    });
  };
  return (
    <section className="mt-6 rounded-[22px] bg-surface p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-[17px] font-semibold tracking-[-0.01em]">Move-out settlement</h2>
        <span className="text-[13px] text-muted">{formatDate(settlement.settled_on)}</span>
      </div>
      <dl className="figures mt-3 space-y-1 text-[14px]">
        <Row label="Owed at move-out" value={formatINR(toPaise(settlement.dues))} />
        <Row label="Advance held" value={formatINR(toPaise(settlement.advance_held))} />
        <Row label="Taken from the advance" value={formatINR(toPaise(settlement.advance_used))} />
      </dl>
      <div className="mt-3 border-t border-line pt-3 text-[15px]">
        {refund > 0 ? (
          <div className="flex items-center justify-between gap-3">
            <span>
              Refund to {first}
              <span className="block text-[13px] text-muted">
                {settlement.refund_paid_on ? `Given on ${formatDate(settlement.refund_paid_on)}` : "Not given yet"}
              </span>
            </span>
            <span className="figures font-semibold text-paid">{formatINR(refund)}</span>
          </div>
        ) : duesNow > 0 ? (
          <div className="flex items-center justify-between">
            <span>Still to collect</span>
            <span className="figures font-semibold text-due">{formatINR(duesNow)}</span>
          </div>
        ) : (
          <p className="text-ink-soft">All settled.</p>
        )}
      </div>
      {settlement.note ? <p className="mt-2 text-[13px] text-muted">{settlement.note}</p> : null}
      {error ? <p className="mt-2 text-[13px] text-due">{error}</p> : null}
      <div className="mt-4 flex gap-2">
        {refund > 0 && !settlement.refund_paid_on ? (
          <Button
            size="sm"
            disabled={pending}
            onClick={() =>
              act(() => {
                const fd = new FormData();
                fd.set("settlement_id", settlement.id);
                fd.set("date", todayIST());
                fd.set("method", "cash");
                return markRefundGiven(null, fd);
              })
            }
          >
            Mark refund given
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="quiet"
          disabled={pending}
          onClick={() => act(() => deleteSettlement(settlement.id), "Move this settlement to Trash? The amount taken from the advance goes with it.")}
        >
          Undo settlement
        </Button>
      </div>
    </section>
  );
}

/**
 * Dues from before the app. The app counts rent from the chosen date on; what was still
 * pending before then is entered as one amount.
 */
export function OpeningSheet({ open, onClose, tenant, current }: SheetProps & { tenant: Tenant; current: ExtraCharge | null }) {
  const thisMonth = `${todayIST().slice(0, 7)}-01`;
  const defaultStart = tenant.ledger_start ?? (thisMonth > tenant.move_in_date ? thisMonth : tenant.move_in_date);
  return (
    <Sheet open={open} onClose={onClose} title="Dues from before the app">
      <SheetForm action={setOpeningBalance} onDone={onClose} submitLabel="Save" savedMessage="Saved">
        <input type="hidden" name="tenant_id" value={tenant.id} />
        <p className="text-[15px] leading-relaxed text-ink-soft">
          Pick the date the app starts counting rent. Enter what {tenant.name.split(" ")[0]} still owed from before then. It
          shows first in their account, and payments clear it first.
        </p>
        <Field label="Count rent in the app from">
          <Input name="ledger_start" type="date" defaultValue={defaultStart} min={tenant.move_in_date} required />
        </Field>
        <Field label="Pending from before that (₹)" hint="Enter 0 if nothing was pending.">
          <Input
            name="amount"
            inputMode="decimal"
            defaultValue={current ? String(Number(current.amount)) : ""}
            className="figures h-14 text-[24px] font-semibold"
            autoFocus
          />
        </Field>
        <Field label="Note (optional)">
          <Input name="note" defaultValue={current?.note ?? ""} placeholder="For example, rent for Aug and Sep" />
        </Field>
      </SheetForm>
    </Sheet>
  );
}

/** A one-off charge, such as damage or cleaning, added to what the tenant owes. */
export function ChargeSheet({ open, onClose, tenantId }: SheetProps & { tenantId: string }) {
  const [kind, setKind] = useState<"damage" | "cleaning" | "other">("other");
  return (
    <Sheet open={open} onClose={onClose} title="Add a charge">
      <SheetForm action={addCharge} onDone={onClose} submitLabel="Add charge" savedMessage="Charge added">
        <input type="hidden" name="tenant_id" value={tenantId} />
        <input type="hidden" name="kind" value={kind} />
        <div className="flex flex-wrap gap-2">
          {(["damage", "cleaning", "other"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className={cx("h-9 rounded-full px-3.5 text-[13px] font-medium", kind === k ? "bg-ink text-white" : "bg-paper text-ink-soft")}
            >
              {KIND_LABEL[k]}
            </button>
          ))}
        </div>
        <Field label="Amount (₹)">
          <Input name="amount" inputMode="decimal" className="figures h-14 text-[24px] font-semibold" required autoFocus />
        </Field>
        <Field label="Date">
          <Input name="charged_on" type="date" defaultValue={todayIST()} required />
        </Field>
        <Field label="What for">
          <Input name="note" placeholder="For example, broken tap" />
        </Field>
      </SheetForm>
    </Sheet>
  );
}

/** Move-out from a room's screen: reads the tenant's account from the copy on the phone. */
export function MoveOutFromRoom({ open, onClose, tenantId }: SheetProps & { tenantId: string }) {
  const { data } = useStore();
  const asOf = todayIST();
  const d = useMemo(() => (data ? tenantDetail(data, tenantId, asOf) : null), [data, tenantId, asOf]);
  if (!d) return null;
  const { summary: _s, rooms, hints: _h, ...tenant } = d.tenant;
  void _s;
  void _h;
  return (
    <SettleSheet
      open={open}
      onClose={onClose}
      tenant={tenant}
      roomCount={rooms.length}
      mode="move-out"
      ledger={{ bills: d.bills, payments: d.payments, extras: d.extras, settlements: d.settlement ? [d.settlement] : [] }}
    />
  );
}
