"use client";

import { useMemo } from "react";
import { tenantDetail } from "@/lib/derive";
import { todayIST } from "@/lib/money";
import { useStore } from "@/lib/store";
import { MissingScreen, ScreenSkeleton } from "@/components/screen";
import { TenantView } from "./tenant-view";

export function TenantScreen({ id }: { id: string }) {
  const { data } = useStore();
  const asOf = todayIST();
  const d = useMemo(() => (data ? tenantDetail(data, id, asOf) : null), [data, id, asOf]);
  if (!data) return <ScreenSkeleton />;
  if (!d) return <MissingScreen back="/tenants" label="Tenants" />;
  const { summary, rooms, hints, ...tenant } = d.tenant;
  return (
    <TenantView
      tenant={tenant}
      rooms={rooms}
      summary={summary}
      bills={d.bills}
      payments={d.payments}
      stays={d.stays}
      freeRooms={d.freeRooms}
      hints={hints}
      docs={d.docs}
      extras={d.extras}
      settlement={d.settlement}
      ledger={{ bills: d.bills, payments: d.payments, extras: d.extras, settlements: d.settlement ? [d.settlement] : [] }}
    />
  );
}
