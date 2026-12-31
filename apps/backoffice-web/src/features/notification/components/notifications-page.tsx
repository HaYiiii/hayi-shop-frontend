import { Button, EmptyState, Skeleton, SkeletonGroup, Table, cn } from "@hayi/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useApi } from "../../../lib/api";
import { FALLBACK_POLL_MS } from "../../order/hooks/use-branch-events";
import { type NotificationTab, notificationsInfiniteQuery, unreadCountQuery } from "../api/notifications";
import { noticeTime, typeLabel } from "../notification-view";
import { useNotificationActions } from "../use-notification-actions";
import { useNotificationStream } from "../use-notification-events";
import { NotificationLink } from "./notification-link";

const TABS: { id: NotificationTab; label: string }[] = [
  { id: "unread", label: "Chưa đọc" },
  { id: "all", label: "Tất cả" },
  { id: "archived", label: "Đã lưu trữ" },
];

const EMPTY: Record<NotificationTab, string> = {
  unread: "Bạn đã đọc hết thông báo",
  all: "Chưa có thông báo nào",
  archived: "Chưa có tin đã lưu trữ",
};

/**
 * D3m screen 49 (FE #174, API 15 §1): the signed-in Staff user's notifications as a table, newest first, a cursor page
 * at a time; the tab is in the URL. Opening one marks it read; "Đã đọc" and "Lưu trữ" act on one row. The list
 * reloads live through the frame's stream (`notification.created`), and polls while that is down or store-wide.
 */
export function NotificationsPage({ tab }: { tab: NotificationTab }) {
  const api = useApi();
  const poll = useNotificationStream() === "down" ? FALLBACK_POLL_MS : false;
  const list = useInfiniteQuery({ ...notificationsInfiniteQuery(api, tab), refetchInterval: poll });
  const count = useQuery({ ...unreadCountQuery(api), refetchInterval: poll });
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 5_000);
    return () => clearTimeout(timer);
  }, [notice]);
  const { read, archive, readAll } = useNotificationActions(setNotice);
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const unread = count.data ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-heading-lg">Thông báo</h1>
        <span className="text-body text-ink-muted">Tin gửi cho bạn</span>
        <Button variant="outline" className="ml-auto" disabled={unread === 0 || readAll.isPending} onClick={() => readAll.mutate()}>
          Đánh dấu tất cả đã đọc
        </Button>
      </div>

      <nav aria-label="Lọc thông báo" className="flex gap-1 border-b border-line">
        {TABS.map((t) => (
          <Link
            key={t.id}
            to="/notifications"
            search={t.id === "unread" ? {} : { tab: t.id }}
            // Exact search: `{}` (Chưa đọc) would otherwise match `?tab=all` too and mark both tabs current.
            activeOptions={{ exact: true }}
            aria-current={t.id === tab ? "page" : undefined}
            className={cn(
              "-mb-px inline-flex min-h-10 items-center gap-1.5 border-b-2 border-transparent px-3 text-body font-medium text-ink-muted no-underline hover:text-ink",
              "aria-[current=page]:border-matcha-700 aria-[current=page]:font-semibold aria-[current=page]:text-matcha-700",
              "focus-visible:outline-2 focus-visible:outline-focus",
            )}
          >
            {t.label}
            {t.id === "unread" && unread > 0 ? (
              <span className="rounded-pill bg-sunken px-2 text-caption text-ink-muted tabular-nums">
                <span className="sr-only">: </span>
                {unread}
              </span>
            ) : null}
          </Link>
        ))}
      </nav>

      {list.isError ? (
        <div role="alert" className="grid justify-items-start gap-2">
          <p className="text-body">Không tải được thông báo. Kiểm tra kết nối rồi thử lại.</p>
          <Button variant="outline" density="compact" onClick={() => void list.refetch()}>
            Thử lại
          </Button>
        </div>
      ) : !list.data ? (
        <SkeletonGroup label="Đang tải thông báo…" className="grid gap-2">
          <Skeleton className="h-14 rounded-md" />
          <Skeleton className="h-14 rounded-md" />
        </SkeletonGroup>
      ) : items.length === 0 ? (
        <EmptyState.Root className="mt-6">
          <EmptyState.Title>{EMPTY[tab]}</EmptyState.Title>
          <EmptyState.Body>Nhắc duyệt thanh toán và tóm tắt hết hàng của chi nhánh bạn phụ trách hiện ở đây.</EmptyState.Body>
        </EmptyState.Root>
      ) : (
        <>
          <Table.Root aria-label={`Thông báo: ${TABS.find((t) => t.id === tab)?.label ?? ""}`}>
            <Table.Head>
              <Table.Row>
                <Table.HeaderCell scope="col">Thông báo</Table.HeaderCell>
                <Table.HeaderCell scope="col">Loại</Table.HeaderCell>
                <Table.HeaderCell scope="col" numeric>
                  Lúc
                </Table.HeaderCell>
                <Table.HeaderCell scope="col" className="text-right">
                  Thao tác
                </Table.HeaderCell>
              </Table.Row>
            </Table.Head>
            <Table.Body>
              {items.map((n) => {
                const isUnread = n.state === "UNREAD";
                return (
                  <Table.Row key={n.notificationId}>
                    <Table.Cell>
                      <div className="grid grid-cols-[8px_1fr] gap-x-2">
                        <span className={cn("mt-2 size-2 rounded-pill", isUnread && "bg-matcha-700")}>
                          {isUnread ? <span className="sr-only">Chưa đọc:</span> : null}
                        </span>
                        <NotificationLink
                          notification={n}
                          onOpen={() => (isUnread ? read.mutate(n.notificationId) : undefined)}
                          className={cn("text-ink break-words", isUnread ? "font-semibold" : "font-medium")}
                        >
                          {n.title}
                        </NotificationLink>
                        <span className="col-start-2 text-label text-ink-muted break-words">{n.body}</span>
                      </div>
                    </Table.Cell>
                    <Table.Cell className="whitespace-nowrap">
                      {/* D3m screen 49: an outlined chip, small caps. */}
                      <span className="inline-block rounded-sm border border-ink-subtle px-2 py-0.5 text-[11px] leading-4 font-semibold tracking-[.06em] text-ink-muted uppercase">
                        {typeLabel(n.type)}
                      </span>
                    </Table.Cell>
                    <Table.Cell numeric className="whitespace-nowrap">
                      <time dateTime={n.createdAt}>{noticeTime(n.createdAt)}</time>
                    </Table.Cell>
                    <Table.Cell className="text-right whitespace-nowrap">
                      {isUnread ? (
                        <Button variant="ghost" density="compact" aria-label={`Đã đọc: ${n.title}`} onClick={() => read.mutate(n.notificationId)}>
                          Đã đọc
                        </Button>
                      ) : null}
                      {n.state !== "ARCHIVED" ? (
                        <Button
                          variant="ghost"
                          density="compact"
                          aria-label={`Lưu trữ: ${n.title}`}
                          disabled={archive.isPending && archive.variables === n.notificationId}
                          onClick={() => archive.mutate(n.notificationId)}
                        >
                          Lưu trữ
                        </Button>
                      ) : null}
                    </Table.Cell>
                  </Table.Row>
                );
              })}
            </Table.Body>
          </Table.Root>
          {list.hasNextPage ? (
            <Button variant="outline" className="self-center" busy={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
              {list.isFetchingNextPage ? "Đang tải thêm…" : "Xem thêm"}
            </Button>
          ) : null}
        </>
      )}

      <p
        role="status"
        aria-live="polite"
        className={cn("fixed right-6 bottom-6 z-20 rounded-lg bg-ink px-4 py-3 text-body font-medium text-paper shadow-overlay", !notice && "sr-only")}
      >
        {notice}
      </p>
    </div>
  );
}
