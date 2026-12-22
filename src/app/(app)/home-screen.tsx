"use client";

import { useMemo } from "react";
import { overview } from "@/lib/derive";
import { formatMonthLong, todayIST } from "@/lib/money";
import { useStore } from "@/lib/store";
import { ScreenSkeleton, SignOutButton, SyncNote } from "@/components/screen";
import { RoomsGrid } from "./rooms-grid";
import { QuickEntry } from "./quick-entry";

export function HomeScreen() {
  const { data } = useStore();
  const asOf = todayIST();
  const o = useMemo(() => (data ? overview(data, asOf) : null), [data, asOf]);
  if (!o) return <ScreenSkeleton />;
  const { rooms, tenants, totalDues, collectedThisMonth, occupied } = o;
  const owing = tenants.filter((t) => t.summary.dues > 0).length;

  return (
    <>
      <header className="flex items-center justify-between pb-2 pt-10">
        <h1 className="text-[34px] font-semibold leading-none tracking-[-0.035em]">Rooms</h1>
        <SignOutButton />
      </header>

      <SyncNote />
      <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-[22px] bg-line">
        <div className="bg-surface px-5 py-4">
          <p className="text-[13px] text-muted">Due now</p>
          <p className={`figures mt-1 text-[26px] font-semibold tracking-[-0.03em] ${totalDues > 0 ? "text-due" : "text-ink"}`}>
            {formatShort(totalDues)}
          </p>
          <p className="mt-0.5 text-[13px] text-ink-soft">
            {owing === 0 ? "Nobody owes rent" : `${owing} ${owing === 1 ? "tenant owes" : "tenants owe"}`}
          </p>
        </div>
        <div className="bg-surface px-5 py-4">
          <p className="text-[13px] text-muted">Collected in {formatMonthLong(asOf).split(" ")[0]}</p>
          <p className="figures mt-1 text-[26px] font-semibold tracking-[-0.03em]">{formatShort(collectedThisMonth)}</p>
          <p className="mt-0.5 text-[13px] text-ink-soft">
            {occupied} of {rooms.length} rooms let
          </p>
        </div>
      </div>

      <QuickEntry
        tenants={tenants
          .filter((t) => !t.move_out_date)
          .map((t) => ({
            id: t.id,
            name: t.name,
            room: t.rooms.map((x) => x.name).join(", ") || null,
            dues: t.summary.dues,
            advanceLeft: t.summary.advanceBalance,
            charges: t.summary.charges,
            rent: Math.round(Number(t.monthly_rent) * 100),
            hints: t.hints,
          }))}
      />

      <RoomsGrid
        rooms={rooms.map((r) => ({
          id: r.id,
          name: r.name,
          kind: r.kind,
          floor: r.floor,
          position: r.position,
          tenantName: r.tenant?.name ?? null,
          alsoRooms: r.tenant ? r.tenant.rooms.filter((x) => x.id !== r.id).map((x) => x.name) : [],
          dues: r.tenant?.summary.dues ?? 0,
          credit: r.tenant?.summary.credit ?? 0,
          room: { id: r.id, name: r.name, kind: r.kind, floor: r.floor, position: r.position, note: r.note, archived: r.archived, created_at: r.created_at },
        }))}
      />
    </>
  );
}

function formatShort(paise: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(
    Math.round(paise / 100),
  );
}
