"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { formatDate, formatINR, formatMonthLong, toPaise, type Charge } from "@/lib/money";
import { METHOD_LABEL, type Bill, type Payment } from "@/lib/types";
import { StatusPill, cx } from "./ui";

export type BillWithPhoto = Bill & { photoUrl: string | null };

/** Segmented control with a sliding pill. */
export function Segments<T extends string>({
  value,
  onChange,
  options,
  id,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  id: string;
}) {
  return (
    <div className="flex rounded-full bg-line/70 p-1" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx("relative h-9 flex-1 rounded-full text-[14px] font-medium", value === o.value ? "text-ink" : "text-ink-soft")}
        >
          {value === o.value ? (
            <motion.span layoutId={id} className="absolute inset-0 rounded-full bg-surface shadow-sm" transition={{ type: "spring", stiffness: 500, damping: 38 }} />
          ) : null}
          <span className="relative">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export function List({ children }: { children: ReactNode }) {
  return <ul className="divide-y divide-line overflow-hidden rounded-[22px] bg-surface">{children}</ul>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-[22px] bg-surface px-5 py-6 text-[15px] text-muted">{children}</p>;
}

/** Month-by-month charges, newest first, each with paid / part paid / due. */
export function MonthsList({ charges }: { charges: Charge[] }) {
  if (!charges.length) return <Empty>Nothing has been charged yet.</Empty>;
  return (
    <List>
      {[...charges].reverse().map((c) => (
        <li key={c.key} className="flex items-center justify-between gap-3 px-5 py-4">
          <div className="min-w-0">
            <p className="truncate text-[15px] font-medium">{c.label}</p>
            <p className="text-[13px] text-muted">
              {c.kind === "rent" ? `Due ${formatDate(c.date)}` : "Electricity"}
              {c.status === "partial" ? `, ${formatINR(c.amount - c.paid)} left` : ""}
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <span className="figures text-[15px] font-semibold">{formatINR(c.amount)}</span>
            <StatusPill status={c.status} />
          </div>
        </li>
      ))}
    </List>
  );
}

export function BillsList({
  bills,
  statusFor,
  onDelete,
}: {
  bills: BillWithPhoto[];
  statusFor: (id: string) => Charge | undefined;
  onDelete?: (id: string) => void;
}) {
  const [photo, setPhoto] = useState<{ url: string; label: string } | null>(null);
  if (!bills.length) return <Empty>No electricity bills yet.</Empty>;
  return (
    <>
      <List>
        {bills.map((b) => {
          const charge = statusFor(b.id);
          return (
            <li key={b.id} className="px-5 py-4">
              <div className="flex items-start gap-4">
                {b.photoUrl ? (
                  <button
                    onClick={() => setPhoto({ url: b.photoUrl!, label: formatMonthLong(b.bill_month) })}
                    className="size-14 shrink-0 overflow-hidden rounded-xl bg-paper"
                    aria-label={`Open the meter photo for ${formatMonthLong(b.bill_month)}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={b.photoUrl} alt="" className="h-full w-full object-cover" />
                  </button>
                ) : (
                  <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-paper text-muted" aria-hidden>
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                      <path d="M13 3 5 13h6l-1 8 8-10h-6z" strokeLinejoin="round" />
                    </svg>
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[15px] font-medium">{formatMonthLong(b.bill_month)}</p>
                    <span className="figures text-[15px] font-semibold">{formatINR(toPaise(b.amount))}</span>
                  </div>
                  <p className="figures mt-0.5 text-[13px] text-muted">
                    {Number(b.previous_reading)} to {Number(b.current_reading)}, {Number(b.units)} units at ₹{Number(b.rate_per_unit)}
                  </p>
                  <div className="mt-2 flex items-center justify-between">
                    {charge ? <StatusPill status={charge.status} /> : <span />}
                    {onDelete ? (
                      <button onClick={() => onDelete(b.id)} className="text-[13px] text-muted">
                        Delete
                      </button>
                    ) : null}
                  </div>
                  {b.note ? <p className="mt-2 text-[13px] text-ink-soft">{b.note}</p> : null}
                </div>
              </div>
            </li>
          );
        })}
      </List>
      <PhotoViewer photo={photo} onClose={() => setPhoto(null)} />
    </>
  );
}

function PhotoViewer({ photo, onClose }: { photo: { url: string; label: string } | null; onClose: () => void }) {
  if (typeof document === "undefined") return null;
  return createPortal(
    <AnimatePresence>
      {photo ? (
        <motion.div
          className="fixed inset-0 z-50 flex flex-col bg-[#0e100d]/95"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <div className="flex items-center justify-between px-5 pt-safe text-white">
            <p className="py-4 text-[15px] font-medium">Meter, {photo.label}</p>
            <button className="h-10 px-2 text-[15px]" onClick={onClose}>
              Close
            </button>
          </div>
          <motion.img
            src={photo.url}
            alt={`Meter photo for ${photo.label}`}
            className="m-auto max-h-[80dvh] w-full object-contain"
            initial={{ scale: 0.94 }}
            animate={{ scale: 1 }}
            exit={{ scale: 0.94 }}
            transition={{ type: "spring", stiffness: 300, damping: 30 }}
          />
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}

export function PaymentsList({ payments, onDelete }: { payments: Payment[]; onDelete?: (id: string) => void }) {
  if (!payments.length) return <Empty>No payments yet.</Empty>;
  return (
    <List>
      {payments.map((p) => (
        <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-4">
          <div className="min-w-0">
            <p className="text-[15px] font-medium">{formatDate(p.paid_on)}</p>
            <p className="truncate text-[13px] text-muted">
              {METHOD_LABEL[p.method]}
              {p.note ? `, ${p.note}` : ""}
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <span className="figures text-[15px] font-semibold text-paid">{formatINR(toPaise(p.amount))}</span>
            {onDelete ? (
              <button onClick={() => onDelete(p.id)} className="text-[13px] text-muted">
                Delete
              </button>
            ) : null}
          </div>
        </li>
      ))}
    </List>
  );
}
