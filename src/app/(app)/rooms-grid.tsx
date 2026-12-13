"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { useState } from "react";
import { RoomSheet } from "@/components/forms";
import { formatINR } from "@/lib/money";
import { cx } from "@/components/ui";

type Tile = { id: string; name: string; tenantName: string | null; dues: number; credit: number };

/** Splits "Room 101" into a small word and a big number, so the number reads like a door plate. */
function plate(name: string) {
  const m = name.match(/^(?:(.*\S)\s+)?(\d[\w-]*)$/);
  if (m && (m[1] ?? "").length <= 8) return { lead: m[1] ?? "", main: m[2] };
  return { lead: "", main: name };
}

export function RoomsGrid({ rooms }: { rooms: Tile[] }) {
  const [adding, setAdding] = useState(false);

  if (rooms.length === 0) {
    return (
      <div className="mt-10 rounded-[22px] bg-surface px-6 py-10 text-center">
        <p className="text-[18px] font-semibold tracking-[-0.02em]">Add your first room</p>
        <p className="mx-auto mt-2 max-w-[260px] text-[15px] leading-relaxed text-ink-soft">
          Start with the rooms you let out. You can put a tenant in each one after.
        </p>
        <button
          onClick={() => setAdding(true)}
          className="mt-6 h-12 rounded-full bg-neel px-6 text-[15px] font-medium text-white"
        >
          Add a room
        </button>
        <RoomSheet open={adding} onClose={() => setAdding(false)} />
      </div>
    );
  }

  return (
    <>
      <ul className="mt-6 grid grid-cols-2 gap-3">
        {rooms.map((r) => {
          const p = plate(r.name);
          const tone = !r.tenantName ? "empty" : r.dues > 0 ? "due" : "clear";
          return (
            <li key={r.id}>
              <motion.div whileTap={{ scale: 0.97 }} transition={{ type: "spring", stiffness: 500, damping: 30 }}>
                <Link
                  href={`/rooms/${r.id}`}
                  prefetch
                  className={cx(
                    "flex aspect-[4/5] flex-col justify-between rounded-[22px] p-4",
                    tone === "empty" ? "bg-transparent ring-1 ring-inset ring-line-strong" : "bg-surface",
                  )}
                >
                  <div>
                    {p.lead ? <span className="block text-[13px] text-muted">{p.lead}</span> : null}
                    <span className="figures block break-words text-[40px] font-semibold leading-[0.95] tracking-[-0.05em]">
                      {p.main}
                    </span>
                  </div>
                  <div>
                    <p className={cx("truncate text-[15px] font-medium", tone === "empty" && "text-muted")}>
                      {r.tenantName ?? "Empty"}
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
            </li>
          );
        })}
        <li>
          <motion.button
            whileTap={{ scale: 0.97 }}
            onClick={() => setAdding(true)}
            className="flex aspect-[4/5] w-full flex-col items-center justify-center gap-2 rounded-[22px] border border-dashed border-line-strong text-[15px] font-medium text-ink-soft"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
              <path d="M12 5v14M5 12h14" strokeLinecap="round" />
            </svg>
            Add room
          </motion.button>
        </li>
      </ul>
      <RoomSheet open={adding} onClose={() => setAdding(false)} />
    </>
  );
}
