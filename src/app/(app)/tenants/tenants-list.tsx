"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { useState } from "react";
import { TenantSheet } from "@/components/forms";
import { Button, cx } from "@/components/ui";
import { formatINR } from "@/lib/money";
import type { Room } from "@/lib/types";

type Row = { id: string; name: string; room: string | null; active: boolean; dues: number; credit: number };

export function TenantsList({ rows, freeRooms }: { rows: Row[]; freeRooms: Room[] }) {
  const [tab, setTab] = useState<"active" | "past">("active");
  const [adding, setAdding] = useState(false);
  const shown = rows.filter((r) => (tab === "active" ? r.active : !r.active));
  const pastCount = rows.filter((r) => !r.active).length;

  return (
    <>
      <header className="flex items-center justify-between pb-2 pt-10">
        <h1 className="text-[34px] font-semibold leading-none tracking-[-0.035em]">Tenants</h1>
        <Button onClick={() => setAdding(true)} className="h-10 px-4 text-[14px]">
          Add tenant
        </Button>
      </header>

      {pastCount > 0 ? (
        <div className="mt-5 inline-flex rounded-full bg-line/70 p-1" role="tablist">
          {(
            [
              ["active", "Living here"],
              ["past", "Moved out"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={cx("relative h-9 rounded-full px-4 text-[14px] font-medium", tab === key ? "text-ink" : "text-ink-soft")}
            >
              {tab === key ? (
                <motion.span layoutId="tenant-tab" className="absolute inset-0 rounded-full bg-surface shadow-sm" transition={{ type: "spring", stiffness: 500, damping: 38 }} />
              ) : null}
              <span className="relative">{label}</span>
            </button>
          ))}
        </div>
      ) : null}

      {shown.length === 0 ? (
        <div className="mt-8 rounded-[22px] bg-surface px-6 py-10 text-center">
          <p className="text-[18px] font-semibold tracking-[-0.02em]">
            {tab === "active" ? "No tenants yet" : "Nobody has moved out"}
          </p>
          {tab === "active" ? (
            <p className="mx-auto mt-2 max-w-[260px] text-[15px] leading-relaxed text-ink-soft">
              Add a tenant with their rent and advance, and give them a room.
            </p>
          ) : null}
        </div>
      ) : (
        <ul className="mt-5 divide-y divide-line overflow-hidden rounded-[22px] bg-surface">
          {shown.map((r) => (
            <li key={r.id}>
              <Link href={`/tenants/${r.id}`}  className="flex items-center gap-4 px-5 py-4 active:bg-paper">
                <span className="grid size-11 shrink-0 place-items-center rounded-full bg-neel-soft text-[16px] font-semibold text-neel">
                  {initials(r.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[16px] font-medium">{r.name}</span>
                  <span className="block text-[13px] text-muted">{r.room ?? (r.active ? "No room yet" : "Moved out")}</span>
                </span>
                {r.dues > 0 ? (
                  <span className="figures shrink-0 text-[15px] font-semibold text-due">{formatINR(r.dues)}</span>
                ) : (
                  <span className="shrink-0 text-[14px] text-paid">{r.credit > 0 ? `${formatINR(r.credit)} ahead` : "Paid"}</span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-8 flex justify-center gap-6 text-[14px] font-medium text-ink-soft">
        <Link href="/ai">Connect an AI app</Link>
        <Link href="/trash">Trash</Link>
      </div>

      <TenantSheet open={adding} onClose={() => setAdding(false)} freeRooms={freeRooms} />
    </>
  );
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}
