import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage(props: PageProps<"/login">) {
  const sp = await props.searchParams;
  const next = typeof sp.next === "string" ? sp.next : "/";
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-end px-5 pb-10 pt-safe sm:justify-center">
      <div className="mb-auto pt-16 sm:mb-10">
        <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="text-neel" aria-hidden>
          <path d="M4 20V9.5L12 4l8 5.5V20h-5.5v-5.5h-5V20z" strokeLinejoin="round" />
        </svg>
        <h1 className="mt-6 text-[34px] font-semibold leading-[1.05] tracking-[-0.035em]">
          Your rooms, rent
          <br />
          and bills.
        </h1>
      </div>
      <LoginForm next={next} />
    </main>
  );
}
