import { describe, expect, it } from "vitest";
import { addMonths, allocate, billAmount, buildCharges, rentDueDates, settle, summarize, toPaise, formatINR, todayIST } from "./money";

const tenant = (over: Partial<Parameters<typeof summarize>[0]> = {}) => ({
  move_in_date: "2026-01-15",
  move_out_date: null,
  monthly_rent: 5000,
  advance_amount: 10000,
  ...over,
});

describe("toPaise", () => {
  it("handles numbers, strings and empties", () => {
    expect(toPaise(12.34)).toBe(1234);
    expect(toPaise("5000.00")).toBe(500000);
    expect(toPaise(0.1 + 0.2)).toBe(30);
    expect(toPaise(null)).toBe(0);
    expect(toPaise("abc")).toBe(0);
  });
});

describe("billAmount", () => {
  it("multiplies units by rate", () => {
    expect(billAmount(1200, 1350, 8)).toBe(120000); // 150 units x ₹8 = ₹1,200
  });
  it("handles decimal readings and rates without drift", () => {
    expect(billAmount("100.5", "200.7", "7.5")).toBe(75150); // 100.2 x 7.5 = 751.50
    expect(billAmount(0, 33.33, 3.33)).toBe(11099); // 110.9889 -> 110.99
  });
  it("is zero for a reading that went backwards or a bad rate", () => {
    expect(billAmount(500, 400, 8)).toBe(0);
    expect(billAmount(100, 200, -1)).toBe(0);
  });
});

describe("addMonths", () => {
  it("keeps the day and clamps short months", () => {
    expect(addMonths("2026-01-15", 1)).toBe("2026-02-15");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2026-01-31", 2)).toBe("2026-03-31");
    expect(addMonths("2026-11-10", 3)).toBe("2027-02-10");
  });
});

describe("rentDueDates", () => {
  it("charges the first month on move-in day", () => {
    expect(rentDueDates("2026-01-15", "2026-01-15")).toEqual(["2026-01-15"]);
  });
  it("adds a month on each anniversary", () => {
    expect(rentDueDates("2026-01-15", "2026-03-14")).toEqual(["2026-01-15", "2026-02-15"]);
    expect(rentDueDates("2026-01-15", "2026-03-15")).toEqual(["2026-01-15", "2026-02-15", "2026-03-15"]);
  });
  it("is empty before move-in", () => {
    expect(rentDueDates("2026-01-15", "2026-01-01")).toEqual([]);
  });
});

describe("buildCharges", () => {
  it("stops rent at move-out and does not start a month on the move-out day", () => {
    const charges = buildCharges(tenant({ move_out_date: "2026-03-15" }), [], "2026-06-01");
    expect(charges.map((c) => c.date)).toEqual(["2026-01-15", "2026-02-15"]);
  });
  it("charges a started month in full before move-out", () => {
    const charges = buildCharges(tenant({ move_out_date: "2026-03-20" }), [], "2026-06-01");
    expect(charges.map((c) => c.date)).toEqual(["2026-01-15", "2026-02-15", "2026-03-15"]);
  });
  it("still charges the first month when someone moves out on move-in day", () => {
    const charges = buildCharges(tenant({ move_out_date: "2026-01-15" }), [], "2026-06-01");
    expect(charges).toHaveLength(1);
  });
  it("skips rent when it is zero and orders bills with rent", () => {
    const charges = buildCharges(
      tenant({ monthly_rent: 0 }),
      [{ id: "b1", bill_month: "2026-02-01", previous_reading: 0, current_reading: 10, rate_per_unit: 10 }],
      "2026-03-01",
    );
    expect(charges).toHaveLength(1);
    expect(charges[0].kind).toBe("electricity");
    expect(charges[0].amount).toBe(10000);
  });
  it("prefers the stored bill amount from the database", () => {
    const [c] = buildCharges(
      tenant({ monthly_rent: 0 }),
      [{ id: "b1", bill_month: "2026-02-01", previous_reading: 0, current_reading: 10, rate_per_unit: 10, amount: "99.50" }],
      "2026-03-01",
    );
    expect(c.amount).toBe(9950);
  });
});

describe("allocate", () => {
  const charges = [
    { key: "a", kind: "rent" as const, date: "2026-01-15", label: "", amount: 500000 },
    { key: "b", kind: "electricity" as const, date: "2026-02-01", label: "", amount: 120000 },
    { key: "c", kind: "rent" as const, date: "2026-02-15", label: "", amount: 500000 },
  ];
  it("pays the oldest charge first", () => {
    const out = allocate(charges, 600000);
    expect(out.map((c) => [c.status, c.paid])).toEqual([
      ["paid", 500000],
      ["partial", 100000],
      ["due", 0],
    ]);
  });
  it("marks everything paid when there is more than enough", () => {
    expect(allocate(charges, 2000000).every((c) => c.status === "paid")).toBe(true);
  });
});

describe("summarize", () => {
  const bills = [{ id: "b1", bill_month: "2026-02-01", previous_reading: 1200, current_reading: 1350, rate_per_unit: 8 }];

  it("computes dues from rent, bills and payments", () => {
    // Rent Jan 15, Feb 15, Mar 15 = 15,000; bill 1,200 -> 16,200 charged; 12,000 paid.
    const s = summarize(tenant(), bills, [
      { id: "p1", amount: 5000, paid_on: "2026-01-15", method: "cash" },
      { id: "p2", amount: "7000", paid_on: "2026-02-20", method: "upi" },
    ], "2026-03-20");
    expect(s.totalCharged).toBe(1620000);
    expect(s.totalPaid).toBe(1200000);
    expect(s.dues).toBe(420000);
    expect(s.credit).toBe(0);
    expect(s.advanceBalance).toBe(1000000);
    expect(s.charges.map((c) => c.status)).toEqual(["paid", "paid", "paid", "partial"]);
  });

  it("takes an advance adjustment off both the dues and the advance", () => {
    const s = summarize(tenant(), [], [{ id: "p1", amount: 4000, paid_on: "2026-01-20", method: "advance" }], "2026-01-20");
    expect(s.dues).toBe(100000);
    expect(s.advanceUsed).toBe(400000);
    expect(s.advanceBalance).toBe(600000);
  });

  it("shows overpayment as credit, not negative dues", () => {
    const s = summarize(tenant(), [], [{ id: "p1", amount: 6000, paid_on: "2026-01-15", method: "cash" }], "2026-01-20");
    expect(s.dues).toBe(0);
    expect(s.credit).toBe(100000);
  });

  it("never shows a negative advance balance", () => {
    const s = summarize(tenant({ advance_amount: 1000 }), [], [{ id: "p1", amount: 3000, paid_on: "2026-01-20", method: "advance" }], "2026-01-20");
    expect(s.advanceBalance).toBe(0);
  });

  it("charges nothing for a future move-in", () => {
    const s = summarize(tenant({ move_in_date: "2026-05-01" }), [], [], "2026-04-01");
    expect(s.totalCharged).toBe(0);
  });
});

describe("formatting and dates", () => {
  it("formats rupees the Indian way", () => {
    expect(formatINR(12345600)).toBe("₹1,23,456");
    expect(formatINR(75150)).toBe("₹751.50");
  });
  it("gives today's date in India", () => {
    // 2026-12-12 20:00 UTC is already Dec 13 in India.
    expect(todayIST(new Date("2026-12-12T20:00:00Z"))).toBe("2026-12-13");
  });
});

describe("several meters", () => {
  it("labels each meter's charge with its room when given", () => {
    const charges = buildCharges(
      { move_in_date: "2026-01-15", move_out_date: null, monthly_rent: 0, advance_amount: 0 },
      [
        { id: "a", bill_month: "2026-02-01", previous_reading: 0, current_reading: 10, rate_per_unit: 8, room_name: "101" },
        { id: "b", bill_month: "2026-02-01", previous_reading: 5, current_reading: 25, rate_per_unit: 8, room_name: "102" },
      ],
      "2026-03-01",
    );
    expect(charges.map((c) => c.label)).toEqual(["Electricity for Feb 2026, 101", "Electricity for Feb 2026, 102"]);
    expect(charges.reduce((s, c) => s + c.amount, 0)).toBe(24000);
  });
});

describe("monthly statement and carry-forward", () => {
  const pay = (id: string, amount: number, paid_on: string, method = "upi") => ({ id, amount, paid_on, method });
  const bill = (id: string, month: string, amount: number) => ({
    id, bill_month: month, previous_reading: 0, current_reading: 0, rate_per_unit: 0, amount,
  });
  const t = tenant({ move_in_date: "2026-09-05", monthly_rent: 5000, advance_amount: 10000 });

  it("carries an unpaid balance forward, month to month", () => {
    const s = summarize(t, [bill("b1", "2026-09-30", 400)], [pay("p1", 3000, "2026-09-06")], "2026-11-20");
    const months = s.months.map((m) => [m.month, m.opening / 100, m.charged / 100, m.received / 100, m.closing / 100]);
    expect(months).toEqual([
      ["2026-09-01", 0, 5400, 3000, 2400],
      ["2026-10-01", 2400, 5000, 0, 7400],
      ["2026-11-01", 7400, 5000, 0, 12400],
    ]);
    expect(s.dues).toBe(1240000);
  });

  it("each month opens with the last month's closing, and the last closing is what is owed", () => {
    const s = summarize(
      t,
      [bill("b1", "2026-09-30", 450.5), bill("b2", "2026-10-31", 612.25)],
      [pay("p1", 2500, "2026-09-10"), pay("p2", 9000, "2026-10-20"), pay("p3", 1, "2026-12-01")],
      "2026-12-22",
    );
    for (let i = 1; i < s.months.length; i++) expect(s.months[i].opening).toBe(s.months[i - 1].closing);
    expect(s.months.at(-1)!.closing).toBe(s.dues - s.credit);
  });

  it("a part payment clears the oldest month first and leaves the newer month due", () => {
    const s = summarize(t, [], [pay("p1", 7000, "2026-10-10")], "2026-10-15");
    const [sep, oct] = s.months;
    expect(sep.status).toBe("paid");
    expect(sep.pending).toBe(0);
    expect(oct.status).toBe("partial");
    expect(oct.pending).toBe(300000);
    expect(s.dues).toBe(300000);
  });

  it("several months behind: every month stays due until a payment reaches it", () => {
    const s = summarize(t, [], [], "2026-12-22");
    expect(s.months.map((m) => m.status)).toEqual(["due", "due", "due", "due"]);
    expect(s.dues).toBe(2000000);
    const after = summarize(t, [], [pay("p1", 12000, "2026-12-22")], "2026-12-22");
    expect(after.months.map((m) => m.status)).toEqual(["paid", "paid", "partial", "due"]);
    expect(after.dues).toBe(800000);
  });

  it("paying more than is owed keeps the extra as credit, used by the next month", () => {
    const s = summarize(t, [], [pay("p1", 8000, "2026-09-05")], "2026-09-20");
    expect(s.dues).toBe(0);
    expect(s.credit).toBe(300000);
    expect(s.months.at(-1)!.closing).toBe(-300000);
    const next = summarize(t, [], [pay("p1", 8000, "2026-09-05")], "2026-10-10");
    expect(next.months[1].opening).toBe(-300000);
    expect(next.months[1].status).toBe("partial");
    expect(next.dues).toBe(200000);
  });

  it("rent paid out of the advance clears dues and lowers the advance left", () => {
    const s = summarize(t, [], [pay("p1", 5000, "2026-10-05", "advance")], "2026-10-05");
    expect(s.dues).toBe(500000);
    expect(s.advanceBalance).toBe(500000);
    expect(s.months[0].status).toBe("paid");
  });

  it("a month with only a payment still shows, so the carry-forward has no gaps", () => {
    const moved = tenant({ move_in_date: "2026-09-05", move_out_date: "2026-10-05", monthly_rent: 5000 });
    const s = summarize(moved, [], [pay("p1", 2000, "2026-12-01")], "2026-12-22");
    expect(s.months.map((m) => m.month)).toEqual(["2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01"]);
    expect(s.months[2]).toMatchObject({ status: null, opening: 500000, closing: 500000 });
    expect(s.months[3].closing).toBe(300000);
  });
});

describe("previewPayment", () => {
  it("names what a new payment clears, oldest first, and the credit left over", async () => {
    const { previewPayment } = await import("./money");
    const s = summarize(tenant({ move_in_date: "2026-09-05", monthly_rent: 5000 }), [], [pay2("p1", 2000)], "2026-10-10");
    const p = previewPayment(s.charges, 900000);
    expect(p.lines.map((l) => [l.label, l.amount / 100, l.clears])).toEqual([
      ["Rent for Sept 2026", 3000, true],
      ["Rent for Oct 2026", 5000, true],
    ]);
    expect(p.credit).toBe(100000);
    expect(previewPayment(s.charges, 100000).lines).toEqual([
      { key: "rent:2026-09-05", label: "Rent for Sept 2026", amount: 100000, clears: false },
    ]);
  });
});

function pay2(id: string, amount: number) {
  return { id, amount, paid_on: "2026-09-05", method: "cash" };
}

describe("dues from before the app, deductions and settling up", () => {
  const t = tenant({ move_in_date: "2025-03-10", monthly_rent: 5000, advance_amount: 10000 });

  it("counts rent only from the start date, with older dues entered as one charge first", () => {
    const s = summarize(
      { ...t, ledger_start: "2026-12-01" },
      [],
      [],
      "2026-12-22",
      [{ id: "x1", kind: "past_dues", amount: 7500, charged_on: "2026-11-30", note: null }],
    );
    expect(s.charges.map((c) => [c.label, c.amount / 100])).toEqual([
      ["Dues from before the app", 7500],
      ["Rent for Dec 2026", 5000],
    ]);
    expect(s.dues).toBe(1250000);
    expect(s.months.map((m) => m.month)).toEqual(["2026-11-01", "2026-12-01"]);
  });

  it("a payment clears dues from before the app before this month's rent", () => {
    const s = summarize({ ...t, ledger_start: "2026-12-01" }, [], [{ id: "p", amount: 8000, paid_on: "2026-12-12", method: "cash" }], "2026-12-22", [
      { id: "x1", kind: "past_dues", amount: 7500, charged_on: "2026-11-30" },
    ]);
    expect(s.charges.map((c) => c.status)).toEqual(["paid", "partial"]);
  });

  it("nets the advance against dues and deductions: refund owed", () => {
    const moved = { ...t, move_in_date: "2026-10-10", move_out_date: "2026-12-05" };
    const s = summarize(moved, [], [{ id: "p", amount: 10000, paid_on: "2026-11-10", method: "upi" }], "2026-12-22", [
      { id: "d1", kind: "damage", amount: 1500, charged_on: "2026-12-05", note: "Broken tap" },
    ]);
    // Rent Oct 10 + Nov 10 = 10,000, paid 10,000; damage 1,500 owed.
    expect(s.dues).toBe(150000);
    expect(settle(s)).toMatchObject({ dues: 150000, held: 1000000, used: 150000, refund: 850000, collect: 0 });
  });

  it("nets the advance against dues: balance still to collect", () => {
    const moved = { ...t, move_in_date: "2026-09-10", move_out_date: "2026-12-05" };
    const s = summarize(moved, [], [], "2026-12-22");
    expect(s.dues).toBe(1500000);
    expect(settle(s)).toMatchObject({ used: 1000000, refund: 0, collect: 500000 });
  });

  it("after settling, the refund lowers the advance left to zero", () => {
    const s = summarize(t, [], [{ id: "a", amount: 1500, paid_on: "2026-12-05", method: "advance" }], "2026-12-22", [], [
      { refund_amount: 8500, refund_paid_on: null },
    ]);
    expect(s.advanceBalance).toBe(0);
    expect(s.refundPending).toBe(850000);
  });
});
