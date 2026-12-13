/**
 * The building: ground floor has 3 rooms and 2 shops, first and second floors have 4 rooms each.
 * A "unit" is a room or a shop at a slot (floor + kind + position).
 */

export type UnitKind = "room" | "shop";
export type Slot = { floor: number; kind: UnitKind; position: number };

export const FLOORS = [
  { floor: 0, label: "Ground floor", short: "Ground" },
  { floor: 1, label: "First floor", short: "First" },
  { floor: 2, label: "Second floor", short: "Second" },
] as const;

/** How many of each kind fit on each floor. */
export const CAPACITY: Record<number, Partial<Record<UnitKind, number>>> = {
  0: { room: 3, shop: 2 },
  1: { room: 4 },
  2: { room: 4 },
};

export const ALL_SLOTS: Slot[] = FLOORS.flatMap(({ floor }) =>
  (["shop", "room"] as UnitKind[]).flatMap((kind) =>
    Array.from({ length: CAPACITY[floor][kind] ?? 0 }, (_, i) => ({ floor, kind, position: i + 1 })),
  ),
);

const ORDINAL = ["", "1st", "2nd", "3rd", "4th"];

/** The name shown on the tile: G1–G3 on the ground floor, 101–104, 201–204, Shop 1–2. */
export function unitName({ floor, kind, position }: Slot): string {
  if (kind === "shop") return `Shop ${position}`;
  if (floor === 0) return `G${position}`;
  return `${floor}0${position}`;
}

/** The label in the picker: "1st room", "Shop 2". */
export function slotLabel({ kind, position }: Pick<Slot, "kind" | "position">): string {
  return kind === "shop" ? `Shop ${position}` : `${ORDINAL[position]} room`;
}

export function floorLabel(floor: number | null | undefined): string {
  return FLOORS.find((f) => f.floor === floor)?.label ?? "Other";
}

export const isValidSlot = (s: Slot) =>
  Number.isInteger(s.floor) && s.position >= 1 && s.position <= (CAPACITY[s.floor]?.[s.kind] ?? 0);

export const slotKey = (s: Slot) => `${s.floor}:${s.kind}:${s.position}`;

type Placed = { floor: number | null; kind: string; position: number | null; name: string };

/** Ground floor first, shops before rooms, then by position; unplaced units last by name. */
export function compareUnits(a: Placed, b: Placed): number {
  const fa = a.floor ?? 99;
  const fb = b.floor ?? 99;
  if (fa !== fb) return fa - fb;
  if (a.kind !== b.kind) return a.kind === "shop" ? -1 : 1;
  if ((a.position ?? 99) !== (b.position ?? 99)) return (a.position ?? 99) - (b.position ?? 99);
  return a.name.localeCompare(b.name, "en", { numeric: true });
}
