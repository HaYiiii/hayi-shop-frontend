import type { BackofficeComponents } from "@hayi/api-client";
import { queryOptions } from "@tanstack/react-query";
import { type BackofficeClient, unwrap } from "../../../lib/api";
import { commaArrays, orderKeys } from "./orders";

type Schemas = BackofficeComponents["schemas"];
export type PreparationQueue = Schemas["PreparationQueue"];
export type PreparationItem = Schemas["PreparationQueueItem"];
export type PreparationLine = Schemas["PreparationLine"];
export type UnitStatus = Schemas["PreparationUnit"]["status"];

export const preparationKeys = {
  queue: (branchId: string, date: string) => [...orderKeys.all(branchId), "preparation", date] as const,
};

/** `GET /preparation-queue` (API 04 §3.4): today's CONFIRMED and PREPARING Orders, no price or customer data. */
export function preparationQueueQuery(api: BackofficeClient, branchId: string, date: string, refetchInterval = 60_000) {
  return queryOptions({
    queryKey: preparationKeys.queue(branchId, date),
    queryFn: () =>
      unwrap(
        api.GET("/branches/{branchId}/preparation-queue", {
          params: { path: { branchId }, query: { requestedDate: date, status: ["CONFIRMED", "PREPARING"] } },
          querySerializer: commaArrays,
        }),
      ),
    // Live updates come over SSE; this keeps countdowns current, or polls while the stream is down.
    refetchInterval,
  });
}

export interface UnitRef {
  orderId: string;
  orderItemId: string;
  unitIndex: number;
}

/** Marks one cup done or undoes it (API 04 §3.4); `204`, idempotent. */
export function setUnit(api: BackofficeClient, branchId: string, unit: UnitRef, done: boolean) {
  const params = { path: { branchId, ...unit } };
  return done
    ? unwrap(api.POST("/branches/{branchId}/orders/{orderId}/checklist/items/{orderItemId}/units/{unitIndex}/done", { params }))
    : unwrap(api.POST("/branches/{branchId}/orders/{orderId}/checklist/items/{orderItemId}/units/{unitIndex}/undo", { params }));
}

/** The queue with one unit set to a status: the optimistic answer of a tap. */
export function withUnit(queue: PreparationQueue, unit: UnitRef, status: UnitStatus): PreparationQueue {
  return {
    items: queue.items.map((item) =>
      item.orderId !== unit.orderId
        ? item
        : {
            ...item,
            lines: item.lines.map((line) =>
              line.orderItemId !== unit.orderItemId
                ? line
                : { ...line, units: line.units.map((u) => (u.unitIndex === unit.unitIndex ? { ...u, status } : u)) },
            ),
          },
    ),
  };
}

/** Cups done / all cups of an Order. */
export function progressOf(item: PreparationItem): { done: number; total: number } {
  const units = item.lines.flatMap((l) => l.units);
  return { done: units.filter((u) => u.status === "DONE").length, total: units.length };
}

/** Late Orders first, then by slot (the server's order otherwise), as D3b asks. */
export function lateFirst(items: PreparationItem[]): PreparationItem[] {
  return [...items.filter((i) => i.isLate), ...items.filter((i) => !i.isLate)];
}
