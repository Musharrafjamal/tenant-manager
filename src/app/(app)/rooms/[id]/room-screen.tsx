"use client";

import { useMemo } from "react";
import { roomDetail, type TenantWithMoney } from "@/lib/derive";
import { todayIST } from "@/lib/money";
import { useStore } from "@/lib/store";
import { MissingScreen, ScreenSkeleton } from "@/components/screen";
import { RoomView } from "./room-view";

/** Only the plain tenant fields go to the view. */
function plain(t: TenantWithMoney) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { summary, rooms, hints, ...rest } = t;
  return rest;
}

export function RoomScreen({ id }: { id: string }) {
  const { data } = useStore();
  const asOf = todayIST();
  const d = useMemo(() => (data ? roomDetail(data, id, asOf) : null), [data, id, asOf]);
  if (!data) return <ScreenSkeleton />;
  if (!d) return <MissingScreen back="/" label="Rooms" />;
  const taken = data.rooms
    .filter((r) => !r.archived && r.floor !== null && r.position !== null)
    .map((r) => ({ floor: r.floor!, kind: r.kind, position: r.position! }));
  return (
    <RoomView
      room={d.room}
      taken={taken}
      current={
        d.current
          ? {
              tenant: plain(d.current.tenant),
              since: d.current.start_date,
              dues: d.current.tenant.summary.dues,
              credit: d.current.tenant.summary.credit,
              otherRooms: d.current.tenant.rooms.filter((r) => r.id !== d.room.id).map((r) => r.name),
            }
          : null
      }
      history={d.stays
        .filter((s) => s.end_date)
        .map((s) => ({ id: s.id, tenantId: s.tenant.id, name: s.tenant.name, from: s.start_date, to: s.end_date!, dues: s.tenant.summary.dues }))}
      candidates={d.candidates.map((t) => ({ ...plain(t), roomNames: t.rooms.map((r) => r.name).join(", ") }))}
    />
  );
}
