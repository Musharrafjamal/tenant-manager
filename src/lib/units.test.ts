import { describe, expect, it } from "vitest";
import { ALL_SLOTS, compareUnits, isValidSlot, slotLabel, unitName } from "./units";

describe("units", () => {
  it("has 3 rooms and 2 shops on the ground floor and 4 rooms above", () => {
    expect(ALL_SLOTS).toHaveLength(13);
    expect(ALL_SLOTS.filter((s) => s.floor === 0 && s.kind === "room")).toHaveLength(3);
    expect(ALL_SLOTS.filter((s) => s.kind === "shop")).toHaveLength(2);
    expect(ALL_SLOTS.filter((s) => s.floor === 2)).toHaveLength(4);
  });
  it("names units like door plates", () => {
    expect(unitName({ floor: 0, kind: "room", position: 2 })).toBe("G2");
    expect(unitName({ floor: 1, kind: "room", position: 3 })).toBe("103");
    expect(unitName({ floor: 2, kind: "room", position: 4 })).toBe("204");
    expect(unitName({ floor: 0, kind: "shop", position: 1 })).toBe("Shop 1");
    expect(slotLabel({ kind: "room", position: 1 })).toBe("1st room");
  });
  it("rejects slots that don't exist", () => {
    expect(isValidSlot({ floor: 0, kind: "room", position: 4 })).toBe(false);
    expect(isValidSlot({ floor: 1, kind: "shop", position: 1 })).toBe(false);
    expect(isValidSlot({ floor: 2, kind: "room", position: 4 })).toBe(true);
  });
  it("orders by floor, shops first, then position, unplaced last", () => {
    const list = [
      { floor: 1, kind: "room", position: 1, name: "101" },
      { floor: null, kind: "room", position: null, name: "Old" },
      { floor: 0, kind: "room", position: 1, name: "G1" },
      { floor: 0, kind: "shop", position: 2, name: "Shop 2" },
    ].sort(compareUnits);
    expect(list.map((u) => u.name)).toEqual(["Shop 2", "G1", "101", "Old"]);
  });
});
