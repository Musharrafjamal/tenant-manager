"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useOptimistic, useState, useTransition } from "react";
import { addUnits } from "@/app/actions";
import { refreshData } from "@/lib/store";
import { RoomSheet } from "@/components/forms";
import { buzz, useToast } from "@/components/toast";
import { cx } from "@/components/ui";
import { formatINR } from "@/lib/money";
import { ALL_SLOTS, FLOORS, slotKey, unitName, type Slot, type UnitKind } from "@/lib/units";
import type { Room } from "@/lib/types";

export type Tile = {
  id: string;
  name: string;
  kind: UnitKind;
  floor: number | null;
  position: number | null;
  tenantName: string | null;
  /** Other rooms the same tenant holds, e.g. "also 102". */
  alsoRooms: string[];
  dues: number;
  credit: number;
  room: Room;
};

/** Splits "Shop 1" into a small word and a big number, so the number reads like a door plate. */
function plate(name: string) {
  const m = name.match(/^(?:(.*\S)\s+)?(\d[\w-]*)$/);
  if (m && (m[1] ?? "").length <= 8) return { lead: m[1] ?? "", main: m[2] };
  return { lead: "", main: name };
}

export function RoomsGrid({ rooms }: { rooms: Tile[] }) {
  const toast = useToast();
  const [editing, setEditing] = useState<Room | null>(null);
  const [adding, setAdding] = useState(false);
  const [, startTransition] = useTransition();
  // Spots added this moment show straight away, before the server answers.
  const [pendingKeys, addPending] = useOptimistic<string[], string[]>([], (cur, keys) => [...cur, ...keys]);

  const taken: Slot[] = rooms
    .filter((r) => r.floor !== null && r.position !== null)
    .map((r) => ({ floor: r.floor!, kind: r.kind, position: r.position! }));
  const takenKeys = new Set([...taken.map(slotKey), ...pendingKeys]);
  const missing = ALL_SLOTS.filter((s) => !takenKeys.has(slotKey(s)));
  const unplaced = rooms.filter((r) => r.floor === null || r.position === null);

  const add = (slots: Slot[]) => {
    startTransition(async () => {
      addPending(slots.map(slotKey));
      const r = await addUnits(slots);
      if (r.ok) await refreshData();
      if (r.ok) {
        buzz();
        toast.show(slots.length === 1 ? `${unitName(slots[0])} added` : `${slots.length} rooms and shops added`, "success");
      } else toast.show(r.error, "error", 6000);
    });
  };

  return (
    <>
      {missing.length > 1 ? (
        <div className="mt-6 flex items-center justify-between gap-3 rounded-[22px] bg-neel-soft px-5 py-4">
          <p className="text-[14px] leading-snug text-ink-soft">
            {missing.length} spots in the building have no room yet.
          </p>
          <button onClick={() => add(missing)} className="h-10 shrink-0 rounded-full bg-neel px-4 text-[14px] font-medium text-white">
            Add all
          </button>
        </div>
      ) : null}

      {FLOORS.map(({ floor, label }) => {
        const slots = ALL_SLOTS.filter((s) => s.floor === floor);
        return (
          <section key={floor} className="mt-7">
            <h2 className="mb-3 px-1 text-[15px] font-semibold text-ink-soft">{label}</h2>
            <ul className="grid grid-cols-2 gap-3">
              {slots.map((s) => {
                const r = rooms.find((x) => x.floor === s.floor && x.kind === s.kind && x.position === s.position);
                return (
                  <li key={slotKey(s)}>
                    <AnimatePresence mode="popLayout" initial={false}>
                      {r ? (
                        <UnitTile key="tile" r={r} />
                      ) : pendingKeys.includes(slotKey(s)) ? (
                        <motion.div
                          key="pending"
                          initial={{ opacity: 0.4, scale: 0.96 }}
                          animate={{ opacity: 1, scale: 1 }}
                          className="flex aspect-[5/4] flex-col justify-between rounded-[22px] bg-surface p-4"
                        >
                          <span className="figures text-[34px] font-semibold leading-none tracking-[-0.05em]">{unitName(s)}</span>
                          <span className="text-[13px] text-muted">Adding…</span>
                        </motion.div>
                      ) : (
                        <motion.button
                          key="ghost"
                          whileTap={{ scale: 0.97 }}
                          onClick={() => add([s])}
                          className="flex aspect-[5/4] w-full flex-col justify-between rounded-[22px] border border-dashed border-line-strong p-4 text-left text-muted"
                          aria-label={`Add ${unitName(s)}`}
                        >
                          <span className="figures text-[34px] font-semibold leading-none tracking-[-0.05em] opacity-40">{unitName(s)}</span>
                          <span className="text-[13px]">Tap to add</span>
                        </motion.button>
                      )}
                    </AnimatePresence>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {unplaced.length ? (
        <section className="mt-7">
          <div className="mb-3 flex items-end justify-between px-1">
            <h2 className="text-[15px] font-semibold text-ink-soft">Not on a floor yet</h2>
            <span className="text-[13px] text-muted">Tap Edit to place</span>
          </div>
          <ul className="grid grid-cols-2 gap-3">
            {unplaced.map((r) => (
              <li key={r.id} className="relative">
                <UnitTile r={r} />
                <button
                  onClick={() => setEditing(r.room)}
                  className="absolute right-3 top-3 h-8 rounded-full bg-paper px-3 text-[13px] font-medium text-neel"
                >
                  Edit
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <button onClick={() => setAdding(true)} className="mt-6 w-full py-3 text-center text-[14px] font-medium text-neel">
        Add a room by floor
      </button>

      <RoomSheet key={`${editing?.id ?? "new"}-${taken.length}`} open={adding || Boolean(editing)} onClose={() => { setAdding(false); setEditing(null); }} room={editing ?? undefined} taken={taken} />
    </>
  );
}

function UnitTile({ r }: { r: Tile }) {
  const p = plate(r.name);
  const tone = !r.tenantName ? "empty" : r.dues > 0 ? "due" : "clear";
  return (
    <motion.div whileTap={{ scale: 0.97 }} transition={{ type: "spring", stiffness: 500, damping: 30 }} initial={false}>
      <Link
        href={`/rooms/${r.id}`}
        className={cx(
          "flex aspect-[5/4] flex-col justify-between rounded-[22px] p-4",
          tone === "empty" ? "bg-surface/60 ring-1 ring-inset ring-line-strong" : "bg-surface",
        )}
      >
        <div className="flex items-baseline gap-1.5">
          {p.lead ? <span className="text-[13px] text-muted">{p.lead}</span> : null}
          <span className="figures text-[34px] font-semibold leading-none tracking-[-0.05em]">{p.main}</span>
        </div>
        <div className="min-w-0">
          <p className={cx("truncate text-[15px] font-medium", tone === "empty" && "text-muted")}>
            {r.tenantName ?? "Empty"}
            {r.alsoRooms.length ? <span className="font-normal text-muted"> + {r.alsoRooms.join(", ")}</span> : null}
          </p>
          {tone === "empty" ? (
            <p className="text-[13px] text-muted">Tap to let</p>
          ) : tone === "due" ? (
            <p className="figures text-[14px] font-semibold text-due">{formatINR(r.dues)} due</p>
          ) : (
            <p className="text-[14px] font-medium text-paid">{r.credit > 0 ? `${formatINR(r.credit)} ahead` : "All paid"}</p>
          )}
        </div>
      </Link>
    </motion.div>
  );
}
