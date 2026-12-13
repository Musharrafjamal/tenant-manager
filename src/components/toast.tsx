"use client";

import { AnimatePresence, motion } from "motion/react";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useIsClient } from "./use-client";

type Tone = "neutral" | "success" | "error";
type Toast = { id: number; text: string; tone: Tone };
type Api = {
  show: (text: string, tone?: Tone, ms?: number) => number;
  update: (id: number, text: string, tone?: Tone, ms?: number) => void;
};

const Ctx = createContext<Api | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const nextId = useRef(1);
  const isClient = useIsClient();

  const schedule = useCallback((id: number, ms: number) => {
    clearTimeout(timers.current.get(id));
    if (ms > 0) timers.current.set(id, setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), ms));
  }, []);

  const api = useMemo<Api>(
    () => ({
      show: (text, tone = "neutral", ms = 2200) => {
        const id = nextId.current++;
        setToasts((t) => [...t.slice(-2), { id, text, tone }]);
        schedule(id, ms);
        return id;
      },
      update: (id, text, tone = "neutral", ms = 2200) => {
        setToasts((t) => (t.some((x) => x.id === id) ? t.map((x) => (x.id === id ? { id, text, tone } : x)) : [...t, { id, text, tone }]));
        schedule(id, ms);
      },
    }),
    [schedule],
  );

  return (
    <Ctx.Provider value={api}>
      {children}
      {isClient
        ? createPortal(
            <div className="pointer-events-none fixed inset-x-0 top-0 z-[60] flex flex-col items-center gap-2 px-4 pt-safe" aria-live="polite">
              <AnimatePresence initial={false}>
                {toasts.map((t) => (
                  <motion.div
                    key={t.id}
                    layout
                    initial={{ opacity: 0, y: -16, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -12, scale: 0.96 }}
                    transition={{ type: "spring", stiffness: 500, damping: 36 }}
                    className={`mt-3 max-w-sm rounded-full px-5 py-2.5 text-[14px] font-medium shadow-[0_10px_30px_-12px_rgba(28,31,26,0.45)] ${
                      t.tone === "error" ? "bg-due text-white" : t.tone === "success" ? "bg-paid text-white" : "bg-ink text-white"
                    }`}
                  >
                    {t.text}
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>,
            document.body,
          )
        : null}
    </Ctx.Provider>
  );
}

export function useToast() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useToast needs ToastProvider");
  return ctx;
}

export const buzz = () => {
  try {
    navigator.vibrate?.(12);
  } catch {}
};
