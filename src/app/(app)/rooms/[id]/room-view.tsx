"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { removeRoom } from "@/app/actions";
import { refreshData } from "@/lib/store";
import { PickTenantSheet, ReleaseRoomSheet, RoomSheet, TenantSheet } from "@/components/forms";
import { MoveOutFromRoom } from "@/components/settle";
import { BackLink, Button, DuesBadge, ErrorText, Section } from "@/components/ui";
import { formatDate, formatINR } from "@/lib/money";
import type { Room, Tenant } from "@/lib/types";
import type { Slot } from "@/lib/units";
import { floorLabel } from "@/lib/units";

type Props = {
  room: Room;
  taken: Slot[];
  current: { tenant: Tenant; since: string; dues: number; credit: number; otherRooms: string[] } | null;
  history: { id: string; tenantId: string; name: string; from: string; to: string; dues: number }[];
  candidates: (Tenant & { roomNames: string })[];
};

export function RoomView({ room, taken, current, history, candidates }: Props) {
  const router = useRouter();
  const [sheet, setSheet] = useState<null | "edit" | "pick" | "new" | "moveout" | "free">(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const close = () => setSheet(null);

  const remove = () => {
    const word = history.length ? "archive" : "delete";
    if (!confirm(`Do you want to ${word} ${room.name}?`)) return;
    start(async () => {
      const r = await removeRoom(room.id);
      if (r.ok) {
        router.push("/");
        void refreshData();
      }
      else setError(r.error);
    });
  };

  return (
    <>
      <div className="flex items-center justify-between pt-4">
        <BackLink href="/" label="Rooms" />
        <button onClick={() => setSheet("edit")} className="h-10 rounded-full px-3 text-[15px] font-medium text-neel">
          Edit
        </button>
      </div>

      <h1 className="mt-4 text-[40px] font-semibold leading-none tracking-[-0.045em]">{room.name}</h1>
      <p className="mt-2 text-[15px] text-ink-soft">
        {room.floor === null ? "Not on a floor yet" : `${floorLabel(room.floor)}, ${room.kind === "shop" ? "shop" : "room"}`}
        {room.note ? `. ${room.note}` : ""}
      </p>

      {current ? (
        <div className="mt-6 rounded-[22px] bg-surface p-5">
          <p className="text-[13px] text-muted">Living here since {formatDate(current.since)}</p>
          <Link href={`/tenants/${current.tenant.id}`} className="mt-1 flex items-center justify-between gap-3">
            <span className="text-[22px] font-semibold tracking-[-0.02em]">{current.tenant.name}</span>
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden className="shrink-0 text-muted">
              <path d="M7.5 4.5 13 10l-5.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </Link>
          {current.otherRooms.length ? (
            <p className="mt-1 text-[14px] text-ink-soft">Also has {current.otherRooms.join(", ")}, with one combined rent</p>
          ) : null}
          <div className="mt-4 flex items-center justify-between border-t border-line pt-4">
            <span className="figures text-[15px] text-ink-soft">{formatINR(Math.round(Number(current.tenant.monthly_rent) * 100))} a month</span>
            <DuesBadge dues={current.dues} credit={current.credit} />
          </div>
          <div className="mt-5 grid grid-cols-2 gap-2">
            <Button variant="quiet" onClick={() => router.push(`/tenants/${current.tenant.id}`)}>
              Open tenant
            </Button>
            {current.otherRooms.length ? (
              <Button variant="quiet" onClick={() => setSheet("free")}>
                Free this room
              </Button>
            ) : (
              <Button variant="quiet" onClick={() => setSheet("moveout")}>
                Move out
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-6 rounded-[22px] border border-dashed border-line-strong p-5">
          <p className="text-[17px] font-semibold tracking-[-0.01em]">This room is empty</p>
          <p className="mt-1 text-[15px] text-ink-soft">Put a tenant in to start tracking rent and bills.</p>
          <div className="mt-5 flex flex-col gap-2">
            <Button onClick={() => setSheet("new")}>Add a new tenant</Button>
            {candidates.length ? (
              <Button variant="quiet" onClick={() => setSheet("pick")}>
                Give it to a current tenant
              </Button>
            ) : null}
          </div>
        </div>
      )}

      <Section title="Past tenants">
        {history.length === 0 ? (
          <p className="px-1 text-[15px] text-muted">Nobody has moved out of this room yet.</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-[22px] bg-surface">
            {history.map((h) => (
              <li key={h.id}>
                <Link href={`/tenants/${h.tenantId}`} className="flex items-center justify-between gap-3 px-5 py-4">
                  <div className="min-w-0">
                    <p className="truncate text-[16px] font-medium">{h.name}</p>
                    <p className="text-[13px] text-muted">
                      {formatDate(h.from)} to {formatDate(h.to)}
                    </p>
                  </div>
                  {h.dues > 0 ? (
                    <span className="figures shrink-0 text-[14px] font-semibold text-due">{formatINR(h.dues)} due</span>
                  ) : (
                    <span className="shrink-0 text-[14px] text-paid">Settled</span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <div className="mt-10 px-1">
        <ErrorText>{error}</ErrorText>
        <button onClick={remove} disabled={pending || !!current} className="mt-2 text-[15px] font-medium text-due disabled:text-muted">
          {history.length ? "Archive this room" : "Delete this room"}
        </button>
        {current ? <p className="mt-1 text-[13px] text-muted">Move the tenant out first.</p> : null}
      </div>

      <RoomSheet open={sheet === "edit"} onClose={close} room={room} taken={taken} />
      <TenantSheet open={sheet === "new"} onClose={close} freeRooms={[room]} presetRoomId={room.id} />
      <PickTenantSheet
        open={sheet === "pick"}
        onClose={close}
        roomId={room.id}
        tenants={candidates}
        onAddNew={() => setSheet("new")}
      />
      {current && sheet === "moveout" ? <MoveOutFromRoom open onClose={close} tenantId={current.tenant.id} /> : null}
      {current ? <ReleaseRoomSheet open={sheet === "free"} onClose={close} tenantId={current.tenant.id} room={room} /> : null}
    </>
  );
}
