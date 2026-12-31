import { Button, Popover, Skeleton, SkeletonGroup, cn } from "@hayi/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useApi } from "../../../lib/api";
import { FALLBACK_POLL_MS } from "../../order/hooks/use-branch-events";
import { notificationsInfiniteQuery, unreadCountQuery } from "../api/notifications";
import { badgeText, noticeTime } from "../notification-view";
import { useNotificationActions } from "../use-notification-actions";
import { useNotificationEvents } from "../use-notification-events";
import { NotificationLink } from "./notification-link";

const PANEL_SIZE = 5;

/**
 * The header's bell (D3m screen 48): the unread badge, live from `notification.created` on the Branch in scope (no
 * toast), polled store-wide or while the stream is down. It opens a panel with the 5 newest, "Đánh dấu tất cả đã
 * đọc" and a link to the center. Esc or a click outside closes it.
 */
export function NotificationBell({ branchId }: { branchId: string | null }) {
  const api = useApi();
  const stream = useNotificationEvents(branchId);
  const count = useQuery({ ...unreadCountQuery(api), refetchInterval: stream === "down" ? FALLBACK_POLL_MS : false });
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const latest = useInfiniteQuery({ ...notificationsInfiniteQuery(api, "all", PANEL_SIZE), enabled: open });
  const { read, readAll } = useNotificationActions(setNotice);
  const unread = count.data ?? 0;
  const badge = badgeText(unread);
  const items = latest.data?.pages[0]?.items ?? [];

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setNotice(null);
      }}
    >
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={badge ? `Thông báo, ${unread} chưa đọc` : "Thông báo"}
          className="relative grid size-10 cursor-pointer place-items-center rounded-md border border-line-strong bg-paper text-ink hover:bg-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus aria-expanded:bg-matcha-100"
        >
          <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 13.5V9a5 5 0 0 1 10 0v4.5l1.5 2h-13l1.5-2ZM8.5 17.5h3" />
          </svg>
          {badge ? (
            <span
              aria-hidden="true"
              className="absolute -top-1.5 -right-1.5 h-5 min-w-5 rounded-pill bg-danger px-1.5 text-center text-[11px] leading-5 font-semibold text-on-primary tabular-nums"
            >
              {badge}
            </span>
          ) : null}
        </button>
      </Popover.Trigger>
      <Popover.Content aria-labelledby="notification-panel-title">
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <h2 id="notification-panel-title" className="text-body-lg font-semibold">
            Thông báo
          </h2>
          <Button variant="ghost" density="compact" className="ml-auto" disabled={unread === 0 || readAll.isPending} onClick={() => readAll.mutate()}>
            Đánh dấu tất cả đã đọc
          </Button>
        </div>
        {latest.isError ? (
          <p role="alert" className="px-4 py-3 text-body">
            Không tải được thông báo.{" "}
            <Button variant="link" onClick={() => void latest.refetch()}>
              Thử lại
            </Button>
          </p>
        ) : !latest.data ? (
          <SkeletonGroup label="Đang tải thông báo…" className="grid gap-2 p-4">
            <Skeleton className="h-12 rounded-md" />
            <Skeleton className="h-12 rounded-md" />
          </SkeletonGroup>
        ) : items.length === 0 ? (
          <p className="px-4 py-6 text-center text-body text-ink-muted">Chưa có thông báo nào.</p>
        ) : (
          <ul aria-label="Thông báo mới nhất" className="grid divide-y divide-line">
            {items.map((n) => (
              <li key={n.notificationId}>
                <NotificationLink
                  notification={n}
                  onOpen={() => {
                    if (n.state === "UNREAD") read.mutate(n.notificationId);
                    setOpen(false);
                  }}
                  className="grid grid-cols-[10px_1fr] gap-2.5 px-4 py-3 text-ink no-underline hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
                >
                  <span className={cn("mt-2 size-2 rounded-pill", n.state === "UNREAD" && "bg-matcha-700")}>
                    {n.state === "UNREAD" ? <span className="sr-only">Chưa đọc:</span> : null}
                  </span>
                  <span className="grid min-w-0 gap-0.5">
                    <span className={cn("text-body break-words", n.state === "UNREAD" ? "font-semibold" : "font-medium")}>{n.title}</span>
                    <span className="text-label text-ink-muted break-words">{n.body}</span>
                    <time dateTime={n.createdAt} className="text-caption text-ink-muted tabular-nums">
                      {noticeTime(n.createdAt)}
                    </time>
                  </span>
                </NotificationLink>
              </li>
            ))}
          </ul>
        )}
        <p role="status" className={cn("px-4 text-label text-ink-muted", notice ? "py-2" : "sr-only")}>
          {notice}
        </p>
        <div className="flex items-center border-t border-line px-4 py-2.5">
          <Link to="/notifications" onClick={() => setOpen(false)} className="min-h-10 content-center text-body font-medium text-matcha-700">
            Xem tất cả thông báo
          </Link>
          <span className="ml-auto text-caption text-ink-muted">{PANEL_SIZE} tin mới nhất</span>
        </div>
      </Popover.Content>
    </Popover.Root>
  );
}
