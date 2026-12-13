import { TabBar } from "@/components/tab-bar";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <main className="mx-auto min-h-dvh w-full max-w-md px-4 pb-32 pt-safe">{children}</main>
      <TabBar />
    </>
  );
}
