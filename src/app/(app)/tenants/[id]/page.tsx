import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTenantDetail, getTenantDocuments } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import { METER_BUCKET } from "@/lib/env";
import { TenantView } from "./tenant-view";

export async function generateMetadata(props: PageProps<"/tenants/[id]">): Promise<Metadata> {
  const { id } = await props.params;
  const d = await getTenantDetail(id);
  return { title: d?.tenant.name ?? "Tenant" };
}

export default async function TenantPage(props: PageProps<"/tenants/[id]">) {
  const { id } = await props.params;
  const [d, docs] = await Promise.all([getTenantDetail(id), getTenantDocuments(id)]);
  if (!d) notFound();

  // Short-lived links to the private meter photos.
  const paths = d.bills.map((b) => b.photo_path).filter(Boolean) as string[];
  const photos: Record<string, string> = {};
  if (paths.length) {
    const supabase = await createClient();
    const { data } = await supabase.storage.from(METER_BUCKET).createSignedUrls(paths, 60 * 60);
    for (const item of data ?? []) if (item.path && item.signedUrl) photos[item.path] = item.signedUrl;
  }

  const { summary, rooms, hints, ...tenant } = d.tenant;
  return (
    <TenantView
      tenant={tenant}
      rooms={rooms}
      summary={summary}
      bills={d.bills.map((b) => ({ ...b, photoUrl: b.photo_path ? photos[b.photo_path] ?? null : null }))}
      payments={d.payments}
      stays={d.stays}
      freeRooms={d.freeRooms}
      hints={hints}
      docs={docs}
    />
  );
}
