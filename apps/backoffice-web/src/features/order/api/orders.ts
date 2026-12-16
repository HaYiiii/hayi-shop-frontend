import type { BackofficeComponents } from "@hayi/api-client";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { type BackofficeClient, unwrap } from "../../../lib/api";

type Schemas = BackofficeComponents["schemas"];
export type OrderBoardItem = Schemas["OrderBoardItem"];
export type OrderBoardPage = Schemas["OrderBoardPage"];
export type BranchOrderDetail = Schemas["BranchOrderDetail"];
export type OrderStatus = Schemas["OrderStatus"];
export type StaffOrderAction = Schemas["StaffOrderAction"];
export type SettlementStatus = Schemas["SettlementStatus"];
export type PaymentMethod = Schemas["OrderBoardPayment"]["method"];

export const ORDER_PAGE_SIZE = 50;

/** List parameters of the order endpoints are `style: form, explode: false` (`status=PENDING,CONFIRMED`). */
export const commaArrays = { array: { style: "form", explode: false } } as const;

/** The Board's state, kept in the URL (API 04 §3.1). Defaults are left out: SLOT view, today, page 0. */
export interface BoardFilters {
  view?: "STATUS";
  status?: OrderStatus;
  date?: string;
  /** `slotStart` (`HH:mm`) of one slot. */
  slot?: string;
  /** Payment settlement filter: not paid yet, or paid. */
  pay?: "UNPAID" | "PARTIALLY_PAID" | "PAID";
  q?: string;
  page?: number;
}

export const orderKeys = {
  all: (branchId: string) => ["branches", branchId, "orders"] as const,
  board: (branchId: string, filters: BoardFilters, date: string) =>
    [...orderKeys.all(branchId), "board", { ...filters, date }] as const,
  detail: (branchId: string, orderId: string) => [...orderKeys.all(branchId), "detail", orderId] as const,
};

/** `GET /branches/{branchId}/orders`: `date` is the filter's day or the Branch's today. */
export function boardQuery(api: BackofficeClient, branchId: string, filters: BoardFilters, date: string, refetchInterval = 60_000) {
  const { view, status, slot, pay, q, page } = filters;
  return queryOptions({
    queryKey: orderKeys.board(branchId, filters, date),
    queryFn: () =>
      unwrap(
        api.GET("/branches/{branchId}/orders", {
          params: {
            path: { branchId },
            query: {
              view: view ?? "SLOT",
              requestedDate: date,
              size: ORDER_PAGE_SIZE,
              ...(status && { status: [status] }),
              ...(slot && { slotStart: slot }),
              ...(pay && { paymentState: [pay] }),
              ...(q && { q }),
              ...(page && { page }),
            },
          },
          querySerializer: commaArrays,
        }),
      ),
    placeholderData: keepPreviousData,
    // Live updates come over SSE; this keeps countdowns current, or polls while the stream is down.
    refetchInterval,
  });
}

/** `GET /branches/{branchId}/orders/{orderId}` (API 04 §3.1). */
export function orderDetailQuery(api: BackofficeClient, branchId: string, orderId: string, refetchInterval: number | false = false) {
  return queryOptions({
    queryKey: orderKeys.detail(branchId, orderId),
    refetchInterval,
    queryFn: () => unwrap(api.GET("/branches/{branchId}/orders/{orderId}", { params: { path: { branchId, orderId } } })),
  });
}

export type OrderCommandBody = BackofficeComponents["schemas"]["OrderCommandRequest"];
export type BulkResult = BackofficeComponents["schemas"]["BulkOrderCommandResult"]["results"][number];

/** Staff cancel reasons (API 04 §3.2, BE #151). */
export const cancelReasons = ["CUSTOMER_REQUEST", "OUT_OF_STOCK", "STORE_ISSUE", "OTHER"] as const;
export type CancelReason = (typeof cancelReasons)[number];

/** One semantic command (API 04 §3.2); one `Idempotency-Key` per attempt. Answers the Order as Staff see it. */
export function runOrderCommand(
  api: BackofficeClient,
  branchId: string,
  orderId: string,
  action: StaffOrderAction,
  body: OrderCommandBody,
  idempotencyKey: string,
) {
  const params = { path: { branchId, orderId }, header: { "Idempotency-Key": idempotencyKey } };
  switch (action) {
    case "CONFIRM":
      return unwrap(api.POST("/branches/{branchId}/orders/{orderId}/confirm", { params, body }));
    case "START_PREPARING":
      return unwrap(api.POST("/branches/{branchId}/orders/{orderId}/start-preparing", { params, body }));
    case "MARK_READY":
      return unwrap(api.POST("/branches/{branchId}/orders/{orderId}/mark-ready", { params, body }));
    case "COMPLETE":
      return unwrap(api.POST("/branches/{branchId}/orders/{orderId}/complete", { params, body }));
    case "CANCEL":
      return unwrap(api.POST("/branches/{branchId}/orders/{orderId}/cancel", { params, body }));
  }
}

/** Bulk commands without a reason dialog (API 04 §3.2 "Quy tắc lệnh hàng loạt"). */
export type BulkAction = Exclude<StaffOrderAction, "CANCEL">;

/** One bulk command; the `Idempotency-Key` is required and new per attempt. Results come in request order. */
export async function runBulkCommand(api: BackofficeClient, branchId: string, action: BulkAction, orderIds: string[], idempotencyKey: string) {
  const params = { path: { branchId }, header: { "Idempotency-Key": idempotencyKey } };
  const body = { orderIds, override: false };
  switch (action) {
    case "CONFIRM":
      return unwrap(api.POST("/branches/{branchId}/orders/bulk/confirm", { params, body }));
    case "START_PREPARING":
      return unwrap(api.POST("/branches/{branchId}/orders/bulk/start-preparing", { params, body }));
    case "MARK_READY":
      return unwrap(api.POST("/branches/{branchId}/orders/bulk/mark-ready", { params, body }));
    case "COMPLETE":
      return unwrap(api.POST("/branches/{branchId}/orders/bulk/complete", { params, body }));
  }
}
