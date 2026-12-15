"use client";

import type { CustomerComponents } from "@hayi/api-client";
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

type Schemas = CustomerComponents["schemas"];

/** `POST /uploads` (API 06 §1): a `PAYMENT_EVIDENCE` intent with its pre-signed PUT. */
export function createUpload(api: CustomerClient, body: Schemas["UploadIntentRequest"]) {
  return unwrap(api.POST("/uploads", { body }));
}

/** `POST /uploads/{storedObjectId}/finalize`: the server checks the stored bytes → `ACTIVE` or `QUARANTINED`. */
export function finalizeUpload(api: CustomerClient, storedObjectId: string) {
  return unwrap(api.POST("/uploads/{storedObjectId}/finalize", { params: { path: { storedObjectId } } }));
}

/**
 * `POST …/qr-transactions/{transactionId}/report-transferred` (API 05 §2): the transaction becomes `CUSTOMER_REPORTED`
 * and the Payment waits for Staff; it is never paid by this. Answers the Payment. Sent again → no change (BG4).
 */
export function reportTransferred(api: CustomerClient, orderId: string, transactionId: string, evidenceObjectId: string | null, idempotencyKey: string) {
  return unwrap(
    api.POST("/orders/{orderId}/payment/qr-transactions/{transactionId}/report-transferred", {
      params: { path: { orderId, transactionId }, header: { "Idempotency-Key": idempotencyKey } },
      body: evidenceObjectId ? { evidenceObjectId } : {},
    }),
  );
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
