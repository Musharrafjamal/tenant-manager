import type { Metadata } from "next";
import { getOverview } from "@/lib/data";
import { TenantsList } from "./tenants-list";

export const metadata: Metadata = { title: "Tenants" };

export default async function TenantsPage() {
  const { tenants, freeRooms } = await getOverview();
  const rows = tenants.map((t) => ({
    id: t.id,
    name: t.name,
    room: t.rooms.map((x) => x.name).join(", ") || null,
    active: !t.move_out_date,
    dues: t.summary.dues,
    credit: t.summary.credit,
  }));
  return <TenantsList rows={rows} freeRooms={freeRooms} />;
}
