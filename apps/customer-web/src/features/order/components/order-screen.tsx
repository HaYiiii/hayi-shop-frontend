"use client";

import { formatVnd } from "@hayi/domain-utils";
import { Fragment } from "react";
import { Button, Card, Skeleton, SkeletonGroup, StatusBadge, buttonVariants, cn, focusRing } from "@hayi/ui";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { errorCode, useCustomerApi } from "../../../lib/customer-api";
import { usePublicApi } from "../../../lib/public-query";
import { dayLabel } from "../../fulfillment/pickup-choice";
import { meQuery } from "../../identity/api/session";
import { orderQuery } from "../api/orders";
import { type OrderDetail, orderSteps, statusText } from "../order-view";
import { FALLBACK_POLL_MS, useOrderEvents } from "../use-order-events";
import { paymentQuery } from "../../payment/api/payment";
import {
  type CustomerPayment,
  type CustomerRefund,
  isOpenRefund,
  type PayState,
  payState,
  payStep,
  payText,
  refundMethodText,
  refundText,
  requiredNow,
} from "../../payment/payment-view";
import { CancelOrder } from "./cancel-order";

interface OrderScreenProps {
  orderId: string;
  /** Just placed (from checkout): say so while the shop has not confirmed it. */
  placed?: boolean;
}

/**
 * D3h screen 7b: one of the Customer's orders (API 04 §1), pay at store. Live over SSE, polled while the stream is down.
 * "Huỷ đơn" when the server allows it (FE #95).
 */
export function OrderScreen({ orderId, placed = false }: OrderScreenProps) {
  const api = useCustomerApi();
  const me = useQuery(meQuery(api));
  const stream = useOrderEvents(Boolean(me.data));
  const poll = stream === "live" ? false : FALLBACK_POLL_MS;
  const order = useQuery({ ...orderQuery(api, orderId, poll), enabled: Boolean(me.data) });
  const data = order.data;
  // A QR order's prepayment (D3j screen 7d, API 05 §2), and the refunds of any order the shop took money for (D3k 7e).
  const finished = data?.status === "COMPLETED" || data?.status === "CANCELLED";
  const payment = useQuery({
    ...paymentQuery(api, orderId),
    // A finished order still moves while a refund is open, or while a paid cancelled order waits for its system
    // refund (G6). Polled only while the stream is down.
    refetchInterval: (query) => {
      const refunds = query.state.data?.refunds ?? [];
      const awaitingRefund = data?.status === "CANCELLED" && data.payment.paidAmount > 0 && refunds.length === 0;
      return !finished || awaitingRefund || refunds.some(isOpenRefund) ? poll : false;
    },
    enabled: data?.payment.method === "MANUAL_QR_TRANSFER" || (data?.payment.paidAmount ?? 0) > 0,
  });

  return (
    <div className="mx-auto grid min-h-dvh w-full max-w-content grid-rows-[auto_1fr] bg-cream">
      <header className="flex items-center gap-2 border-b border-line bg-paper py-2 pr-4 pl-1">
        <Link href="/orders" aria-label="Về danh sách đơn" className={cn("grid size-11 place-items-center rounded-full text-ink", focusRing)}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20">
            <path d="M12.5 4.5 7 10l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </Link>
        <h1 className="text-title">
          {data ? (
            <>
              Đơn <span className="tabular-nums">{data.orderCode}</span>
            </>
          ) : (
            "Đơn hàng"
          )}
        </h1>
      </header>
      <main className="grid content-start gap-3.5 p-4">
        {me.isSuccess && me.data === null ? (
          <div className="grid justify-items-start gap-3">
            <p className="text-body">Bạn cần đăng nhập để xem đơn.</p>
            <Link href={`/login?next=${encodeURIComponent(`/orders/${orderId}`)}`} className={cn(buttonVariants({ density: "touch" }), "no-underline")}>
              Đăng nhập
            </Link>
          </div>
        ) : me.isError ? (
          <div role="alert" className="grid justify-items-start gap-2">
            <p className="text-body">Chưa tải được đơn. Kiểm tra kết nối rồi thử lại.</p>
            <Button variant="outline" density="compact" onClick={() => void me.refetch()}>
              Thử lại
            </Button>
          </div>
        ) : order.isError ? (
          <div role="alert" className="grid justify-items-start gap-2">
            <p className="text-body">
              {errorCode(order.error) === "ORDER_NOT_FOUND" ? "Không tìm thấy đơn này trong tài khoản của bạn." : "Chưa tải được đơn. Kiểm tra kết nối rồi thử lại."}
            </p>
            {errorCode(order.error) === "ORDER_NOT_FOUND" ? null : (
              <Button variant="outline" density="compact" onClick={() => void order.refetch()}>
                Thử lại
              </Button>
            )}
          </div>
        ) : !data ? (
          <SkeletonGroup label="Đang tải đơn…" className="grid gap-3.5">
            <Skeleton className="h-32 rounded-lg" />
            <Skeleton className="h-24 rounded-lg" />
            <Skeleton className="h-48 rounded-lg" />
          </SkeletonGroup>
        ) : (
          <OrderDetails order={data} placed={placed} payment={payment.data ?? null} />
        )}
      </main>
    </div>
  );
}

function OrderDetails({ order, placed, payment }: { order: OrderDetail; placed: boolean; payment: CustomerPayment | null }) {
  const status = statusText(order.status);
  const { fulfillment } = order;
  const slot = fulfillment.slotStart ? [fulfillment.slotStart, fulfillment.slotEnd].filter(Boolean).join(" – ") : "Sớm nhất";
  const tz = order.branch.timezone;
  const pay = payment?.method === "MANUAL_QR_TRANSFER" ? payState(payment) : null;
  const cancelled = order.status === "CANCELLED";
  const cancelledAt = cancelled ? (order.timeline.findLast((t) => t.status === "CANCELLED")?.at ?? null) : null;
  // Money the shop took and may give back (D3k screen 7e): one card with what was paid, what was refunded and, while
  // the order goes on, the server's `outstandingAmount` (a refund never raises it: Decision BL1, API 05 §1).
  const moneyBack = (cancelled && order.payment.paidAmount > 0) || order.payment.refundedAmount > 0;
  const steps = orderSteps(order.status, order.timeline, payment && pay && order.status !== "CANCELLED" ? payStep(pay, payment, tz) : null);
  // D3o 7f: the discounts kept on the order as placed.
  const discounted = order.discounts.length > 0;
  return (
    <>
      {placed && order.status === "PENDING" ? (
        <p role="status" className="rounded-md bg-success-soft px-3 py-2.5 text-body font-medium">
          Đã đặt đơn. Tiệm sẽ xác nhận trong ít phút.
        </p>
      ) : null}

      <Card aria-labelledby="pickup-label" role="region" className="gap-1.5">
        <div className="flex items-center gap-2">
          <span id="pickup-label" className="text-body text-ink-muted">
            {cancelled ? "Giờ lấy (đã huỷ)" : "Lấy lúc"}
          </span>
          <StatusBadge tone={status.tone} className="ml-auto">
            {status.label}
          </StatusBadge>
        </div>
        <span className={cn("text-display-lg font-semibold tabular-nums", cancelled && "text-ink-muted line-through")}>{slot}</span>
        <span className="text-body font-medium break-words">{`${dayLabel(fulfillment.requestedDate)} · ${order.branch.name}`}</span>
      </Card>

      {moneyBack ? (
        <PaidCard order={order} payment={payment} />
      ) : order.payment.method === "PAY_AT_STORE" ? (
        <Card aria-labelledby="pay-label" role="region" className="gap-1">
          <h2 id="pay-label" className="text-body-lg font-semibold">
            Trả tại quầy
          </h2>
          <p className="flex justify-between text-body-lg font-semibold">
            <span>Cần trả khi lấy</span>
            <span className="tabular-nums">{formatVnd(order.payment.outstandingAmount)}</span>
          </p>
          <p className="text-body text-ink-muted">Đọc mã đơn ở quầy, trả tiền mặt hoặc thẻ khi nhận nước.</p>
        </Card>
      ) : payment && pay ? (
        <QrPaymentCard payment={payment} state={pay} timeZone={tz} />
      ) : null}

      {payment && payment.refunds.length > 0 ? (
        <RefundCard refunds={payment.refunds} branch={order.branch} cancelledAt={cancelledAt} timeZone={tz} />
      ) : null}

      {order.status !== "CANCELLED" ? (
        <Card aria-labelledby="steps-label" role="region">
          <h2 id="steps-label" className="text-body-lg font-semibold">
            Tiến độ
          </h2>
          <ol className="grid">
            {steps.map((step, i) => (
              <li key={step.label} className="relative grid grid-cols-[24px_minmax(0,1fr)_auto] items-start gap-3 pb-3.5 text-body font-medium">
                {i < steps.length - 1 ? (
                  <span aria-hidden="true" className={cn("absolute top-[22px] bottom-0 left-[11px] w-0.5", step.state === "done" ? "bg-matcha-700" : "bg-line")} />
                ) : null}
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid size-6 place-items-center rounded-full border-2 bg-paper text-matcha-700",
                    step.state === "done" && "border-matcha-700",
                    step.state === "now" && "border-matcha-700 bg-matcha-700 shadow-[inset_0_0_0_4px_var(--color-paper)]",
                    step.state === "todo" && "border-line-strong",
                  )}
                >
                  {step.state === "done" ? (
                    <svg width="14" height="14" viewBox="0 0 20 20">
                      <path d="M4.5 10.5l3.5 3.5 7.5-8" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  ) : null}
                </span>
                <span className={cn(step.state === "todo" && "text-ink-muted")}>
                  {step.label}
                  <span className="sr-only">{step.state === "done" ? " (xong)" : step.state === "now" ? " (đang tới)" : ""}</span>
                </span>
                <span className="text-ink-muted tabular-nums">{step.at ?? ""}</span>
              </li>
            ))}
          </ol>
        </Card>
      ) : null}

      <Card aria-label="Món" role="region" className="gap-1">
        <ul className="grid gap-1">
          {order.items.map((item) => (
            <li key={item.orderItemId} className="text-body font-medium break-words">
              {`${item.quantity} × ${item.productName}`}
              <span className="text-ink-muted">{[item.variantName, ...item.options.map((o) => o.optionItemName)].filter(Boolean).map((t) => ` · ${t}`).join("")}</span>
              {discounted ? <ItemDiscount item={item} /> : null}
            </li>
          ))}
        </ul>
      </Card>

      {discounted ? <OrderMoney order={order} /> : null}

      <CancelOrder order={order} />
    </>
  );
}

/** D3o 7f: what came off this item (server amounts), and what it costs now. */
function ItemDiscount({ item }: { item: OrderDetail["items"][number] }) {
  const parts = [
    item.productDiscountAmount > 0 ? `Giảm theo món −${formatVnd(item.productDiscountAmount)}` : null,
    item.orderDiscountAllocated > 0 ? `phần giảm đơn −${formatVnd(item.orderDiscountAllocated)}` : null,
  ].filter(Boolean);
  return (
    <span className="mt-0.5 flex justify-between gap-3 text-caption font-normal">
      <span className={parts.length > 0 ? "text-matcha-700" : "text-ink-muted"}>{parts.length > 0 ? parts.join(" · ") : "Không giảm"}</span>
      <span className="tabular-nums">
        {item.netLineTotal !== item.grossLineTotal ? (
          <s className="mr-1.5 text-ink-muted">
            <span className="sr-only">Giá gốc </span>
            {formatVnd(item.grossLineTotal)}
          </s>
        ) : null}
        {formatVnd(item.netLineTotal)}
      </span>
    </span>
  );
}

/** D3o 7f "Tiền đơn": the items, each discount as placed, and the total (all server amounts). */
function OrderMoney({ order }: { order: OrderDetail }) {
  const count = order.items.reduce((n, i) => n + i.quantity, 0);
  return (
    <Card role="region" aria-labelledby="h-order-money" className="gap-2">
      <h2 id="h-order-money" className="text-body-lg font-semibold">
        Tiền đơn
      </h2>
      <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 text-body">
        <dt className="text-ink-muted">{`Tiền món (${count} món)`}</dt>
        <dd className="text-right tabular-nums">{formatVnd(order.totals.grossProductSubtotal)}</dd>
        {order.discounts.map((d, i) => (
          <Fragment key={`${d.promotionName}-${i}`}>
            <dt className="min-w-0 break-words">{d.promotionName}</dt>
            <dd className="text-right font-medium text-matcha-700 tabular-nums">{`−${formatVnd(d.amount)}`}</dd>
          </Fragment>
        ))}
        <dt className="font-semibold">Tổng</dt>
        <dd className="text-right font-semibold tabular-nums">{formatVnd(order.totals.grandTotal)}</dd>
      </dl>
      <p className="text-caption text-ink-muted">Mức giảm được giữ đúng như lúc đặt, kể cả khi khuyến mãi đổi hoặc kết thúc sau đó.</p>
    </Card>
  );
}

/** D3j screen 7d: where the QR prepayment stands, from the server's Payment. */
function QrPaymentCard({ payment, state, timeZone }: { payment: CustomerPayment; state: PayState; timeZone: string }) {
  const text = payText(state, payment, timeZone);
  const row = "flex justify-between gap-3 text-body";
  return (
    <Card aria-labelledby="qr-pay-label" role="region" className="gap-1.5">
      <div className="flex items-center gap-2">
        <h2 id="qr-pay-label" className="text-body-lg font-semibold">
          Chuyển khoản QR
        </h2>
        <StatusBadge tone={text.tone} className="ml-auto">
          {text.label}
        </StatusBadge>
      </div>
      <p className={row}>
        <span className="text-ink-muted">Cần trả trước</span>
        <b className="font-semibold tabular-nums">{formatVnd(requiredNow(payment))}</b>
      </p>
      <p className={row}>
        <span className="text-ink-muted">Tiệm đã nhận</span>
        <b className="font-semibold tabular-nums">{formatVnd(payment.verifiedNetPaidAmount)}</b>
      </p>
      {state === "deposit" ? (
        <p className={row}>
          <span className="text-ink-muted">Trả tại quầy khi lấy</span>
          <b className="font-semibold tabular-nums">{formatVnd(payment.outstandingAmount)}</b>
        </p>
      ) : null}
      {/* Announced when the shop's check changes it (the badge says the same in fewer words). */}
      <p aria-live="polite" className="text-body text-ink-muted">
        {text.note}
      </p>
      {state === "unpaid" ? (
        <Link href={`/orders/${encodeURIComponent(payment.orderId)}/pay`} className={cn(buttonVariants({ block: true }), "no-underline")}>
          Thanh toán ngay
        </Link>
      ) : null}
    </Card>
  );
}

/**
 * D3k screen 7e "Thanh toán": an order the shop took money for and gave (or will give) some back. It shows what was
 * paid, what came back and, while the order goes on, what is still due at pickup: the server's `outstandingAmount`,
 * which a refund never raises (Decision BL1, API 05 §1).
 */
function PaidCard({ order, payment }: { order: OrderDetail; payment: CustomerPayment | null }) {
  // The Payment when loaded (it moves first on payment.changed), else the order's summary of it.
  const { method, paidAmount, refundedAmount, payableAmount, outstandingAmount } = payment ?? order.payment;
  const cancelled = order.status === "CANCELLED";
  // Picking up is still ahead: only then is there anything to say about paying at the counter.
  const pickupAhead = !cancelled && order.status !== "COMPLETED";
  const row = "flex justify-between gap-3 text-body";
  const all = refundedAmount >= paidAmount;
  const note = cancelled
    ? // Until the refunds are known, say nothing rather than something wrong (the card is announced).
      // G6 always creates a refund on cancel: no refund yet means a Payment from before the cancel.
      !payment || payment.refunds.length === 0
      ? null
      : payment.refunds.some(isOpenRefund)
        ? "Đơn đã huỷ. Tiệm đang hoàn lại tiền, xem mục Hoàn tiền."
        : all
          ? "Đơn đã huỷ. Tiệm đã hoàn lại toàn bộ tiền bạn đã trả."
          : "Đơn đã huỷ. Gọi tiệm nếu bạn cần hỏi về số tiền chưa hoàn."
    : [
        all ? "Tiệm đã hoàn lại toàn bộ tiền bạn đã trả." : "Tiệm đã hoàn lại cho bạn một phần.",
        pickupAhead && outstandingAmount === 0 ? "Không cần trả thêm khi lấy nước." : null,
      ]
        .filter(Boolean)
        .join(" ");
  return (
    <Card aria-labelledby="paid-label" role="region" aria-live="polite" className="gap-1.5">
      <div className="flex items-center gap-2">
        <h2 id="paid-label" className="text-body-lg font-semibold">
          Thanh toán
        </h2>
        <StatusBadge tone="success" className="ml-auto">
          {paidAmount >= payableAmount ? "Đã nhận đủ" : "Đã nhận tiền cọc"}
        </StatusBadge>
      </div>
      <p className={row}>
        <span className="text-ink-muted">{method === "MANUAL_QR_TRANSFER" ? "Bạn đã trả (QR)" : "Bạn đã trả"}</span>
        <b className="font-semibold tabular-nums">{formatVnd(paidAmount)}</b>
      </p>
      <p className={row}>
        <span className="text-ink-muted">Đã hoàn lại</span>
        <b className="font-semibold tabular-nums">{formatVnd(refundedAmount)}</b>
      </p>
      {pickupAhead && outstandingAmount > 0 ? (
        <p className="flex justify-between gap-3 text-body-lg font-semibold">
          <span>Còn phải trả khi lấy</span>
          <span className="tabular-nums">{formatVnd(outstandingAmount)}</span>
        </p>
      ) : null}
      {note ? <p className="text-body text-ink-muted">{note}</p> : null}
    </Card>
  );
}

/**
 * D3k screen 7e: each refund of the order in plain words, its amount and how the money goes back. Staff reasons and
 * names are not the customer's (API 05 §1 `CustomerRefund`). Announced when the shop moves it.
 */
function RefundCard({
  refunds,
  branch,
  cancelledAt,
  timeZone,
}: {
  refunds: CustomerRefund[];
  branch: OrderDetail["branch"];
  cancelledAt: string | null;
  timeZone: string;
}) {
  const row = "flex justify-between gap-3 text-body";
  const single = refunds.length === 1;
  const texts = refunds.map((r) => refundText(r, { cancelledAt, timeZone }));
  return (
    <Card aria-labelledby="refund-label" role="region" aria-live="polite" className="gap-3">
      <div className="flex items-center gap-2">
        <h2 id="refund-label" className="text-body-lg font-semibold">
          Hoàn tiền
        </h2>
        {single ? (
          <StatusBadge tone={texts[0]!.tone} className="ml-auto">
            {texts[0]!.label}
          </StatusBadge>
        ) : null}
      </div>
      {refunds.map((refund, i) => {
        const text = texts[i]!;
        return (
          <div key={refund.refundId} className={cn("grid gap-1.5", !single && i > 0 && "border-t border-line pt-3")}>
            {single ? null : (
              <div className="flex items-center gap-2">
                <span className="text-body text-ink-muted tabular-nums" translate="no">
                  {refund.refundCode}
                </span>
                <StatusBadge tone={text.tone} className="ml-auto">
                  {text.label}
                </StatusBadge>
              </div>
            )}
            <p className={row}>
              <span className="text-ink-muted">Số tiền hoàn</span>
              <b className="font-semibold tabular-nums">{formatVnd(refund.amount)}</b>
            </p>
            <p className={row}>
              <span className="text-ink-muted">Cách hoàn</span>
              <span>{refundMethodText(refund.method)}</span>
            </p>
            <p className="text-body">{text.note}</p>
          </div>
        );
      })}
      {texts.some((t) => t.callShop) ? <CallShop branch={branch} /> : null}
    </Card>
  );
}

/** "Gọi tiệm …" with the shop's phone from the public Branch (API 02 §1); nothing while it is unknown. */
function CallShop({ branch }: { branch: OrderDetail["branch"] }) {
  const publicApi = usePublicApi();
  const shop = useQuery({
    queryKey: ["branch", branch.branchId],
    queryFn: async () => (await publicApi.GET("/branches/{branchId}", { params: { path: { branchId: branch.branchId } } })).data ?? null,
    staleTime: 300_000,
  });
  const phone = shop.data?.phone;
  if (!phone) return null;
  return (
    <a href={`tel:${phone}`} className={cn(buttonVariants({ variant: "outline", density: "touch", block: true }), "no-underline")}>
      {`Gọi tiệm ${branch.name}`}
    </a>
  );
}
