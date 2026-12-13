"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { cx } from "./ui";

const TABS = [
  {
    href: "/",
    label: "Rooms",
    match: (p: string) => p === "/" || p.startsWith("/rooms"),
    icon: (
      <path d="M4 20V9.5L12 4l8 5.5V20h-5.5v-5.5h-5V20z" strokeLinejoin="round" />
    ),
  },
  {
    href: "/tenants",
    label: "Tenants",
    match: (p: string) => p.startsWith("/tenants"),
    icon: (
      <>
        <circle cx="12" cy="8.5" r="3.5" />
        <path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" strokeLinecap="round" />
      </>
    ),
  },
];

export function TabBar() {
  const pathname = usePathname();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 pb-safe" aria-label="Main">
      <div className="mx-auto flex w-[min(100%-32px,280px)] gap-1 rounded-full bg-ink/92 p-1.5 shadow-[0_12px_30px_-10px_rgba(28,31,26,0.5)] backdrop-blur-md">
        {TABS.map((tab) => {
          const active = tab.match(pathname);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={cx(
                "relative flex h-11 flex-1 items-center justify-center gap-2 rounded-full text-[14px] font-medium transition-colors",
                active ? "text-ink" : "text-white/70",
              )}
            >
              {active ? (
                <motion.span
                  layoutId="tab-pill"
                  className="absolute inset-0 rounded-full bg-surface"
                  transition={{ type: "spring", stiffness: 500, damping: 38 }}
                />
              ) : null}
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="relative" aria-hidden>
                {tab.icon}
              </svg>
              <span className="relative">{tab.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
