"use client";

import { AnimatePresence, motion } from "motion/react";
import { useCallback, useState } from "react";
import { BillSheet, PaymentSheet } from "@/components/forms";
import type { Charge } from "@/lib/money";
import { Sheet } from "@/components/sheet";
import { cx } from "@/components/ui";
import { formatINR } from "@/lib/money";
import type { EntryHints } from "@/lib/types";

export type QuickTenant = {
  id: string;
  name: string;
  room: string | null;
  dues: number;
  advanceLeft: number;
  rent: number;
  charges: Charge[];
  hints: EntryHints;
};

type Kind = "pay" | "bill";

/**
 * Record a payment or a bill straight from the home screen:
 * tap the kind, tap the tenant, and the form opens already filled in.
 */
export function QuickEntry({ tenants }: { tenants: QuickTenant[] }) {
  const [kind, setKind] = useState<Kind | null>(null);
  const [picked, setPicked] = useState<QuickTenant | null>(null);
  const closeAll = useCallback(() => {
    setPicked(null);
    setKind(null);
  }, []);

  if (tenants.length === 0) return null;

  const start = (k: Kind) => {
    if (tenants.length === 1) {
      setKind(k);
      setPicked(tenants[0]);
    } else setKind(k);
  };

  const ordered =
    kind === "pay" ? [...tenants].sort((a, b) => b.dues - a.dues || a.name.localeCompare(b.name)) : tenants;

  return (
    <>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <QuickButton onClick={() => start("pay")} label="Record payment" icon="pay" primary />
        <QuickButton onClick={() => start("bill")} label="Add bill" icon="bill" />
      </div>

      <Sheet open={kind !== null && picked === null} onClose={closeAll} title={kind === "pay" ? "Who paid?" : "Bill for whom?"}>
        <ul className="-mx-2 pb-6">
          <AnimatePresence initial={false}>
            {ordered.map((t) => (
              <motion.li key={t.id} layout>
                <button
                  onClick={() => setPicked(t)}
                  className="flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left active:bg-paper"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[16px] font-medium">{t.name}</span>
                    <span className="block text-[13px] text-muted">{t.room ?? "No room"}</span>
                  </span>
                  {kind === "pay" ? (
                    t.dues > 0 ? (
                      <span className="figures text-[15px] font-semibold text-due">{formatINR(t.dues)}</span>
                    ) : (
                      <span className="text-[14px] text-paid">Paid</span>
                    )
                  ) : t.hints.meters.length > 1 ? (
                    <span className="text-[13px] text-muted">{t.hints.meters.length} meters</span>
                  ) : t.hints.meters[0]?.lastReading !== undefined ? (
                    <span className="figures text-[13px] text-muted">Last {t.hints.meters[0].lastReading}</span>
                  ) : null}
                </button>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      </Sheet>

      {picked && kind === "pay" ? (
        <PaymentSheet
          key={`pay-${picked.id}`}
          open
          onClose={closeAll}
          tenantId={picked.id}
          tenantName={picked.name}
          suggested={picked.dues}
          charges={picked.charges}
          advanceLeft={picked.advanceLeft}
          monthlyRent={picked.rent}
          lastMethod={picked.hints.lastMethod}
        />
      ) : null}
      {picked && kind === "bill" ? (
        <BillSheet
          key={`bill-${picked.id}`}
          open
          onClose={closeAll}
          tenantId={picked.id}
          tenantName={picked.name}
          hints={picked.hints}
        />
      ) : null}
    </>
  );
}

function QuickButton({ onClick, label, icon, primary }: { onClick: () => void; label: string; icon: "pay" | "bill"; primary?: boolean }) {
  return (
    <motion.button
      whileTap={{ scale: 0.97 }}
      transition={{ type: "spring", stiffness: 500, damping: 30 }}
      onClick={onClick}
      className={cx(
        "flex h-12 items-center justify-center gap-2 rounded-2xl text-[15px] font-medium",
        primary ? "bg-neel text-white" : "bg-surface text-ink",
      )}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
        {icon === "pay" ? (
          <>
            <path d="M7 5h10M7 9h10M9.5 5c3 0 4.5 2 4.5 4s-1.5 4-4.5 4H7l7 6" strokeLinecap="round" strokeLinejoin="round" />
          </>
        ) : (
          <path d="M13 3 5 13h6l-1 8 8-10h-6z" strokeLinejoin="round" />
        )}
      </svg>
      {label}
    </motion.button>
  );
}
