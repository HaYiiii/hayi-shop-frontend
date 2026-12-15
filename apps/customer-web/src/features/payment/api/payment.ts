"use client";

import { queryOptions } from "@tanstack/react-query";
import { type CustomerClient, unwrap } from "../../../lib/customer-api";

export const paymentKey = (orderId: string) => ["order", orderId, "payment"] as const;

/**
 * `GET /orders/{orderId}/payment` (API 05 §2): the Payment of the Customer's own order. Under the order's key, so an
 * `order.changed` event reloads it with the order (`use-order-events.ts`); polled like the order while the stream is down.
 */
export function paymentQuery(api: CustomerClient, orderId: string, pollMs: number | false = false) {
  return queryOptions({
    queryKey: paymentKey(orderId),
    queryFn: () => unwrap(api.GET("/orders/{orderId}/payment", { params: { path: { orderId } } })),
    refetchInterval: pollMs,
  });
}

/**
 * `POST /orders/{orderId}/payment/qr-transactions` (API 05 §2, BF2): the QR still valid (`200`) or a new one (`201`).
 * One `Idempotency-Key` per attempt, so a resent request opens no second transaction.
 */
export function createQr(api: CustomerClient, orderId: string, idempotencyKey: string) {
  return unwrap(
    api.POST("/orders/{orderId}/payment/qr-transactions", { params: { path: { orderId }, header: { "Idempotency-Key": idempotencyKey } } }),
  );
}
