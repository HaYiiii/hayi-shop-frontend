"use client";

import { useMemo, useSyncExternalStore } from "react";
import { PICKUP_COOKIE, type PickupChoice, currentChoice, parsePickupCookie, pickupAt, serializePickup } from "./pickup-choice";

const listeners = new Set<() => void>();

function readCookie(): string | undefined {
  if (typeof document === "undefined") return undefined;
  const entry = document.cookie.split("; ").find((c) => c.startsWith(`${PICKUP_COOKIE}=`));
  return entry ? decodeURIComponent(entry.slice(PICKUP_COOKIE.length + 1)) : undefined;
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

/** One day is enough: slots move on, and an old choice would only be refused later. */
const MAX_AGE_SECONDS = 24 * 60 * 60;

/** Saves (or clears, with `null`) the Branch's pickup choice for every page that uses it (FE #85). */
export function savePickupChoice(branchId: string, choice: PickupChoice | null) {
  document.cookie = choice
    ? `${PICKUP_COOKIE}=${encodeURIComponent(serializePickup(branchId, choice))}; Path=/; Max-Age=${MAX_AGE_SECONDS}; SameSite=Lax`
    : `${PICKUP_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
  for (const listener of listeners) listener();
}

/** The Branch's chosen pickup time on this device, or `null` (not chosen, or chosen at another Branch). */
export function usePickupChoice(branchId: string): PickupChoice | null {
  const raw = useSyncExternalStore(subscribe, readCookie, () => undefined);
  return useMemo(() => parsePickupCookie(raw, branchId), [raw, branchId]);
}

/**
 * `at` for pricing the cart in the browser, as the menu is evaluated (FE #85): the chosen time while it is ahead, else
 * the Branch's earliest pickup, else none (now).
 */
export function usePickupAt(branchId: string, earliestPickupAt: string | null): string | undefined {
  const choice = usePickupChoice(branchId);
  return pickupAt(currentChoice(choice), earliestPickupAt);
}
