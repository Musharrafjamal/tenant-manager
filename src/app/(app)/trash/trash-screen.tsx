"use client";

import { useMemo, useState, useTransition } from "react";
import { AnimatePresence, motion } from "motion/react";
import { purgeItem, restoreItem } from "@/app/actions";
import { trash, type TrashItem } from "@/lib/derive";
import { formatDate } from "@/lib/money";
import { refreshData, useStore } from "@/lib/store";
import { ScreenSkeleton } from "@/components/screen";
import { BackLink, ErrorText } from "@/components/ui";
import { useToast } from "@/components/toast";

/**
 * Everything deleted, in the app or by an AI app. Nothing here is gone: Restore puts it back
 * where it was. Delete forever removes it and its photos or files for good.
 */
export function TrashScreen() {
  const { data } = useStore();
  const items = useMemo(() => (data ? trash(data) : null), [data]);
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  if (!items) return <ScreenSkeleton />;

  const act = (item: TrashItem, forever: boolean) => {
    if (forever && !confirm(`Delete "${item.title}" for good? This can't be undone.`)) return;
    setError(null);
    setBusy(item.id);
    start(async () => {
      const r = forever ? await purgeItem(item.kind, item.id) : await restoreItem(item.kind, item.id);
      setBusy(null);
      if (!r.ok) return setError(r.error);
      await refreshData();
      toast.show(forever ? "Deleted for good" : "Restored");
    });
  };

  return (
    <>
      <div className="pt-4">
        <BackLink href="/tenants" label="Tenants" />
      </div>
      <h1 className="mt-4 text-[32px] font-semibold leading-[1.05] tracking-[-0.035em]">Trash</h1>
      <p className="mt-2 text-[15px] text-ink-soft">
        Deleted tenants, payments, bills and charges wait here. Restore puts them back as they were.
      </p>
      <ErrorText>{error}</ErrorText>
      {items.length ? (
        <ul className="mt-5 divide-y divide-line overflow-hidden rounded-[22px] bg-surface">
          <AnimatePresence initial={false}>
            {items.map((item) => (
              <motion.li
                key={`${item.kind}:${item.id}`}
                layout
                exit={{ opacity: 0, height: 0 }}
                className="flex items-center justify-between gap-3 px-5 py-4"
              >
                <div className="min-w-0">
                  <p className="figures truncate text-[15px] font-medium">{item.title}</p>
                  <p className="truncate text-[13px] text-muted">
                    {item.detail}. Deleted {formatDate(item.deletedAt.slice(0, 10))}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <button
                    disabled={pending && busy === item.id}
                    onClick={() => act(item, false)}
                    className="h-9 rounded-full bg-neel-soft px-3.5 text-[13px] font-medium text-neel"
                  >
                    Restore
                  </button>
                  <button disabled={pending && busy === item.id} onClick={() => act(item, true)} className="text-[13px] text-muted">
                    Delete forever
                  </button>
                </div>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      ) : (
        <p className="mt-5 rounded-[22px] bg-surface px-5 py-6 text-[15px] text-muted">Trash is empty.</p>
      )}
    </>
  );
}
