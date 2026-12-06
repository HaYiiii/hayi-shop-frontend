"use client";

import { formatVnd } from "@hayi/domain-utils";
import { Button, Card, EmptyState, Skeleton, SkeletonGroup, StatusBadge, buttonVariants, cn, focusRing } from "@hayi/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useCustomerApi } from "../../../lib/customer-api";
import { meQuery } from "../../identity/api/session";
import { type OrderFilter, ordersInfiniteQuery } from "../api/orders";
import { type OrderSummary, historyLine, isActive, shortStatus, statusText } from "../order-view";
import { FALLBACK_POLL_MS, useOrderEvents } from "../use-order-events";

const FILTERS: { id: OrderFilter; label: string }[] = [
  { id: "all", label: "Tất cả" },
  { id: "active", label: "Đang hoạt động" },
  { id: "cancelled", label: "Đã huỷ" },
];

const filterHref = (filter: OrderFilter) => (filter === "all" ? "/orders" : `/orders?filter=${filter}`);

/**
 * D3h screen 9b: the signed-in Customer's orders (API 04 §2), newest first, a cursor page at a time. The filter is in
 * the URL (links), so it can be shared and survives a reload. "Tất cả" groups active orders above past ones.
 */
export function OrdersScreen({ filter }: { filter: OrderFilter }) {
  const api = useCustomerApi();
  const me = useQuery(meQuery(api));
  const stream = useOrderEvents(Boolean(me.data));
  const orders = useInfiniteQuery({
    ...ordersInfiniteQuery(api, filter),
    enabled: Boolean(me.data),
    refetchInterval: stream === "down" ? FALLBACK_POLL_MS : false,
  });
  const items = orders.data?.pages.flatMap((p) => p.items) ?? [];
  const active = items.filter((o) => isActive(o.status));
  const past = items.filter((o) => !isActive(o.status));

  return (
    <main className="mx-auto grid w-full max-w-content content-start gap-3 px-4 pt-4 pb-24">
      <h1 className="font-display text-display-lg">Đơn của tôi</h1>
      <nav aria-label="Lọc theo trạng thái" className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Link
            key={f.id}
            href={filterHref(f.id)}
            aria-current={f.id === filter ? "page" : undefined}
            className={cn(
              "inline-flex h-9 items-center rounded-pill border border-line-strong bg-paper px-3 text-label font-medium text-ink no-underline hover:bg-sunken",
              "aria-[current=page]:border-matcha-700 aria-[current=page]:bg-matcha-700 aria-[current=page]:text-on-primary",
              focusRing,
            )}
          >
            {f.label}
          </Link>
        ))}
      </nav>

      {me.isSuccess && me.data === null ? (
        <div className="grid justify-items-start gap-3">
          <p className="text-body">Bạn cần đăng nhập để xem đơn.</p>
          <Link href={`/login?next=${encodeURIComponent(filterHref(filter))}`} className={cn(buttonVariants({ density: "touch" }), "no-underline")}>
            Đăng nhập
          </Link>
        </div>
      ) : me.isError || orders.isError ? (
        <div role="alert" className="grid justify-items-start gap-2">
          <p className="text-body">Chưa tải được đơn. Kiểm tra kết nối rồi thử lại.</p>
          {/* The sign-in check failing leaves the list off: try that first. */}
          <Button variant="outline" density="compact" onClick={() => void (me.isError ? me.refetch() : orders.refetch())}>
            Thử lại
          </Button>
        </div>
      ) : !orders.data ? (
        <SkeletonGroup label="Đang tải đơn…" className="grid gap-3">
          <Skeleton className="h-24 rounded-lg" />
          <Skeleton className="h-24 rounded-lg" />
        </SkeletonGroup>
      ) : items.length === 0 ? (
        <EmptyState.Root className="mt-10">
          <EmptyState.Title>{filter === "all" ? "Bạn chưa có đơn nào" : "Không có đơn nào ở mục này"}</EmptyState.Title>
          <EmptyState.Body>Chọn một ly matcha hay houjicha, hẹn giờ lấy và trả tại quầy.</EmptyState.Body>
          <Link href="/" className={cn(buttonVariants(), "no-underline")}>
            Xem menu
          </Link>
        </EmptyState.Root>
      ) : (
        <>
          {filter === "all" ? (
            <>
              {active.length > 0 ? <OrderGroup title="Đang hoạt động" orders={active} /> : null}
              {past.length > 0 ? <OrderGroup title="Trước đây" orders={past} /> : null}
            </>
          ) : (
            <OrderGroup title={FILTERS.find((f) => f.id === filter)?.label ?? ""} orders={items} hideTitle />
          )}
          {orders.hasNextPage ? (
            <Button variant="outline" block busy={orders.isFetchingNextPage} onClick={() => void orders.fetchNextPage()}>
              {orders.isFetchingNextPage ? "Đang tải thêm…" : "Xem thêm đơn"}
            </Button>
          ) : null}
        </>
      )}
    </main>
  );
}

function OrderGroup({ title, orders, hideTitle = false }: { title: string; orders: OrderSummary[]; hideTitle?: boolean }) {
  return (
    <section aria-label={title} className="grid gap-2">
      {hideTitle ? null : <h2 className="text-label font-semibold tracking-wide text-ink-muted uppercase">{title}</h2>}
      <Card className="gap-0 p-0">
        <ul className="grid divide-y divide-line">
          {orders.map((order) => (
            <li key={order.orderId}>
              <Link href={`/orders/${encodeURIComponent(order.orderId)}`} className={cn("grid gap-1 px-4 py-3.5 text-ink no-underline hover:bg-sunken", focusRing)}>
                <span className="flex items-center gap-2">
                  <span className="text-body-lg font-semibold tabular-nums">{order.orderCode}</span>
                  <StatusBadge tone={statusText(order.status).tone} className="ml-auto">
                    {shortStatus(order.status)}
                  </StatusBadge>
                </span>
                <span className="text-body text-ink-muted break-words">{historyLine(order)}</span>
                {order.status !== "CANCELLED" ? <span className="text-body font-medium tabular-nums">{`Tổng ${formatVnd(order.grandTotal)}`}</span> : null}
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}
