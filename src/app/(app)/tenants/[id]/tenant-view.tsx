"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useState, useTransition } from "react";
import { useOrigin } from "@/components/use-client";
import { useRouter } from "next/navigation";
import { refreshData } from "@/lib/store";
import { deleteBill, deleteCharge, deletePayment, deleteTenant, regenerateLink } from "@/app/actions";
import { AssignRoomSheet, BillSheet, PaymentSheet, ReleaseRoomSheet, TenantSheet } from "@/components/forms";
import { ChargeSheet, OpeningSheet, SettleSheet, SettlementCard, type Ledger } from "@/components/settle";
import { BillsList, MonthsList, PaymentsList, Segments, type BillWithPhoto } from "@/components/ledger";
import { DocumentsSection, type DocWithUrl } from "@/components/documents";
import { BackLink, Button, ErrorText, Section } from "@/components/ui";
import { EXTRA_LABEL, formatDate, formatINR, toPaise, type Summary } from "@/lib/money";
import type { EntryHints, ExtraCharge, Payment, Room, Settlement, Tenancy, Tenant } from "@/lib/types";

type Props = {
  tenant: Tenant;
  rooms: Room[];
  summary: Summary;
  bills: BillWithPhoto[];
  payments: Payment[];
  stays: (Tenancy & { room: Room | null })[];
  freeRooms: Room[];
  hints: EntryHints;
  docs: DocWithUrl[];
  extras: ExtraCharge[];
  settlement: Settlement | null;
  ledger: Ledger;
};

type SheetName = "edit" | "bill" | "pay" | "add-room" | "shift" | "free" | "moveout" | "settle" | "opening" | "charge";

export function TenantView({ tenant, rooms, summary, bills, payments, stays, freeRooms, hints, docs, extras, settlement, ledger }: Props) {
  const [freeing, setFreeing] = useState<Room | null>(null);
  const router = useRouter();
  const [sheet, setSheetRaw] = useState<SheetName | null>(null);
  // Each opening gets a fresh form, so amounts and readings are refilled from the latest data.
  const [openCount, setOpenCount] = useState(0);
  const setSheet = useCallback((name: SheetName | null) => {
    if (name) setOpenCount((n) => n + 1);
    setSheetRaw(name);
  }, []);
  const [tab, setTab] = useState<"months" | "bills" | "payments">("months");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const close = useCallback(() => setSheet(null), [setSheet]);
  const movedOut = Boolean(tenant.move_out_date);

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, question: string) => {
    if (!confirm(question)) return;
    setError(null);
    start(async () => {
      const r = await fn();
      if (!r.ok) setError(r.error ?? "That didn't work.");
      else await refreshData();
    });
  };

  const chargeFor = (billId: string) => summary.charges.find((c) => c.billId === billId);
  const pastDues = extras.find((x) => x.kind === "past_dues") ?? null;
  const otherCharges = extras.filter((x) => x.kind !== "past_dues");

  return (
    <>
      <div className="flex items-center justify-between pt-4">
        <BackLink href="/tenants" label="Tenants" />
        <button onClick={() => setSheet("edit")} className="h-10 rounded-full px-3 text-[15px] font-medium text-neel">
          Edit
        </button>
      </div>

      <header className="mt-4">
        <h1 className="text-[32px] font-semibold leading-[1.05] tracking-[-0.035em]">{tenant.name}</h1>
        <p className="mt-2 text-[15px] text-ink-soft">
          {rooms.length ? (
            rooms.map((r, i) => (
              <span key={r.id}>
                {i > 0 ? (i === rooms.length - 1 ? " and " : ", ") : null}
                <Link href={`/rooms/${r.id}`} className="font-medium text-ink underline decoration-line-strong underline-offset-4">
                  {r.name}
                </Link>
              </span>
            ))
          ) : movedOut ? (
            `Moved out ${formatDate(tenant.move_out_date)}`
          ) : (
            "No room yet"
          )}
          {rooms.length ? `, since ${formatDate(tenant.move_in_date)}` : ""}
        </p>
        {tenant.phone ? (
          <a href={`tel:${tenant.phone.replace(/\s+/g, "")}`} className="mt-1 inline-block text-[15px] font-medium text-neel">
            Call {tenant.phone}
          </a>
        ) : null}
      </header>

      <div className="mt-6 rounded-[22px] bg-surface p-5">
        <p className="text-[13px] text-muted">{summary.dues > 0 ? "Owes you" : summary.credit > 0 ? "Paid ahead" : "Balance"}</p>
        <motion.p
          key={summary.dues - summary.credit}
          initial={{ opacity: 0.4, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          className={`figures mt-1 text-[44px] font-semibold leading-none tracking-[-0.045em] ${summary.dues > 0 ? "text-due" : "text-paid"}`}
        >
          {summary.dues > 0 ? formatINR(summary.dues) : summary.credit > 0 ? formatINR(summary.credit) : "All paid"}
        </motion.p>
        <dl className="mt-5 grid grid-cols-2 gap-y-3 border-t border-line pt-4 text-[14px]">
          <dt className="text-muted">Rent</dt>
          <dd className="figures text-right font-medium">{formatINR(toPaise(tenant.monthly_rent))} a month</dd>
          <dt className="text-muted">Advance</dt>
          <dd className="figures text-right font-medium">
            {formatINR(summary.advancePaid)}
            {summary.advanceUsed > 0 ? <span className="font-normal text-muted">, {formatINR(summary.advanceBalance)} left</span> : null}
          </dd>
          <dt className="text-muted">Paid so far</dt>
          <dd className="figures text-right font-medium">{formatINR(summary.totalPaid)}</dd>
          {tenant.ledger_start ? (
            <>
              <dt className="text-muted">Rent counted from</dt>
              <dd className="text-right font-medium">{formatDate(tenant.ledger_start)}</dd>
            </>
          ) : null}
        </dl>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <Button onClick={() => setSheet("pay")}>Record payment</Button>
          <Button variant="quiet" onClick={() => setSheet("bill")}>
            Add bill
          </Button>
        </div>
        <div className="mt-3 flex justify-center gap-5 text-[14px] font-medium text-neel">
          <button onClick={() => setSheet("opening")}>{pastDues ? "Edit dues from before" : "Dues from before the app"}</button>
          <button onClick={() => setSheet("charge")}>Add a charge</button>
        </div>
      </div>

      {settlement ? (
        <SettlementCard settlement={settlement} duesNow={summary.dues} tenantName={tenant.name} />
      ) : movedOut ? (
        <div className="mt-6 rounded-[22px] bg-surface p-5">
          <p className="text-[15px] text-ink-soft">
            {tenant.name.split(" ")[0]} moved out on {formatDate(tenant.move_out_date)}. Set the advance of{" "}
            <span className="figures font-medium text-ink">{formatINR(summary.advanceBalance)}</span> against what they owe.
          </p>
          <Button className="mt-4 w-full" onClick={() => setSheet("settle")}>
            Settle the advance
          </Button>
        </div>
      ) : null}

      <ShareCard token={tenant.share_token} name={tenant.name} onRegenerate={() =>
        run(() => regenerateLink(tenant.id), "Make a new link? The link you shared before will stop working.")
      } />

      <div className="mt-8">
        <Segments
          id="tenant-ledger"
          value={tab}
          onChange={setTab}
          options={[
            { value: "months", label: "Months" },
            { value: "bills", label: "Electricity" },
            { value: "payments", label: "Payments" },
          ]}
        />
        <div className="mt-3">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={tab}
              initial={{ opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -12 }}
              transition={{ duration: 0.18 }}
            >
              {tab === "months" ? <MonthsList months={summary.months} /> : null}
              {tab === "bills" ? (
                <BillsList
                  bills={bills}
                  statusFor={chargeFor}
                  onDelete={(id) => run(() => deleteBill(id), "Move this bill to Trash? You can restore it from there.")}
                />
              ) : null}
              {tab === "payments" ? (
                <PaymentsList payments={payments} onDelete={(id) => run(() => deletePayment(id), "Move this payment to Trash? You can restore it from there.")} />
              ) : null}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      {otherCharges.length ? (
        <Section title="Other charges">
          <ul className="divide-y divide-line overflow-hidden rounded-[22px] bg-surface">
            {otherCharges.map((x) => (
              <li key={x.id} className="flex items-center justify-between gap-3 px-5 py-4">
                <div className="min-w-0">
                  <span className="block truncate text-[15px] font-medium">
                    {EXTRA_LABEL[x.kind]}
                    {x.note ? `: ${x.note}` : ""}
                  </span>
                  <span className="block text-[13px] text-muted">{formatDate(x.charged_on)}</span>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="figures text-[15px] font-semibold">{formatINR(toPaise(x.amount))}</span>
                  <button onClick={() => run(() => deleteCharge(x.id), "Move this charge to Trash?")} className="text-[13px] text-muted">
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <DocumentsSection tenantId={tenant.id} tenantName={tenant.name} docs={docs} />

      {stays.length ? (
        <Section title="Rooms">
          <ul className="divide-y divide-line overflow-hidden rounded-[22px] bg-surface">
            {stays.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 px-5 py-4">
                <div className="min-w-0">
                  <span className="block text-[15px] font-medium">{s.room?.name ?? "Removed room"}</span>
                  <span className="block text-[13px] text-muted">
                    {formatDate(s.start_date)} to {s.end_date ? formatDate(s.end_date) : "now"}
                  </span>
                </div>
                {!s.end_date && rooms.length > 1 && s.room ? (
                  <button
                    onClick={() => {
                      setFreeing(s.room);
                      setSheet("free");
                    }}
                    className="h-9 shrink-0 rounded-full bg-paper px-3.5 text-[13px] font-medium text-ink-soft"
                  >
                    Free
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <div className="mt-8 space-y-2">
        <ErrorText>{error}</ErrorText>
        {!movedOut ? (
          <div className="grid grid-cols-2 gap-2">
            <Button variant="quiet" onClick={() => setSheet("add-room")}>
              {rooms.length ? "Add a room" : "Give a room"}
            </Button>
            {rooms.length ? (
              <Button variant="quiet" onClick={() => setSheet("shift")}>
                Shift room
              </Button>
            ) : null}
            <Button variant="quiet" className={rooms.length ? "col-span-2" : ""} onClick={() => setSheet("moveout")}>
              Move out
            </Button>
          </div>
        ) : (
          <p className="px-1 text-[14px] text-muted">
            If {tenant.name.split(" ")[0]} comes back later, add them again as a new tenant so the gap isn&apos;t charged.
          </p>
        )}
        <button
          disabled={pending}
          onClick={() =>
            run(async () => {
              const r = await deleteTenant(tenant.id);
              if (r.ok) router.push("/tenants");
              return r;
            }, `Move ${tenant.name} to Trash with their bills and payments? Their rooms become free. You can restore them from Trash.`)
          }
          className="block w-full py-3 text-center text-[15px] font-medium text-due"
        >
          Delete tenant
        </button>
      </div>

      <TenantSheet open={sheet === "edit"} onClose={close} tenant={tenant} />
      <BillSheet
        key={`bill-${openCount}`}
        open={sheet === "bill"}
        onClose={close}
        tenantId={tenant.id}
        hints={hints}
      />
      <PaymentSheet
        key={`pay-${openCount}`}
        open={sheet === "pay"}
        onClose={close}
        tenantId={tenant.id}
        suggested={summary.dues}
        charges={summary.charges}
        advanceLeft={summary.advanceBalance}
        monthlyRent={toPaise(tenant.monthly_rent)}
        lastMethod={hints.lastMethod}
      />
      <AssignRoomSheet key={`add-${openCount}`} open={sheet === "add-room"} onClose={close} tenantId={tenant.id} rooms={freeRooms} currentRooms={rooms} mode="add" />
      <AssignRoomSheet key={`shift-${openCount}`} open={sheet === "shift"} onClose={close} tenantId={tenant.id} rooms={freeRooms} currentRooms={rooms} mode="shift" />
      <ReleaseRoomSheet open={sheet === "free"} onClose={close} tenantId={tenant.id} room={freeing} />
      <SettleSheet key={`out-${openCount}`} open={sheet === "moveout"} onClose={close} tenant={tenant} ledger={ledger} roomCount={rooms.length} mode="move-out" />
      <SettleSheet key={`settle-${openCount}`} open={sheet === "settle"} onClose={close} tenant={tenant} ledger={ledger} mode="settle" />
      <OpeningSheet key={`open-${openCount}`} open={sheet === "opening"} onClose={close} tenant={tenant} current={pastDues} />
      <ChargeSheet key={`charge-${openCount}`} open={sheet === "charge"} onClose={close} tenantId={tenant.id} />
    </>
  );
}

function ShareCard({ token, name, onRegenerate }: { token: string; name: string; onRegenerate: () => void }) {
  const origin = useOrigin();
  const url = origin ? `${origin}/t/${token}` : "";
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      prompt("Copy this link", url);
    }
  };
  const share = async () => {
    const text = `Hi ${name.split(" ")[0]}, here is your page with your rent, electricity bills and payments: ${url}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: "Your rent page", text });
        return;
      } catch {
        return;
      }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank");
  };

  return (
    <div className="mt-3 rounded-[22px] bg-neel-soft p-5">
      <p className="text-[15px] font-semibold text-neel">Their private page</p>
      <p className="mt-1 text-[14px] leading-relaxed text-ink-soft">
        Anyone with this link can see {name.split(" ")[0]}&apos;s rent, bills and payments. They can&apos;t change anything.
      </p>
      <div className="mt-4 flex gap-2">
        <Button className="flex-1" onClick={share}>
          Send link
        </Button>
        <Button variant="quiet" className="flex-1" onClick={copy}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.span key={copied ? "y" : "n"} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
              {copied ? "Copied" : "Copy link"}
            </motion.span>
          </AnimatePresence>
        </Button>
      </div>
      <div className="mt-3 flex items-center justify-between gap-3">
        <a href={url || "#"} target="_blank" rel="noreferrer" className="text-[14px] font-medium text-neel">
          Preview page
        </a>
        <button onClick={onRegenerate} className="text-[14px] text-ink-soft">
          Make a new link
        </button>
      </div>
    </div>
  );
}
