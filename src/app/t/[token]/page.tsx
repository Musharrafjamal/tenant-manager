import type { Metadata } from "next";
import { getPortal } from "@/lib/portal";
import { formatDate, formatINR, formatMonthLong, toPaise } from "@/lib/money";
import { PortalTabs } from "./portal-tabs";

export const metadata: Metadata = {
  title: "Your rent",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function TenantPortal(props: PageProps<"/t/[token]">) {
  const { token } = await props.params;
  const data = await getPortal(token);

  if (data.status !== "ok") {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6">
        <h1 className="text-[26px] font-semibold tracking-[-0.03em]">This link doesn&apos;t work</h1>
        <p className="mt-3 text-[16px] leading-relaxed text-ink-soft">
          {data.status === "not-configured"
            ? "The app isn't fully set up yet. Please try again later."
            : "It may have been replaced with a new one. Ask your landlord to send you the latest link."}
        </p>
      </main>
    );
  }

  const { tenant, summary, roomNames, bills, payments, asOf, settlement } = data;
  // The latest month's bill: one line per meter, shown as one total.
  const latestMonth = bills[0]?.bill_month ?? null;
  const latest = latestMonth ? bills.filter((b) => b.bill_month === latestMonth) : [];
  const latestTotal = latest.reduce((s, b) => s + toPaise(b.amount), 0);
  const latestCharges = latest.map((b) => summary.charges.find((c) => c.billId === b.id)).filter((c) => c !== undefined);
  const latestLeft = latestCharges.reduce((s, c) => s + (c.amount - c.paid), 0);
  const latestStatus = latestCharges.length === 0 ? null : latestLeft === 0 ? "paid" : latestCharges.some((c) => c.paid > 0) ? "partial" : "due";

  return (
    <main className="mx-auto min-h-dvh w-full max-w-md px-4 pb-16 pt-safe">
      <header className="pt-10">
        <p className="text-[15px] text-ink-soft">{roomNames.length ? roomNames.join(" and ") : tenant.move_out_date ? `Moved out ${formatDate(tenant.move_out_date)}` : "Tenant"}</p>
        <h1 className="mt-1 text-[32px] font-semibold leading-[1.05] tracking-[-0.035em]">{tenant.name}</h1>
      </header>

      <section className="mt-6 rounded-[22px] bg-surface p-5" aria-label="Balance">
        <p className="text-[13px] text-muted">
          {summary.dues > 0 ? "To pay" : summary.credit > 0 ? "Paid ahead" : "Balance"}, as of {formatDate(asOf)}
        </p>
        <p className={`figures mt-1 text-[44px] font-semibold leading-none tracking-[-0.045em] ${summary.dues > 0 ? "text-due" : "text-paid"}`}>
          {summary.dues > 0 ? formatINR(summary.dues) : summary.credit > 0 ? formatINR(summary.credit) : "All paid"}
        </p>
        <dl className="mt-5 grid grid-cols-2 gap-y-3 border-t border-line pt-4 text-[14px]">
          <dt className="text-muted">Rent</dt>
          <dd className="figures text-right font-medium">{formatINR(toPaise(tenant.monthly_rent))} a month</dd>
          <dt className="text-muted">Advance with landlord</dt>
          <dd className="figures text-right font-medium">{formatINR(summary.advanceBalance)}</dd>
          <dt className="text-muted">Paid so far</dt>
          <dd className="figures text-right font-medium">{formatINR(summary.totalPaid)}</dd>
          <dt className="text-muted">Living here since</dt>
          <dd className="text-right font-medium">{formatDate(tenant.move_in_date)}</dd>
          {settlement && toPaise(settlement.refund_amount) > 0 ? (
            <>
              <dt className="text-muted">Advance refund</dt>
              <dd className="figures text-right font-medium">
                {formatINR(toPaise(settlement.refund_amount))}
                <span className="block text-[12px] font-normal text-muted">
                  {settlement.refund_paid_on ? `Given ${formatDate(settlement.refund_paid_on)}` : "Not given yet"}
                </span>
              </dd>
            </>
          ) : null}
        </dl>
      </section>

      {latestMonth ? (
        <section className="mt-3 rounded-[22px] bg-surface p-5" aria-label="Latest electricity bill">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[13px] text-muted">Latest electricity bill</p>
              <p className="mt-1 text-[17px] font-semibold tracking-[-0.01em]">{formatMonthLong(latestMonth)}</p>
            </div>
            <p className="figures text-[22px] font-semibold tracking-[-0.02em]">{formatINR(latestTotal)}</p>
          </div>
          <div className="mt-2 space-y-1">
            {latest.map((b) => (
              <p key={b.id} className="figures text-[14px] text-ink-soft">
                {b.room_name ? `${b.room_name}: ` : "Meter "}
                {Number(b.previous_reading)} to {Number(b.current_reading)}, {Number(b.units)} units at ₹{Number(b.rate_per_unit)} a unit
              </p>
            ))}
          </div>
          {latestStatus ? (
            <p className={`mt-2 text-[14px] font-medium ${latestStatus === "paid" ? "text-paid" : latestStatus === "partial" ? "text-partial" : "text-due"}`}>
              {latestStatus === "paid" ? "Paid" : latestStatus === "partial" ? `Part paid, ${formatINR(latestLeft)} left` : "Not paid yet"}
            </p>
          ) : null}
          {latest.some((b) => b.photoUrl) ? (
            <div className={`mt-4 grid gap-2 ${latest.filter((b) => b.photoUrl).length > 1 ? "grid-cols-2" : ""}`}>
              {latest
                .filter((b) => b.photoUrl)
                .map((b) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={b.id} src={b.photoUrl!} alt={`Meter photo${b.room_name ? ` for ${b.room_name}` : ""}`} className="max-h-72 w-full rounded-2xl object-cover" />
                ))}
            </div>
          ) : null}
        </section>
      ) : null}

      <PortalTabs charges={summary.charges} months={summary.months} bills={bills} payments={payments} />

      <p className="mt-10 px-1 text-center text-[13px] text-muted">
        This page is only for you. If something looks wrong, please talk to your landlord.
      </p>
    </main>
  );
}
