"use client";

import { useMemo } from "react";
import { overview } from "@/lib/derive";
import { todayIST } from "@/lib/money";
import { useStore } from "@/lib/store";
import { ScreenSkeleton } from "@/components/screen";
import { TenantsList } from "./tenants-list";

export function TenantsScreen() {
  const { data } = useStore();
  const asOf = todayIST();
  const o = useMemo(() => (data ? overview(data, asOf) : null), [data, asOf]);
  if (!o) return <ScreenSkeleton />;
  const rows = o.tenants.map((t) => ({
    id: t.id,
    name: t.name,
    room: t.rooms.map((x) => x.name).join(", ") || null,
    active: !t.move_out_date,
    dues: t.summary.dues,
    credit: t.summary.credit,
  }));
  return <TenantsList rows={rows} freeRooms={o.freeRooms} />;
}
