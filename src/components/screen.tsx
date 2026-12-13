"use client";

import { AnimatePresence, motion } from "motion/react";
import { useTransition } from "react";
import { signOut } from "@/app/actions";
import { clearData, useStore } from "@/lib/store";
import { BackLink } from "./ui";

/** Shown only the very first time, before anything is saved on the phone. */
export function ScreenSkeleton() {
  return (
    <div className="animate-pulse pt-14" aria-busy="true" aria-label="Loading">
      <div className="h-9 w-40 rounded-xl bg-line" />
      <div className="mt-6 h-28 rounded-[22px] bg-line/70" />
      <div className="mt-6 grid grid-cols-2 gap-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-32 rounded-[22px] bg-line/70" />
        ))}
      </div>
    </div>
  );
}

export function MissingScreen({ back, label }: { back: string; label: string }) {
  return (
    <div className="pt-4">
      <BackLink href={back} label={label} />
      <h1 className="mt-8 text-[26px] font-semibold tracking-[-0.03em]">Nothing here</h1>
      <p className="mt-2 text-[16px] text-ink-soft">It may have been deleted.</p>
    </div>
  );
}

/** A small line that appears only when the saved copy couldn't be refreshed (for example offline). */
export function SyncNote() {
  const { error, data } = useStore();
  return (
    <AnimatePresence>
      {error && data ? (
        <motion.p
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          className="mt-3 rounded-xl bg-partial-soft px-4 py-2 text-[13px] text-partial"
        >
          Showing what was saved on this phone. It updates when you&apos;re back online.
        </motion.p>
      ) : null}
    </AnimatePresence>
  );
}

export function SignOutButton() {
  const [pending, start] = useTransition();
  return (
    <button
      className="h-10 rounded-full px-3 text-[14px] text-muted"
      disabled={pending}
      onClick={() =>
        start(async () => {
          clearData();
          await signOut();
        })
      }
    >
      Sign out
    </button>
  );
}
