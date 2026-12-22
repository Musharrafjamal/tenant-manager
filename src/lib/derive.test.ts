import { describe, expect, it } from "vitest";
import { overview, roomDetail, tenantDetail, type Dataset } from "./derive";

const room = (id: string, floor: number, position: number, kind: "room" | "shop" = "room") => ({
  id, name: id, kind, floor, position, note: null, archived: false, created_at: "2026-12-01T00:00:00Z",
});

const ds: Dataset = {
  userId: "u1",
  fetchedAt: 0,
  rooms: [room("101", 1, 1), room("102", 1, 2), room("G1", 0, 1), room("Shop 1", 0, 1, "shop")],
  tenants: [
    { id: "t1", name: "Ravi", phone: null, move_in_date: "2026-11-01", move_out_date: null, monthly_rent: 6000, advance_amount: 10000, note: null, share_token: "x".repeat(48), created_at: "" },
  ],
  tenancies: [
    { id: "s1", tenant_id: "t1", room_id: "101", start_date: "2026-11-01", end_date: null },
    { id: "s2", tenant_id: "t1", room_id: "102", start_date: "2026-11-01", end_date: null },
  ],
  bills: [
    { id: "b1", tenant_id: "t1", room_id: "101", bill_month: "2026-11-01", previous_reading: 0, current_reading: 10, rate_per_unit: 8, units: 10, amount: 80, photo_path: "u1/p.jpg", note: null, created_at: "" },
    { id: "b2", tenant_id: "t1", room_id: "102", bill_month: "2026-11-01", previous_reading: 5, current_reading: 25, rate_per_unit: 8, units: 20, amount: 160, photo_path: null, note: null, created_at: "" },
  ],
  payments: [{ id: "p1", tenant_id: "t1", amount: 6000, paid_on: "2026-11-02", method: "upi", note: null, created_at: "" }],
  documents: [],
  photoUrls: { "u1/p.jpg": "https://signed/p" },
  docUrls: {},
};

describe("derive", () => {
  it("counts a two-room tenant's combined rent once", () => {
    const o = overview(ds, "2026-12-05");
    // Rent Nov 1 + Dec 1 = 12,000; bills 240; paid 6,000.
    expect(o.totalDues).toBe(624000);
    expect(o.occupied).toBe(2);
    expect(o.freeRooms.map((r) => r.id)).toEqual(["Shop 1", "G1"]);
  });
  it("gives one meter per room to the bill form, with the last reading", () => {
    const d = tenantDetail(ds, "t1", "2026-12-05")!;
    expect(d.tenant.hints.meters).toEqual([
      { roomId: "101", roomName: "101", lastReading: 10 },
      { roomId: "102", roomName: "102", lastReading: 25 },
    ]);
    expect(d.tenant.hints.lastMethod).toBe("upi");
    expect(d.bills.find((b) => b.id === "b1")?.photoUrl).toBe("https://signed/p");
    expect(d.bills.map((b) => b.room_name)).toEqual(["101", "102"]);
  });
  it("shows a room's current tenant and nothing for a missing id", () => {
    expect(roomDetail(ds, "102", "2026-12-05")?.current?.tenant.name).toBe("Ravi");
    expect(roomDetail(ds, "nope", "2026-12-05")).toBeNull();
  });
});

describe("trash", () => {
  it("hides deleted rows everywhere and lists them in Trash", async () => {
    const { live, trash, overview } = await import("./derive");
    const ds = {
      userId: "u", fetchedAt: 0, photoUrls: {}, docUrls: {}, documents: [], tenancies: [],
      rooms: [],
      tenants: [
        { id: "t1", name: "Asha", phone: null, move_in_date: "2026-12-01", move_out_date: null, monthly_rent: 5000, advance_amount: 0, note: null, share_token: "x", created_at: "" },
        { id: "t2", name: "Ravi", phone: null, move_in_date: "2026-12-01", move_out_date: null, monthly_rent: 4000, advance_amount: 0, note: null, share_token: "y", created_at: "", deleted_at: "2026-12-20T10:00:00Z" },
      ],
      bills: [],
      payments: [
        { id: "p1", tenant_id: "t1", amount: 5000, paid_on: "2026-12-02", method: "cash" as const, note: null, created_at: "", deleted_at: "2026-12-21T10:00:00Z" },
        { id: "p2", tenant_id: "t2", amount: 100, paid_on: "2026-12-02", method: "cash" as const, note: null, created_at: "", deleted_at: "2026-12-21T09:00:00Z" },
      ],
    };
    expect(live(ds).tenants.map((t) => t.name)).toEqual(["Asha"]);
    expect(overview(ds, "2026-12-22").tenants[0].summary.dues).toBe(500000);
    // Ravi's payment comes back with Ravi, so it isn't listed on its own.
    expect(trash(ds).map((i) => [i.kind, i.id])).toEqual([["payment", "p1"], ["tenant", "t2"]]);
  });
});
