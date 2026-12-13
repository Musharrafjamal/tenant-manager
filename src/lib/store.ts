"use client";

/**
 * The landlord's data, kept on the phone.
 *
 * Screens draw straight from the copy saved on the device, so they open with no waiting,
 * and a fresh copy is fetched in the background: when the app opens, when it comes back to
 * the front, and after every save. Only the signed-in landlord's own data is stored here,
 * and signing out wipes it.
 */
import { useSyncExternalStore } from "react";
import type { Dataset } from "@/lib/derive";

const KEY = "tenant-manager:data:v1";
/** Links to private photos are made to last 6 hours; stop trusting saved ones after 5. */
const LINK_TRUST_MS = 5 * 60 * 60 * 1000;
/** Coming back to the app refreshes if the copy is older than this. */
const STALE_MS = 15 * 1000;

type State = { data: Dataset | null; refreshing: boolean; error: string | null };

let state: State = { data: null, refreshing: false, error: null };
let loaded = false;
let inflight: Promise<void> | null = null;
let queued: Promise<void> | null = null;
const listeners = new Set<() => void>();

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function readSaved(): Dataset | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const ds = JSON.parse(raw) as Dataset;
    if (Date.now() - ds.fetchedAt > LINK_TRUST_MS) return { ...ds, photoUrls: {}, docUrls: {} };
    return ds;
  } catch {
    return null;
  }
}

function save(ds: Dataset) {
  try {
    localStorage.setItem(KEY, JSON.stringify(ds));
  } catch {
    // Storage full or blocked: the app still works, just without the saved copy.
  }
}

function ensureLoaded() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  state = { ...state, data: readSaved() };
  void refreshData();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && (!state.data || Date.now() - state.data.fetchedAt > STALE_MS)) {
      void refreshData();
    }
  });
  window.addEventListener("online", () => void refreshData());
}

/** Fetches a fresh copy. Calls made while one is on its way share it. */
export function refreshData(): Promise<void> {
  // A save while a fetch is on its way: fetch once more after it, so the save shows.
  if (inflight) {
    queued ??= inflight.then(() => {
      queued = null;
      return refreshData();
    });
    return queued;
  }
  set({ refreshing: true });
  inflight = (async () => {
    try {
      const res = await fetch("/api/data", { cache: "no-store", credentials: "same-origin" });
      if (res.status === 401) {
        clearData();
        // A full page load on purpose: it drops everything held in memory for the old session.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        if (!location.pathname.startsWith("/login")) location.href = `/login?next=${encodeURIComponent(location.pathname)}`;
        return;
      }
      if (!res.ok) throw new Error(`The server answered ${res.status}`);
      const ds = (await res.json()) as Dataset;
      // A different login on this device must never see the last one's data.
      if (state.data && state.data.userId !== ds.userId) clearData();
      save(ds);
      set({ data: ds, error: null });
    } catch (e) {
      set({ error: e instanceof Error ? e.message : "Couldn't refresh" });
    } finally {
      set({ refreshing: false });
      inflight = null;
    }
  })();
  return inflight;
}

/** Changes the saved copy straight away, before the server confirms (a payment appears at once). */
export function patchData(fn: (ds: Dataset) => Dataset) {
  if (!state.data) return;
  set({ data: fn(state.data) });
}

export function clearData() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
  set({ data: null });
}

function subscribe(l: () => void) {
  ensureLoaded();
  listeners.add(l);
  return () => listeners.delete(l);
}

const getSnapshot = () => state;
const serverState: State = { data: null, refreshing: false, error: null };
const getServerSnapshot = () => serverState;

export function useStore(): State {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
