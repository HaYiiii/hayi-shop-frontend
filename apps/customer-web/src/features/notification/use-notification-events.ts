"use client";

import { type StreamStatus, openEventStream } from "@hayi/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { notificationsKey } from "./api/notifications";

/**
 * `notification.created` on the signed-in Customer's stream (API 15 §4, BE #226) reloads the center and the badge over
 * REST; so does a resync after a gap. Opens only when `enabled` (signed in). `"down"` means poll.
 *
 * The bell has its own stream; on "Đơn của tôi" the orders screen keeps another one for `order.changed`. Both go to
 * the same origin (HTTP/2 shares one connection).
 */
export function useNotificationEvents(enabled: boolean): StreamStatus {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<StreamStatus>("connecting");
  useEffect(() => {
    if (!enabled) return;
    const reload = () => void queryClient.invalidateQueries({ queryKey: notificationsKey });
    return openEventStream({ url: "/api/customer/v1/events", events: ["notification.created"], onEvent: reload, onResync: reload, onStatus: setStatus });
  }, [enabled, queryClient]);
  return status;
}
