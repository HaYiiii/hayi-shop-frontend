"use client";

import { type StreamStatus, openEventStream } from "@hayi/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

/** Polling while the stream is down (API 15 §4: 15–30 s). */
export const FALLBACK_POLL_MS = 20_000;

/**
 * The signed-in Customer's stream (API 15 §4, BE #140): `order.changed` of their own orders reloads the order and the
 * history over REST. Opens only when `enabled` (signed in). `"down"` means poll.
 */
export function useOrderEvents(enabled: boolean): StreamStatus {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<StreamStatus>("connecting");
  useEffect(() => {
    if (!enabled) return;
    const reload = () => {
      void queryClient.invalidateQueries({ queryKey: ["order"] });
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
    };
    return openEventStream({ url: "/api/customer/v1/events", events: ["order.changed"], onEvent: reload, onResync: reload, onStatus: setStatus });
  }, [enabled, queryClient]);
  return status;
}
