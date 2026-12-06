"use client";

import { ApiError, type CustomerComponents, toProblem } from "@hayi/api-client";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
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

export type CancelOrderRequest = CustomerComponents["schemas"]["CancelOrderRequest"];

/**
 * `POST /orders/{orderId}/cancel` (API 04 §2, Order §7.6): `200` + the order, now CANCELLED. Too late (CONFIRMED past
 * `selfCancelDeadline`, PREPARING or later) → `409 ORDER_SELF_CANCEL_NOT_ALLOWED`.
 */
export function cancelOrder(api: CustomerClient, orderId: string, body: CancelOrderRequest) {
  return unwrap(api.POST("/orders/{orderId}/cancel", { params: { path: { orderId } }, body }));
}

/** The history filters of D3h screen 9b. */
export type OrderFilter = "all" | "active" | "cancelled";

const FILTER_STATUSES: Record<OrderFilter, CustomerComponents["schemas"]["OrderStatus"][] | undefined> = {
  all: undefined,
  active: ["PENDING", "CONFIRMED", "PREPARING", "READY", "DELIVERING"],
  cancelled: ["CANCELLED"],
};

/**
 * `GET /orders` (API 04 §2): the Customer's history, newest first, one cursor page at a time. `status` is sent as one
 * comma-separated value (`style: form, explode: false` in the spec).
 */
export function ordersInfiniteQuery(api: CustomerClient, filter: OrderFilter) {
  const status = FILTER_STATUSES[filter];
  return infiniteQueryOptions({
    queryKey: ["orders", filter] as const,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET("/orders", {
          params: { query: { ...(status && { status }), ...(pageParam && { cursor: pageParam }), limit: 20 } },
          querySerializer: { array: { style: "form", explode: false } },
        }),
      ),
    getNextPageParam: (page) => page.page.nextCursor ?? undefined,
  });
}

const TERMINAL = new Set(["COMPLETED", "CANCELLED"]);

/** `GET /orders/{orderId}` (API 04 §1): the Customer's own order, refreshed every 30 s until it is finished. */
export function orderQuery(api: CustomerClient, orderId: string, pollMs: number | false = 30_000) {
  return queryOptions({
    queryKey: orderKey(orderId),
    queryFn: () => unwrap(api.GET("/orders/{orderId}", { params: { path: { orderId } } })),
    // Live over SSE (FE #107); polled only while the stream is down, and never once the order is finished.
    refetchInterval: (query) => (pollMs === false || (query.state.data && TERMINAL.has(query.state.data.status)) ? false : pollMs),
  });
}
