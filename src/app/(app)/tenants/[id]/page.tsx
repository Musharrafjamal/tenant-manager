import type { Metadata } from "next";
import { TenantScreen } from "./tenant-screen";

/** No ids are built ahead; each screen is a light shell, made once and then reused. */
export function generateStaticParams() {
  return [];
}

export const metadata: Metadata = { title: "Tenant" };

export default async function TenantPage(props: PageProps<"/tenants/[id]">) {
  const { id } = await props.params;
  return <TenantScreen id={id} />;
}
