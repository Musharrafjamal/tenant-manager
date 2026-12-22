"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { BillsList, MonthsList, PaymentsList, Segments, type BillWithPhoto } from "@/components/ledger";
import type { Charge, MonthRow } from "@/lib/money";
import type { Payment } from "@/lib/types";

export function PortalTabs({ charges, months, bills, payments }: { charges: Charge[]; months: MonthRow[]; bills: BillWithPhoto[]; payments: Payment[] }) {
  const [tab, setTab] = useState<"months" | "bills" | "payments">("months");
  return (
    <div className="mt-8">
      <Segments
        id="portal-tabs"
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
          <motion.div key={tab} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.18 }}>
            {tab === "months" ? <MonthsList months={months} /> : null}
            {tab === "bills" ? <BillsList bills={bills} statusFor={(id) => charges.find((c) => c.billId === id)} /> : null}
            {tab === "payments" ? <PaymentsList payments={payments} /> : null}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
