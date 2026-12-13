import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6">
      <h1 className="text-[26px] font-semibold tracking-[-0.03em]">Nothing here</h1>
      <p className="mt-3 text-[16px] text-ink-soft">It may have been deleted.</p>
      <Link href="/" className="mt-6 text-[16px] font-medium text-neel">
        Go to rooms
      </Link>
    </main>
  );
}
