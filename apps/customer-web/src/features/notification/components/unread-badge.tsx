"use client";

import { useQuery } from "@tanstack/react-query";
import { useCustomerApi } from "../../../lib/customer-api";
import { meQuery } from "../../identity/api/session";
import { FALLBACK_POLL_MS } from "../../order/use-order-events";
import { unreadCountQuery } from "../api/notifications";
import { badgeText } from "../notification-view";
import { useNotificationEvents } from "../use-notification-events";

/**
 * The signed-in Customer's unread count (API 15 §1), kept live by `notification.created` when `live`; polled while
 * the stream is down. `undefined` while signed out or loading.
 */
export function useUnreadCount(live: boolean): number | undefined {
  const api = useCustomerApi();
  const me = useQuery(meQuery(api));
  const signedIn = Boolean(me.data);
  const stream = useNotificationEvents(signedIn && live);
  const count = useQuery({
    ...unreadCountQuery(api),
    enabled: signedIn,
    refetchInterval: live && stream === "down" ? FALLBACK_POLL_MS : false,
  });
  return signedIn ? count.data : undefined;
}

/**
 * The bell's badge in the tab bar (D3m screen 10b): the count, capped at "9+", hidden from screen readers, which hear
 * ", 3 chưa đọc" after the tab's name instead. Nothing at 0. `live: false` on the center, which has its own stream.
 */
export function UnreadBadge({ live }: { live: boolean }) {
  const count = useUnreadCount(live);
  const text = count === undefined ? null : badgeText(count);
  if (!text) return null;
  return (
    <>
      <span
        aria-hidden="true"
        className="absolute top-1 left-[calc(50%+4px)] h-[18px] min-w-[18px] rounded-pill bg-danger px-[5px] text-center text-[11px] leading-[18px] font-semibold text-on-primary tabular-nums"
      >
        {text}
      </span>
      <span className="sr-only">{`, ${count} chưa đọc`}</span>
    </>
  );
}
