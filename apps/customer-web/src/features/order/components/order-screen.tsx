"use client";

import { formatVnd } from "@hayi/domain-utils";
import { Button, Card, Skeleton, SkeletonGroup, StatusBadge, buttonVariants, cn, focusRing } from "@hayi/ui";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { errorCode, useCustomerApi } from "../../../lib/customer-api";
import { dayLabel } from "../../fulfillment/pickup-choice";
import { meQuery } from "../../identity/api/session";
import { orderQuery } from "../api/orders";
import { type OrderDetail, orderSteps, statusText } from "../order-view";
import { FALLBACK_POLL_MS, useOrderEvents } from "../use-order-events";
import { paymentQuery } from "../../payment/api/payment";
import { type CustomerPayment, type PayState, payState, payStep, payText, requiredNow } from "../../payment/payment-view";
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
  // A QR order's prepayment (D3j screen 7d, API 05 §2).
  const finished = data?.status === "COMPLETED" || data?.status === "CANCELLED";
  const payment = useQuery({ ...paymentQuery(api, orderId, finished ? false : poll), enabled: data?.payment.method === "MANUAL_QR_TRANSFER" });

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
  const pay = payment ? payState(payment) : null;
  const steps = orderSteps(order.status, order.timeline, payment && pay && order.status !== "CANCELLED" ? payStep(pay, payment, tz) : null);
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
            Lấy lúc
          </span>
          <StatusBadge tone={status.tone} className="ml-auto">
            {status.label}
          </StatusBadge>
        </div>
        <span className="text-display-lg font-semibold tabular-nums">{slot}</span>
        <span className="text-body font-medium break-words">{`${dayLabel(fulfillment.requestedDate)} · ${order.branch.name}`}</span>
      </Card>

      {order.payment.method === "PAY_AT_STORE" ? (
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
      ) : null}

      {payment && pay ? <QrPaymentCard payment={payment} state={pay} timeZone={tz} /> : null}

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
            </li>
          ))}
        </ul>
      </Card>

      <CancelOrder order={order} />
    </>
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
