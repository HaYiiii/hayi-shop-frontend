"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import type { ReactNode } from "react";
import { useCustomerApi } from "../../../lib/customer-api";
import { meQuery } from "../../identity/api/session";
import { FALLBACK_POLL_MS } from "../../order/use-order-events";
import { unreadCountQuery } from "../api/notifications";
import { badgeText } from "../notification-view";
import { useNotificationEvents } from "../use-notification-events";

/**
 * The signed-in Customer's unread count (API 15 §1), kept live by `notification.created` when `live`; polled while
 * the stream is down. `poll` makes it poll too when another stream (the center's) is the one that is down.
 * `undefined` while signed out or loading.
 */
export function useUnreadCount(live: boolean, poll = false): number | undefined {
  const api = useCustomerApi();
  const me = useQuery(meQuery(api));
  const signedIn = Boolean(me.data);
  const stream = useNotificationEvents(signedIn && live);
  const count = useQuery({
    ...unreadCountQuery(api),
    enabled: signedIn,
    refetchInterval: poll || (live && stream === "down") ? FALLBACK_POLL_MS : false,
  });
  return signedIn ? count.data : undefined;
}

/**
 * The tab bar's "Thông báo" link with the bell's badge (D3m screen 10b): the count, capped at "9+", hidden from screen
 * readers, which hear "Thông báo, 3 chưa đọc" as the link's name instead. Nothing at 0. On the center itself
 * (`current`) it opens no stream: the screen has its own.
 */
export function NotificationsTabLink({ current, className, children }: { current: boolean; className: string; children: ReactNode }) {
  const count = useUnreadCount(!current);
  const text = count === undefined ? null : badgeText(count);
  return (
    <Link
      href="/notifications"
      aria-current={current ? "page" : undefined}
      aria-label={text ? `Thông báo, ${count} chưa đọc` : undefined}
      className={className}
    >
      {children}
      {text ? (
        <span
          aria-hidden="true"
          className="absolute top-1 left-[calc(50%+4px)] h-[18px] min-w-[18px] rounded-pill bg-danger px-[5px] text-center text-[11px] leading-[18px] font-semibold text-on-primary tabular-nums"
        >
          {text}
        </span>
      ) : null}
    </Link>
  );
}
