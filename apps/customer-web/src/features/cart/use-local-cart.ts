"use client";

import { useCallback, useSyncExternalStore } from "react";
import { type CartLine, cartKey, readCart, writeCart } from "./local-cart";

const EMPTY: CartLine[] = [];
const listeners = new Set<() => void>();

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  // Another tab changed the cart.
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

// One parsed snapshot per stored text, so React sees the same array until the cart really changes.
const parsed = new Map<string, { raw: string | null; lines: CartLine[] }>();

function snapshot(branchId: string): CartLine[] {
  const store = storage();
  if (!store) return EMPTY;
  let raw: string | null;
  try {
    raw = store.getItem(cartKey(branchId));
  } catch {
    return EMPTY;
  }
  const hit = parsed.get(branchId);
  if (hit && hit.raw === raw) return hit.lines;
  const lines = raw === null ? EMPTY : readCart(store, branchId);
  parsed.set(branchId, { raw, lines });
  return lines;
}

const noSubscribe = () => () => {};

/** `false` while server-rendering and hydrating: the cart is not known yet (do not show "empty"). */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
}

/** The Branch's guest cart on this device, and a way to change it (saved at once, other tabs follow). */
export function useLocalCart(branchId: string) {
  const lines = useSyncExternalStore(
    subscribe,
    () => snapshot(branchId),
    () => EMPTY,
  );
  const update = useCallback(
    (change: (lines: CartLine[]) => CartLine[]) => {
      const store = storage();
      if (!store) return;
      writeCart(store, branchId, change(readCart(store, branchId)));
      for (const listener of listeners) listener();
    },
    [branchId],
  );
  return { lines, update };
}
