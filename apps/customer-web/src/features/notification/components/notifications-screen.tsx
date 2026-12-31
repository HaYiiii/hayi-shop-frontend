"use client";

import { Button, Card, EmptyState, Skeleton, SkeletonGroup, buttonVariants, cn, focusRing } from "@hayi/ui";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";
import { errorCode, useCustomerApi } from "../../../lib/customer-api";
import { meQuery } from "../../identity/api/session";
import { FALLBACK_POLL_MS } from "../../order/use-order-events";
import {
  type NotificationTab,
  archiveNotification,
  notificationsInfiniteQuery,
  notificationsKey,
  readAllNotifications,
  readNotification,
} from "../api/notifications";
import { type Notification, noticeTime } from "../notification-view";
import { useNotificationEvents } from "../use-notification-events";
import { useUnreadCount } from "./unread-badge";

const TABS: { id: NotificationTab; label: string; href: string }[] = [
  { id: "unread", label: "Chưa đọc", href: "/notifications" },
  { id: "all", label: "Tất cả", href: "/notifications?tab=all" },
];

const GONE = "Thông báo này không còn. Danh sách đã được tải lại.";

/** Only a path on this site opens: the deep link grants nothing and the page it opens checks again (§14.7). */
export function internalPath(link: string | null): string | null {
  // Browsers read `\` as `/`, so `/\evil.example` is another site: let the URL parser decide (#198 review).
  if (!link?.startsWith("/")) return null;
  const base = "https://this.site";
  const url = new URL(link, base);
  return url.origin === base ? `${url.pathname}${url.search}${url.hash}` : null;
}

/**
 * D3m screens 10b–10c (FE #173, API 15 §1): the signed-in Customer's notifications, newest first, a cursor page at a
 * time. The tab is in the URL. Opening one marks it read; archiving takes it out for good (no undo in the API).
 * `notification.created` reloads it live; the bell in the tab bar does not open a second stream on this page.
 */
export function NotificationsScreen({ tab }: { tab: NotificationTab }) {
  const api = useCustomerApi();
  const queryClient = useQueryClient();
  const me = useQuery(meQuery(api));
  const signedIn = Boolean(me.data);
  const stream = useNotificationEvents(signedIn);
  const list = useInfiniteQuery({
    ...notificationsInfiniteQuery(api, tab),
    enabled: signedIn,
    refetchInterval: stream === "down" ? FALLBACK_POLL_MS : false,
  });
  const [notice, setNotice] = useState<{ title: string; body?: string } | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 5_000);
    return () => clearTimeout(timer);
  }, [notice]);

  const reload = () => queryClient.invalidateQueries({ queryKey: notificationsKey });
  const onFailed = (error: unknown) => {
    if (errorCode(error) === "NOTIFICATION_NOT_FOUND") {
      setNotice({ title: GONE });
      void reload();
    } else {
      setNotice({ title: "Chưa lưu được thay đổi. Thử lại sau." });
    }
  };
  const read = useMutation({ mutationFn: (id: string) => readNotification(api, id), onSuccess: reload, onError: onFailed });
  const archive = useMutation({
    mutationFn: (id: string) => archiveNotification(api, id),
    onSuccess: () => {
      // D3m screen 10c.
      setNotice({ title: "Đã lưu trữ thông báo", body: "Tin này không hiện lại trong hộp thư." });
      return reload();
    },
    onError: onFailed,
  });
  const readAll = useMutation({ mutationFn: () => readAllNotifications(api), onSuccess: reload, onError: onFailed });

  // This screen's stream keeps the count live too; while it is down, the count polls with the list.
  const unread = useUnreadCount(false, stream === "down");
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <main className="mx-auto grid w-full max-w-content content-start gap-3 px-4 pt-4 pb-24">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="font-display text-display-lg">Thông báo</h1>
        {signedIn ? (
          <Button
            variant="ghost"
            density="compact"
            className="ml-auto min-h-11"
            disabled={!unread || readAll.isPending}
            onClick={() => readAll.mutate()}
          >
            Đánh dấu tất cả đã đọc
          </Button>
        ) : null}
      </div>
      <nav aria-label="Lọc thông báo" className="flex gap-1 border-b border-line">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={t.href}
            aria-current={t.id === tab ? "page" : undefined}
            className={cn(
              "-mb-px inline-flex min-h-11 items-center border-b-2 border-transparent px-3 text-label font-medium text-ink-muted no-underline hover:text-ink",
              "aria-[current=page]:border-matcha-700 aria-[current=page]:font-semibold aria-[current=page]:text-matcha-700",
              focusRing,
            )}
          >
            {t.label}
            {t.id === "unread" && unread ? (
              <span className="ml-1.5 rounded-pill bg-sunken px-2 text-caption font-medium text-ink-muted tabular-nums">
                <span className="sr-only">: </span>
                {unread}
              </span>
            ) : null}
          </Link>
        ))}
      </nav>

      {me.isSuccess && me.data === null ? (
        <Card className="justify-items-start gap-3 p-4">
          <p className="text-body">Đăng nhập để nhận tin khi đơn được xác nhận, sẵn sàng hoặc bị huỷ.</p>
          <Link href={`/login?next=${encodeURIComponent("/notifications")}`} className={cn(buttonVariants({ density: "touch" }), "no-underline")}>
            Đăng nhập
          </Link>
        </Card>
      ) : me.isError || list.isError ? (
        <Card role="alert" className="justify-items-start gap-3 p-4">
          <p className="text-body font-medium">Không tải được thông báo. Kiểm tra kết nối rồi thử lại.</p>
          <Button variant="outline" density="touch" onClick={() => void (me.isError ? me.refetch() : list.refetch())}>
            Thử lại
          </Button>
        </Card>
      ) : !list.data ? (
        <SkeletonGroup label="Đang tải thông báo…" className="grid gap-3">
          <Skeleton className="h-20 rounded-lg" />
          <Skeleton className="h-20 rounded-lg" />
        </SkeletonGroup>
      ) : items.length === 0 ? (
        <EmptyState.Root className="mt-6">
          <EmptyState.Title>{tab === "unread" ? "Bạn đã đọc hết thông báo" : "Chưa có thông báo nào"}</EmptyState.Title>
          <EmptyState.Body>Tin về đơn và thanh toán sẽ hiện ở đây ngay khi có.</EmptyState.Body>
          {tab === "unread" ? (
            <Link href="/notifications?tab=all" className={cn("inline-flex min-h-11 items-center font-medium text-matcha-700 underline underline-offset-4", focusRing)}>
              Xem tất cả thông báo
            </Link>
          ) : null}
        </EmptyState.Root>
      ) : (
        <>
          <Card className="gap-0 p-0">
            <ul aria-label={tab === "unread" ? "Thông báo chưa đọc" : "Tất cả thông báo"} className="grid divide-y divide-line">
              {items.map((n) => (
                <NotificationItem
                  key={n.notificationId}
                  notification={n}
                  onOpen={() => (n.state === "UNREAD" ? read.mutate(n.notificationId) : undefined)}
                  onArchive={() => archive.mutate(n.notificationId)}
                  archiving={archive.isPending && archive.variables === n.notificationId}
                />
              ))}
            </ul>
          </Card>
          {list.hasNextPage ? (
            <Button variant="outline" block busy={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
              {list.isFetchingNextPage ? "Đang tải thêm…" : "Xem thông báo cũ hơn"}
            </Button>
          ) : null}
          <p className="text-center text-caption text-ink-muted">Chạm vào thông báo để mở đơn; tin được đánh dấu đã đọc. Tin đã lưu trữ không hiện lại ở đây.</p>
        </>
      )}

      <div role="status" aria-live="polite" className={cn("fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-20 mx-auto grid max-w-content gap-0.5 rounded-lg bg-ink px-4 py-3 text-paper shadow-lg", !notice && "sr-only")}>
        {notice ? (
          <>
            <p className="text-body font-medium">{notice.title}</p>
            {notice.body ? <p className="text-label opacity-90">{notice.body}</p> : null}
          </>
        ) : null}
      </div>
    </main>
  );
}

function NotificationItem({
  notification: n,
  onOpen,
  onArchive,
  archiving,
}: {
  notification: Notification;
  onOpen: () => void;
  onArchive: () => void;
  archiving: boolean;
}) {
  const unread = n.state === "UNREAD";
  const href = internalPath(n.deepLink);
  const content = (
    <>
      <span aria-hidden={!unread || undefined} className={cn("mt-1.5 size-2.5 rounded-pill", unread && "bg-matcha-700")}>
        {unread ? <span className="sr-only">Chưa đọc:</span> : null}
      </span>
      <span className="grid min-w-0 gap-0.5">
        <span className={cn("text-body-lg break-words", unread ? "font-semibold" : "font-medium")}>{n.title}</span>
        <span className="text-body text-ink-muted break-words">{n.body}</span>
        <time dateTime={n.createdAt} className="text-caption text-ink-muted">
          {noticeTime(n.createdAt)}
        </time>
      </span>
    </>
  );
  const rowClass = "grid grid-cols-[10px_1fr] gap-2.5 rounded-md text-ink no-underline";
  return (
    <li className="grid grid-cols-[1fr_44px] items-start gap-1 py-3 pr-2 pl-4">
      {href ? (
        <Link href={href} onClick={onOpen} className={cn(rowClass, "hover:text-ink", focusRing)}>
          {content}
        </Link>
      ) : (
        <div className={rowClass}>{content}</div>
      )}
      <button
        type="button"
        aria-label={`Lưu trữ: ${n.title}`}
        disabled={archiving}
        onClick={onArchive}
        className={cn("grid size-11 place-items-center rounded-md text-ink-muted hover:bg-sunken hover:text-ink disabled:opacity-50", focusRing)}
      >
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 5.5h14v3H3zM4.5 8.5V16h11V8.5M8 11.5h4" />
        </svg>
      </button>
    </li>
  );
}
