"use client";

import { AnimatePresence, motion, useDragControls } from "motion/react";
import { startTransition, useActionState, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { ActionResult } from "@/app/actions";
import { Button, ErrorText } from "./ui";
import { useIsClient } from "./use-client";
import { buzz, useToast } from "./toast";
import { patchData, refreshData } from "@/lib/store";
import type { Dataset } from "@/lib/derive";

/** A bottom sheet: slides up, drag the handle (or tap outside) to close. */
export function Sheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const controls = useDragControls();
  const titleId = useId();
  const mounted = useIsClient();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!mounted) return null;
  return createPortal(
    <AnimatePresence>
      {open ? (
        <div className="fixed inset-0 z-50">
          <motion.div
            className="absolute inset-0 bg-[#1c1f1a]/35 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="absolute inset-x-0 bottom-0 mx-auto flex max-h-[92dvh] w-full max-w-md flex-col rounded-t-[28px] bg-surface shadow-[0_-12px_40px_-12px_rgba(28,31,26,0.25)]"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 380, damping: 38, mass: 0.9 }}
            drag="y"
            dragListener={false}
            dragControls={controls}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 120 || info.velocity.y > 600) onClose();
            }}
          >
            <div
              className="flex cursor-grab touch-none justify-center pb-2 pt-3"
              onPointerDown={(e) => controls.start(e)}
            >
              <span className="h-1.5 w-10 rounded-full bg-line-strong" />
            </div>
            <h2 id={titleId} className="px-6 pb-3 text-[20px] font-semibold tracking-[-0.02em]">
              {title}
            </h2>
            <div className="no-scrollbar overflow-y-auto px-6 pb-safe">{children}</div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}

type FormAction = (prev: ActionResult | null, fd: FormData) => Promise<ActionResult>;

/**
 * A form inside a sheet that runs a server action.
 * With `optimistic`, the sheet closes the moment you tap save and the save finishes in the
 * background with a small toast, so you never wait on the network. `validate` catches mistakes
 * first, in the browser, so the sheet only closes for a save that will work.
 */
export function SheetForm({
  action,
  onDone,
  submitLabel,
  children,
  beforeSubmit,
  validate,
  optimistic,
  savedMessage,
  patch,
}: {
  action: FormAction;
  onDone: (result: ActionResult) => void;
  submitLabel: string;
  children: ReactNode;
  /** Runs in the browser before the action, e.g. to upload a photo. Return an error message to stop. */
  beforeSubmit?: (fd: FormData) => Promise<string | null>;
  validate?: (fd: FormData) => string | null;
  optimistic?: { saving: string };
  savedMessage?: string;
  /** With `optimistic`: how the saved copy on the phone changes straight away, before the server answers. */
  patch?: (fd: FormData) => ((ds: Dataset) => Dataset) | null;
}) {
  const toast = useToast();
  const [clientError, setClientError] = useState<string | null>(null);
  const [state, run, pending] = useActionState<ActionResult | null, FormData>(async (prev, fd) => {
    if (beforeSubmit) {
      const err = await beforeSubmit(fd);
      if (err) return { ok: false, error: err };
    }
    const r = await action(prev, fd);
    // Wait for the fresh copy, so the next screen already shows what was just saved.
    if (r.ok) await refreshData();
    return r;
  }, null);
  const handled = useRef<ActionResult | null>(null);

  useEffect(() => {
    if (state?.ok && handled.current !== state) {
      handled.current = state;
      buzz();
      if (savedMessage) toast.show(savedMessage, "success");
      onDone(state);
    }
  }, [state, onDone, savedMessage, toast]);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    const fd = new FormData(e.currentTarget);
    const err = validate?.(fd) ?? null;
    setClientError(err);
    if (err) {
      e.preventDefault();
      return;
    }
    if (!optimistic) return; // let the form action run as usual
    e.preventDefault();
    const change = patch?.(fd);
    if (change) patchData(change);
    onDone({ ok: true });
    const id = toast.show(optimistic.saving, "neutral", 0);
    startTransition(async () => {
      try {
        if (beforeSubmit) {
          const upErr = await beforeSubmit(fd);
          if (upErr) {
            toast.update(id, upErr, "error", 6000);
            return;
          }
        }
        const r = await action(null, fd);
        if (r.ok) {
          buzz();
          toast.update(id, savedMessage ?? "Saved", "success");
        } else toast.update(id, `Not saved: ${r.error}`, "error", 7000);
      } catch {
        toast.update(id, "Not saved. Check your connection and try again.", "error", 7000);
      } finally {
        // Replaces the quick change above with what the server really holds.
        void refreshData();
      }
    });
  };

  return (
    <form action={run} onSubmit={onSubmit} className="space-y-4 pb-4" noValidate={Boolean(validate)}>
      {children}
      <ErrorText>{clientError ?? (state && !state.ok ? state.error : null)}</ErrorText>
      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        {pending ? "Saving…" : submitLabel}
      </Button>
    </form>
  );
}
