import { type StreamStatus, openEventStream } from "@hayi/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { reviewKeys } from "../../payment/api/payment-review";
import { orderKeys } from "../api/orders";

/** Polling while the stream is down (API 15 §4: 15–30 s). */
export const FALLBACK_POLL_MS = 20_000;

/**
 * Subscribes to the Branch stream (API 15 §4, BE #140): `order.changed`, `payment.changed` and `checklist.changed`
 * reload the Branch's order and payment data (board, details, preparation queue, payment review) over REST.
 * Returns the stream status; `"down"` means poll.
 */
export function useBranchEvents(branchId: string): StreamStatus {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<StreamStatus>("connecting");
  useEffect(() => {
    const reload = () => {
      void queryClient.invalidateQueries({ queryKey: orderKeys.all(branchId) });
      // The payment queue and payment details; not the evidence links, which run on their own clock.
      void queryClient.invalidateQueries({
        queryKey: reviewKeys.all(branchId),
        predicate: (query) => query.queryKey[3] !== "evidence" && query.queryKey[3] !== "refund-evidence",
      });
    };
    return openEventStream({
      url: `${import.meta.env.VITE_API_ORIGIN ?? ""}/api/backoffice/v1/branches/${encodeURIComponent(branchId)}/events`,
      events: ["order.changed", "payment.changed", "checklist.changed"],
      onEvent: reload,
      onResync: reload,
      onStatus: setStatus,
    });
  }, [branchId, queryClient]);
  return status;
}

/** Refetch interval for a screen: slow while live (countdowns only), the fallback while the stream is down. */
export function pollInterval(status: StreamStatus, liveMs: number): number {
  return status === "down" ? FALLBACK_POLL_MS : liveMs;
}
