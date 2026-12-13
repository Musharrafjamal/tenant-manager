import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getRoomDetail } from "@/lib/data";
import { RoomView } from "./room-view";

export async function generateMetadata(props: PageProps<"/rooms/[id]">): Promise<Metadata> {
  const { id } = await props.params;
  const d = await getRoomDetail(id);
  return { title: d?.room.name ?? "Room" };
}

export default async function RoomPage(props: PageProps<"/rooms/[id]">) {
  const { id } = await props.params;
  const d = await getRoomDetail(id);
  if (!d) notFound();
  return (
    <RoomView
      room={d.room}
      current={
        d.current
          ? {
              tenant: stripSummary(d.current.tenant),
              since: d.current.start_date,
              dues: d.current.tenant.summary.dues,
              credit: d.current.tenant.summary.credit,
            }
          : null
      }
      history={d.stays
        .filter((s) => s.end_date)
        .map((s) => ({ id: s.id, tenantId: s.tenant.id, name: s.tenant.name, from: s.start_date, to: s.end_date!, dues: s.tenant.summary.dues }))}
      unassigned={d.unassigned.map(stripSummary)}
      lastReading={d.lastBill ? Number(d.lastBill.current_reading) : undefined}
    />
  );
}

function stripSummary<T extends { summary: unknown; room: unknown }>(t: T) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { summary, room, ...rest } = t;
  return rest;
}
