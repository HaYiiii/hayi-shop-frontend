"use client";

import { ApiError, type CustomerComponents, toProblem } from "@hayi/api-client";
import { queryOptions } from "@tanstack/react-query";
import { type CustomerClient, unwrap } from "../../../lib/customer-api";
import type { OrderPlaced } from "../order-view";

export type CreateOrderRequest = CustomerComponents["schemas"]["CreateOrderRequest"];

/** A new key for one Create Order attempt: a UUID (API README §7, Decision AY). */
export const newIdempotencyKey = () => crypto.randomUUID();

/**
 * `POST /orders` (API 03 §3) with the attempt's `Idempotency-Key`. Sending the same key again returns the first answer
 * with `Idempotent-Replayed: true` (one order, however many times it is sent). Refusals throw `ApiError` (`issues[]` /
 * `pricing` on 422).
 */
export async function placeOrder(api: CustomerClient, body: CreateOrderRequest, idempotencyKey: string): Promise<{ order: OrderPlaced; replayed: boolean }> {
  const { data, error, response } = await api.POST("/orders", { body, params: { header: { "Idempotency-Key": idempotencyKey } } });
  if (!response.ok || !data) throw new ApiError(toProblem(response.status, error));
  return { order: data, replayed: response.headers.get("Idempotent-Replayed") === "true" };
}

export const orderKey = (orderId: string) => ["order", orderId] as const;

const TERMINAL = new Set(["COMPLETED", "CANCELLED"]);

/** `GET /orders/{orderId}` (API 04 §1): the Customer's own order, refreshed every 30 s until it is finished. */
export function orderQuery(api: CustomerClient, orderId: string) {
  return queryOptions({
    queryKey: orderKey(orderId),
    queryFn: () => unwrap(api.GET("/orders/{orderId}", { params: { path: { orderId } } })),
    refetchInterval: (query) => (query.state.data && TERMINAL.has(query.state.data.status) ? false : 30_000),
  });
}
