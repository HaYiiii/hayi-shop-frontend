import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { type BackofficeClient, unwrap } from "../../../lib/api";

/** The tabs of D3m screen 49. "Tất cả" is the API default (`UNREAD,READ`). */
export type NotificationTab = "unread" | "all" | "archived";

const TAB_STATES = { unread: ["UNREAD"], all: undefined, archived: ["ARCHIVED"] } as const;

/** The caller's own notifications, whatever the scope; one invalidation reloads every list and the badge. */
export const notificationKeys = {
  all: ["notifications"] as const,
  list: (tab: NotificationTab, limit: number) => ["notifications", "list", tab, limit] as const,
  unreadCount: ["notifications", "unread-count"] as const,
};

/** `GET /notifications` (API 15 §1): newest first, a cursor page of `limit` at a time. */
export function notificationsInfiniteQuery(api: BackofficeClient, tab: NotificationTab, limit = 20) {
  const state = TAB_STATES[tab];
  return infiniteQueryOptions({
    queryKey: notificationKeys.list(tab, limit),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET("/notifications", {
          params: { query: { ...(state && { state: [...state] }), ...(pageParam && { cursor: pageParam }), limit } },
          querySerializer: { array: { style: "form", explode: false } },
        }),
      ),
    getNextPageParam: (last) => last.page.nextCursor ?? undefined,
  });
}

export function unreadCountQuery(api: BackofficeClient) {
  return queryOptions({
    queryKey: notificationKeys.unreadCount,
    queryFn: () => unwrap(api.GET("/notifications/unread-count")).then((r) => r.count),
  });
}

/** `UNREAD → READ`; repeating is safe. Another user's or an unknown id → `404 NOTIFICATION_NOT_FOUND`. */
export function readNotification(api: BackofficeClient, notificationId: string) {
  return unwrap(api.POST("/notifications/{notificationId}/read", { params: { path: { notificationId } } }));
}

export async function readAllNotifications(api: BackofficeClient) {
  await unwrap(api.POST("/notifications/read-all"));
}

/** → `ARCHIVED` (no undo in the API). `404 NOTIFICATION_NOT_FOUND` as for read. */
export function archiveNotification(api: BackofficeClient, notificationId: string) {
  return unwrap(api.POST("/notifications/{notificationId}/archive", { params: { path: { notificationId } } }));
}
