import { type StreamStatus, openEventStream } from "@hayi/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, createContext, createElement, use, useEffect, useState } from "react";
import { notificationKeys } from "./api/notifications";

/**
 * `notification.created` reaches Staff on the Branch stream only (API 15 §4, BE #226: a per-user signal, whatever the
 * Branch). With a Branch in scope it reloads the center and the badge; store-wide there is no stream, so the status
 * is `"down"` and the caller polls.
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

const StreamContext = createContext<StreamStatus>("down");

/** One notification stream for the whole frame: the bell and the center read its status (#199 review). */
export function NotificationStream({ branchId, children }: { branchId: string | null; children: ReactNode }) {
  const [status, setStatus] = useState<StreamStatus>("down");
  // The stream opens in a first child, so it opens before the screen's own Branch stream, as the bell did.
  return createElement(StreamContext, { value: status }, createElement(StreamOpener, { branchId, onStatus: setStatus }), children);
}

function StreamOpener({ branchId, onStatus }: { branchId: string | null; onStatus: (status: StreamStatus) => void }) {
  const status = useNotificationEvents(branchId);
  useEffect(() => onStatus(status), [status, onStatus]);
  return null;
}

/** The frame's notification stream status; `"down"` means poll. */
export function useNotificationStream(): StreamStatus {
  return use(StreamContext);
}
