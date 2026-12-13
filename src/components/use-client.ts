"use client";
import { useSyncExternalStore } from "react";

const noop = () => () => {};

/** True after hydration, false on the server. */
export const useIsClient = () => useSyncExternalStore(noop, () => true, () => false);

/** The site's own address in the browser, empty on the server. */
export const useOrigin = () => useSyncExternalStore(noop, () => window.location.origin, () => "");
