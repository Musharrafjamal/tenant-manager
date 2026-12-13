import { describe, expect, it } from "vitest";
import { addMonths, allocate, billAmount, buildCharges, rentDueDates, summarize, toPaise, formatINR, todayIST } from "./money";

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
