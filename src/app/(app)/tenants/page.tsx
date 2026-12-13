import type { Metadata } from "next";
import { TenantsScreen } from "./tenants-screen";

export const metadata: Metadata = { title: "Tenants" };

export default function TenantsPage() {
  return <TenantsScreen />;
}
