"use client";

import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { type CustomerClient, unwrap } from "../../../lib/customer-api";

/** The two tabs of D3m screen 10b. "Tất cả" is the API default (`UNREAD,READ`); archived ones never show. */
export type NotificationTab = "unread" | "all";

/** Every notification query starts with this key, so one invalidation reloads the list and the badge. */
export const notificationsKey = ["notifications"] as const;

export const unreadCountKey = [...notificationsKey, "unread-count"] as const;

/** `GET /notifications` (API 15 §1): newest first, a cursor page at a time. */
export function notificationsInfiniteQuery(api: CustomerClient, tab: NotificationTab) {
  return infiniteQueryOptions({
    queryKey: [...notificationsKey, "list", tab] as const,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET("/notifications", {
          params: { query: { ...(tab === "unread" && { state: ["UNREAD"] }), ...(pageParam && { cursor: pageParam }), limit: 20 } },
          querySerializer: { array: { style: "form", explode: false } },
        }),
      ),
    getNextPageParam: (last) => last.page.nextCursor ?? undefined,
  });
}

/** `GET /notifications/unread-count`: the bell's badge. */
export function unreadCountQuery(api: CustomerClient) {
  return queryOptions({
    queryKey: unreadCountKey,
    queryFn: () => unwrap(api.GET("/notifications/unread-count")).then((r) => r.count),
  });
}

/** `UNREAD → READ`; repeating is safe. Another user's or an unknown id → `404 NOTIFICATION_NOT_FOUND`. */
export function readNotification(api: CustomerClient, notificationId: string) {
  return unwrap(api.POST("/notifications/{notificationId}/read", { params: { path: { notificationId } } }));
}

/** Every UNREAD one → READ (`204`). */
export async function readAllNotifications(api: CustomerClient) {
  await unwrap(api.POST("/notifications/read-all"));
}

/** → `ARCHIVED`: it leaves the list for good (there is no undo). `404 NOTIFICATION_NOT_FOUND` as for read. */
export function archiveNotification(api: CustomerClient, notificationId: string) {
  return unwrap(api.POST("/notifications/{notificationId}/archive", { params: { path: { notificationId } } }));
}
