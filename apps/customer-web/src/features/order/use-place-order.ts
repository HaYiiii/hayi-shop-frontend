"use client";

import { useMutation } from "@tanstack/react-query";
import { useRef } from "react";
import { useCustomerApi } from "../../lib/customer-api";
import { type CreateOrderRequest, newIdempotencyKey, placeOrder } from "./api/orders";

/**
 * "Đặt đơn" (API 03 §3). One `Idempotency-Key` per attempt: the same request (a double tap, "Thử lại" after a 503)
 * reuses it, so there is only ever one order; a different request (another slot, a new agreement, a new cart
 * version) gets a new key, as the server refuses a reused key with a different body (`IDEMPOTENCY_KEY_REUSED`).
 */
export function usePlaceOrder() {
  const api = useCustomerApi();
  const attempt = useRef<{ body: string; key: string } | null>(null);

  const keyFor = (body: CreateOrderRequest) => {
    const text = JSON.stringify(body);
    if (attempt.current?.body !== text) attempt.current = { body: text, key: newIdempotencyKey() };
    return attempt.current.key;
  };

  // Set before React re-renders, so two taps in the same frame still send one request.
  const inFlight = useRef(false);
  const mutation = useMutation({
    mutationFn: (body: CreateOrderRequest) => placeOrder(api, body, keyFor(body)),
    onSettled: () => {
      inFlight.current = false;
    },
  });
  return {
    /** Ignored while a request is on its way (no second order from a double tap). */
    place: (body: CreateOrderRequest, onPlaced: (order: Awaited<ReturnType<typeof placeOrder>>["order"]) => void, onRefused?: (error: Error) => void) => {
      if (inFlight.current) return;
      inFlight.current = true;
      mutation.mutate(body, { onSuccess: ({ order }) => onPlaced(order), ...(onRefused && { onError: onRefused }) });
    },
    placing: mutation.isPending,
    error: mutation.error,
    reset: mutation.reset,
  };
}
