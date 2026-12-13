import { redirect } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/env";

export default function SetupPage() {
  if (isSupabaseConfigured()) redirect("/");
  return (
    <main className="mx-auto min-h-dvh max-w-md px-6 pb-16 pt-16">
      <h1 className="text-[28px] font-semibold tracking-[-0.03em]">Connect Supabase</h1>
      <p className="mt-3 text-[16px] leading-relaxed text-ink-soft">
        The app needs a Supabase project to store rooms, tenants and meter photos.
      </p>
      <ol className="mt-6 list-decimal space-y-3 pl-5 text-[15px] leading-relaxed">
        <li>Create a free project at supabase.com.</li>
        <li>Run supabase/migrations/0001_init.sql in its SQL editor.</li>
        <li>Copy .env.example to .env.local and fill in the URL and keys.</li>
        <li>Add yourself as a user under Authentication, then turn off new sign-ups.</li>
        <li>Restart the app.</li>
      </ol>
      <p className="mt-6 text-[14px] text-muted">The full steps are in the README.</p>
    </main>
  );
}
