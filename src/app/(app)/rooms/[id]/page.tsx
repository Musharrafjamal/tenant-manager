import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getOverview, getRoomDetail } from "@/lib/data";
import type { TenantWithMoney } from "@/lib/data";
import { RoomView } from "./room-view";

export async function generateMetadata(props: PageProps<"/rooms/[id]">): Promise<Metadata> {
  const { id } = await props.params;
  const d = await getRoomDetail(id);
  return { title: d?.room.name ?? "Room" };
}

/** Only the plain tenant fields go to the browser. */
function plain(t: TenantWithMoney) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { summary, rooms, hints, ...rest } = t;
  return rest;
}

export default async function RoomPage(props: PageProps<"/rooms/[id]">) {
  const { id } = await props.params;
  const [d, overview] = await Promise.all([getRoomDetail(id), getOverview()]);
  if (!d) notFound();
  const taken = overview.rooms
    .filter((r) => r.floor !== null && r.position !== null)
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
