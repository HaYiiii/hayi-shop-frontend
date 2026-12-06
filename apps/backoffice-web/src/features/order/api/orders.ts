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

/** The Board's state, kept in the URL (API 04 §3.1). Defaults are left out: SLOT view, today, page 0. */
export interface BoardFilters {
  view?: "STATUS";
  status?: OrderStatus;
  date?: string;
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
export function boardQuery(api: BackofficeClient, branchId: string, filters: BoardFilters, date: string) {
  const { view, status, q, page } = filters;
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
              ...(q && { q }),
              ...(page && { page }),
            },
          },
        }),
      ),
    placeholderData: keepPreviousData,
  });
}

/** `GET /branches/{branchId}/orders/{orderId}` (API 04 §3.1). */
export function orderDetailQuery(api: BackofficeClient, branchId: string, orderId: string) {
  return queryOptions({
    queryKey: orderKeys.detail(branchId, orderId),
    queryFn: () => unwrap(api.GET("/branches/{branchId}/orders/{orderId}", { params: { path: { branchId, orderId } } })),
  });
}
