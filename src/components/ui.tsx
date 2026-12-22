"use client";

import { motion } from "motion/react";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { formatINR, type ChargeStatus } from "@/lib/money";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
export { cx };

type ButtonProps = Omit<ComponentProps<typeof motion.button>, "children"> & {
  variant?: "primary" | "quiet" | "danger" | "plain";
  size?: "sm" | "md" | "lg";
  children: ReactNode;
};

export function Button({ variant = "primary", size = "md", className, children, ...rest }: ButtonProps) {
  return (
    <motion.button
      whileTap={{ scale: 0.97 }}
      transition={{ type: "spring", stiffness: 500, damping: 30 }}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-full font-medium transition-colors disabled:opacity-50",
        size === "lg" ? "h-13 px-6 text-[16px]" : size === "sm" ? "h-9 px-4 text-[14px]" : "h-11 px-5 text-[15px]",
        variant === "primary" && "bg-neel text-white active:bg-[#23307a]",
        variant === "quiet" && "bg-surface text-ink ring-1 ring-line-strong",
        variant === "danger" && "bg-due-soft text-due",
        variant === "plain" && "text-neel",
        className,
      )}
      {...rest}
    >
      {children}
    </motion.button>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-medium text-ink-soft">{label}</span>
      {children}
      {hint ? <span className="mt-1.5 block text-[13px] text-muted">{hint}</span> : null}
    </label>
  );
}

const fieldClass =
  "w-full rounded-[var(--radius-field)] bg-paper px-4 h-12 text-ink placeholder:text-muted/70 ring-1 ring-transparent focus:bg-surface focus:ring-neel outline-none transition";

export function Input(props: ComponentProps<"input">) {
  return <input {...props} className={cx(fieldClass, props.className)} />;
}

export function TextArea(props: ComponentProps<"textarea">) {
  return <textarea rows={2} {...props} className={cx(fieldClass, "h-auto py-3", props.className)} />;
}

export function Select(props: ComponentProps<"select">) {
  return <select {...props} className={cx(fieldClass, "appearance-none", props.className)} />;
}

export function Money({ paise, className }: { paise: number; className?: string }) {
  return <span className={cx("figures", className)}>{formatINR(paise)}</span>;
}

const STATUS_STYLE: Record<ChargeStatus, string> = {
  paid: "bg-paid-soft text-paid",
  partial: "bg-partial-soft text-partial",
  due: "bg-due-soft text-due",
};
const STATUS_TEXT: Record<ChargeStatus, string> = { paid: "Paid", partial: "Part paid", due: "Due" };

export function StatusPill({ status }: { status: ChargeStatus }) {
  return (
    <span className={cx("inline-flex h-6 items-center rounded-full px-2.5 text-[12px] font-medium", STATUS_STYLE[status])}>
      {STATUS_TEXT[status]}
    </span>
  );
}

/** Dues shown as a coloured figure: red when owed, green when clear. */
export function DuesBadge({ dues, credit }: { dues: number; credit?: number }) {
  if (dues > 0)
    return (
      <span className="figures text-[15px] font-semibold text-due">
        {formatINR(dues)} <span className="font-normal">due</span>
      </span>
    );
  if (credit && credit > 0)
    return (
      <span className="figures text-[15px] font-medium text-paid">
        {formatINR(credit)} ahead
      </span>
    );
  return <span className="text-[15px] font-medium text-paid">All paid</span>;
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-8">
      <div className="mb-3 flex items-end justify-between px-1">
        <h2 className="text-[17px] font-semibold tracking-[-0.01em]">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Panel({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("rounded-[var(--radius-tile)] bg-surface", className)}>{children}</div>;
}

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="-ml-2 inline-flex h-10 items-center gap-1 rounded-full px-2 text-[15px] text-ink-soft">
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden>
        <path d="M12.5 4.5 7 10l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {label}
    </Link>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="rounded-xl bg-due-soft px-4 py-3 text-[14px] text-due">
      {children}
    </p>
  );
}
