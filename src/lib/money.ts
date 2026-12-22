/**
 * Money logic for the tenant ledger. Pure functions, no I/O, so they are easy to test.
 *
 * All maths happens in paise (integer) to avoid floating point drift.
 * Dates are ISO strings "YYYY-MM-DD" and are treated as calendar dates (no time zone).
 *
 * Rules (see docs/design.md):
 * - Rent is charged once per month, on the move-in "anniversary" day
 *   (move in on the 15th, rent is due on the 15th of every month).
 *   A month that has started is charged in full, also the last month before move-out.
 * - Each electricity bill is one charge: (current - previous reading) x rate.
 * - Payments are applied to the oldest charge first (FIFO), which gives each month a
 *   paid / partly paid / due status.
 * - A payment with method "advance" is paid out of the tenant's advance, so it
 *   lowers the advance balance as well as the dues.
 */

export type ISODate = string;

export type TenantMoney = {
  move_in_date: ISODate;
  move_out_date: ISODate | null;
  monthly_rent: number | string;
  advance_amount: number | string;
  /** When set, the app counts rent from this date; older dues are entered as one extra charge. */
  ledger_start?: ISODate | null;
};

export type ExtraKind = "past_dues" | "damage" | "cleaning" | "other";

/** A one-off charge: dues from before the app, or a move-out deduction such as damage. */
export type ExtraMoney = {
  id: string;
  kind: ExtraKind;
  amount: number | string;
  charged_on: ISODate;
  note?: string | null;
};

export type SettlementMoney = {
  refund_amount: number | string;
  refund_paid_on?: ISODate | null;
};

export const EXTRA_LABEL: Record<ExtraKind, string> = {
  past_dues: "Dues from before the app",
  damage: "Damage",
  cleaning: "Cleaning",
  other: "Other charge",
};

export type BillMoney = {
  id: string;
  bill_month: ISODate;
  previous_reading: number | string;
  current_reading: number | string;
  rate_per_unit: number | string;
  amount?: number | string | null;
  /** Shown in the label when a tenant has more than one meter. */
  room_name?: string | null;
};

export type PaymentMoney = {
  id: string;
  amount: number | string;
  paid_on: ISODate;
  method: string;
};

export type ChargeStatus = "paid" | "partial" | "due";

export type Charge = {
  key: string;
  kind: "rent" | "electricity" | "extra";
  /** Date the charge becomes due; used for ordering. */
  date: ISODate;
  label: string;
  amount: number; // paise
  paid: number; // paise
  status: ChargeStatus;
  billId?: string;
  extraId?: string;
};

export type Summary = {
  totalCharged: number; // paise
  totalPaid: number; // paise
  dues: number; // paise, never negative
  credit: number; // paise paid beyond all charges, never negative
  advancePaid: number; // paise
  advanceUsed: number; // paise
  advanceRefunded: number; // paise given back, or owed back, at move-out
  refundPending: number; // paise of that refund not handed over yet
  advanceBalance: number; // paise, never negative
  charges: Charge[]; // oldest first
  months: MonthRow[]; // oldest first
};

/**
 * One calendar month of a tenant's account. The balance carries forward:
 * each month's closing balance is the next month's opening balance.
 * Positive balances are owed by the tenant, negative ones are credit.
 */
export type MonthRow = {
  month: ISODate; // first day of the month, "YYYY-MM-01"
  opening: number; // paise carried in from earlier months
  charges: Charge[]; // charges that fell due this month, with their oldest-first status
  charged: number; // paise
  received: number; // paise paid during this month
  closing: number; // opening + charged - received, carried to the next month
  /** Paise of this month's own charges that are still unpaid today. */
  pending: number;
  status: ChargeStatus | null; // null when nothing was charged this month
};

export const toPaise = (value: number | string | null | undefined): number => {
  if (value === null || value === undefined || value === "") return 0;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
};

export const fromPaise = (paise: number): number => paise / 100;

/** Electricity bill amount in paise: units x rate, rounded to the paisa. */
export function billAmount(previous: number | string, current: number | string, rate: number | string): number {
  const units = Number(current) - Number(previous);
  if (!Number.isFinite(units) || units < 0) return 0;
  const r = Number(rate);
  if (!Number.isFinite(r) || r < 0) return 0;
  // Work in hundredths of a unit and hundredths of a rupee, then round once.
  return Math.round(Math.round(units * 100) * Math.round(r * 100) / 100);
}

export function billUnits(previous: number | string, current: number | string): number {
  const units = Number(current) - Number(previous);
  return Number.isFinite(units) ? Math.round(units * 100) / 100 : 0;
}

// ---------------------------------------------------------------- dates

const parse = (iso: ISODate) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return { y, m, d };
};

const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

const fmt = (y: number, m: number, d: number) =>
  `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** Adds n months to a date, keeping the original day where the month allows (Jan 31 + 1 = Feb 28/29). */
export function addMonths(iso: ISODate, n: number): ISODate {
  const { y, m, d } = parse(iso);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return fmt(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

/** Today's date in India, as YYYY-MM-DD. */
export function todayIST(now: Date = new Date()): ISODate {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export const monthLabel = (iso: ISODate) => {
  const { y, m } = parse(iso);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });
};

// ---------------------------------------------------------------- charges

/** The dates rent fell due, from move-in up to and including `until`. */
export function rentDueDates(moveIn: ISODate, until: ISODate): ISODate[] {
  const out: ISODate[] = [];
  if (until < moveIn) return out;
  for (let i = 0; i < 1200; i++) {
    const due = addMonths(moveIn, i);
    if (due > until) break;
    out.push(due);
  }
  return out;
}

export function buildCharges(
  tenant: TenantMoney,
  bills: BillMoney[],
  asOf: ISODate,
  extras: ExtraMoney[] = [],
): Omit<Charge, "paid" | "status">[] {
  const rent = toPaise(tenant.monthly_rent);
  const until = tenant.move_out_date && tenant.move_out_date < asOf ? tenant.move_out_date : asOf;
  const charges: Omit<Charge, "paid" | "status">[] = [];

  // A move-out on the exact anniversary day does not start a new month.
  const start = tenant.ledger_start ?? null;
  const dues = rentDueDates(tenant.move_in_date, until)
    .filter((d, i) => i === 0 || !tenant.move_out_date || d < tenant.move_out_date)
    .filter((d) => !start || d >= start);
  if (rent > 0) {
    for (const date of dues) {
      charges.push({ key: `rent:${date}`, kind: "rent", date, label: `Rent for ${monthLabel(date)}`, amount: rent });
    }
  }

  for (const b of bills) {
    const amount = b.amount !== undefined && b.amount !== null && b.amount !== ""
      ? toPaise(b.amount)
      : billAmount(b.previous_reading, b.current_reading, b.rate_per_unit);
    charges.push({
      key: `bill:${b.id}`,
      kind: "electricity",
      date: b.bill_month,
      label: `Electricity for ${monthLabel(b.bill_month)}${b.room_name ? `, ${b.room_name}` : ""}`,
      amount,
      billId: b.id,
    });
  }

  for (const x of extras) {
    const amount = toPaise(x.amount);
    if (amount <= 0) continue;
    charges.push({
      key: `extra:${x.id}`,
      kind: "extra",
      date: x.charged_on,
      label: `${EXTRA_LABEL[x.kind] ?? "Other charge"}${x.note ? `: ${x.note}` : ""}`,
      amount,
      extraId: x.id,
    });
  }

  // Oldest first; on the same date dues from before come first, then rent, then electricity.
  const order = (c: { kind: Charge["kind"] }) => (c.kind === "extra" ? 0 : c.kind === "rent" ? 1 : 2);
  return charges.sort((a, b) => (a.date === b.date ? order(a) - order(b) : a.date < b.date ? -1 : 1));
}

/** Applies the total paid to charges, oldest first. */
export function allocate(charges: Omit<Charge, "paid" | "status">[], totalPaid: number): Charge[] {
  let left = totalPaid;
  return charges.map((c) => {
    const paid = Math.max(0, Math.min(c.amount, left));
    left -= paid;
    const status: ChargeStatus = paid >= c.amount ? "paid" : paid > 0 ? "partial" : "due";
    return { ...c, paid, status };
  });
}

export function summarize(
  tenant: TenantMoney,
  bills: BillMoney[],
  payments: PaymentMoney[],
  asOf: ISODate = todayIST(),
  extras: ExtraMoney[] = [],
  settlements: SettlementMoney[] = [],
): Summary {
  const base = buildCharges(tenant, bills, asOf, extras);
  const totalCharged = base.reduce((s, c) => s + c.amount, 0);
  const totalPaid = payments.reduce((s, p) => s + toPaise(p.amount), 0);
  const advancePaid = toPaise(tenant.advance_amount);
  const advanceUsed = payments.filter((p) => p.method === "advance").reduce((s, p) => s + toPaise(p.amount), 0);
  const advanceRefunded = settlements.reduce((s, x) => s + toPaise(x.refund_amount), 0);
  const refundPending = settlements.filter((x) => !x.refund_paid_on).reduce((s, x) => s + toPaise(x.refund_amount), 0);
  const summary: Summary = {
    totalCharged,
    totalPaid,
    dues: Math.max(0, totalCharged - totalPaid),
    credit: Math.max(0, totalPaid - totalCharged),
    advancePaid,
    advanceUsed,
    advanceRefunded,
    refundPending,
    advanceBalance: Math.max(0, advancePaid - advanceUsed - advanceRefunded),
    charges: allocate(base, totalPaid),
    months: [],
  };
  summary.months = monthlyStatement(summary.charges, payments, asOf);
  return summary;
}

const monthStart = (iso: ISODate) => `${iso.slice(0, 7)}-01`;

/** Groups charges and payments by calendar month, with the balance carried forward month to month. */
export function monthlyStatement(charges: Charge[], payments: PaymentMoney[], asOf: ISODate): MonthRow[] {
  const dates = [...charges.map((c) => c.date), ...payments.map((p) => p.paid_on)];
  if (!dates.length) return [];
  const first = monthStart(dates.reduce((a, b) => (a < b ? a : b)));
  const lastDate = [asOf, ...dates].reduce((a, b) => (a > b ? a : b));
  const last = monthStart(lastDate);
  const rows: MonthRow[] = [];
  let balance = 0;
  for (let m = first, i = 0; m <= last && i < 1200; m = addMonths(m, 1), i++) {
    const prefix = m.slice(0, 7);
    const own = charges.filter((c) => c.date.startsWith(prefix));
    const charged = own.reduce((s, c) => s + c.amount, 0);
    const received = payments.filter((p) => p.paid_on.startsWith(prefix)).reduce((s, p) => s + toPaise(p.amount), 0);
    const pending = own.reduce((s, c) => s + (c.amount - c.paid), 0);
    const status: ChargeStatus | null = !own.length
      ? null
      : own.every((c) => c.status === "paid")
        ? "paid"
        : own.every((c) => c.status === "due")
          ? "due"
          : "partial";
    const opening = balance;
    balance = opening + charged - received;
    rows.push({ month: m, opening, charges: own, charged, received, closing: balance, pending, status });
  }
  return rows;
}

/**
 * Settling up at move-out: the advance left is set against everything owed
 * (rent, electricity, dues from before and deductions). The rest is refunded, or still to collect.
 */
export function settle(summary: Pick<Summary, "dues" | "credit" | "advanceBalance">) {
  const held = summary.advanceBalance;
  const used = Math.min(summary.dues, held);
  return {
    dues: summary.dues,
    held,
    used,
    // Rent paid beyond what was charged; shown so it can be given back too.
    creditBack: summary.credit,
    refund: held - used,
    collect: summary.dues - used,
  };
}

export type AllocationLine = { key: string; label: string; amount: number; clears: boolean };

/**
 * What a new payment would pay off, oldest unpaid charge first.
 * Anything left over is returned as credit.
 */
export function previewPayment(charges: Charge[], amount: number): { lines: AllocationLine[]; credit: number } {
  let left = Math.max(0, Math.round(amount));
  const lines: AllocationLine[] = [];
  for (const c of charges) {
    if (left <= 0) break;
    const open = c.amount - c.paid;
    if (open <= 0) continue;
    const take = Math.min(open, left);
    left -= take;
    lines.push({ key: c.key, label: c.label, amount: take, clears: take >= open });
  }
  return { lines, credit: left };
}

const inrWhole = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const inrPaise = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** ₹1,23,456 style formatting from paise; shows paise only when there are some. */
export const formatINR = (paise: number) =>
  (paise % 100 === 0 ? inrWhole : inrPaise).format(fromPaise(paise));

/** "13 Dec 2026" */
export function formatDate(iso: ISODate | null | undefined): string {
  if (!iso) return "";
  const { y, m, d } = parse(iso);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** "December 2026" */
export function formatMonthLong(iso: ISODate): string {
  const { y, m } = parse(iso);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
}
