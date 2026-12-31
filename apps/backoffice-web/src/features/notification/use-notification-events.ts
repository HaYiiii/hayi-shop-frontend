import { type StreamStatus, openEventStream } from "@hayi/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { notificationKeys } from "./api/notifications";

/**
 * `notification.created` reaches Staff on the Branch stream only (API 15 §4, BE #226: a per-user signal, whatever the
 * Branch). With a Branch in scope the bell listens there and reloads the center and the badge; store-wide there is
 * no stream, so the status is `"down"` and the caller polls.
 */
export function useNotificationEvents(branchId: string | null): StreamStatus {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<StreamStatus>("connecting");
  useEffect(() => {
    if (!branchId) return;
    const reload = () => void queryClient.invalidateQueries({ queryKey: notificationKeys.all });
    return openEventStream({
      url: `${import.meta.env.VITE_API_ORIGIN ?? ""}/api/backoffice/v1/branches/${encodeURIComponent(branchId)}/events`,
      events: ["notification.created"],
      onEvent: reload,
      onResync: reload,
      onStatus: setStatus,
    });
  }, [branchId, queryClient]);
  return branchId ? status : "down";
}
