"use client";

import { queryOptions } from "@tanstack/react-query";
import { unwrap } from "../../../lib/customer-api";
import type { BrowserPublicClient } from "../../../lib/public-query";

/**
 * `GET /branches/{branchId}/fulfillment/slots` (API 02 §3): pickup slots for the coming days, a guide only (capacity
 * is claimed when the order is created). `itemCount` lets the server judge `maxItems`. `no-store` on the server.
 */
export function pickupSlotsQuery(api: BrowserPublicClient, branchId: string, itemCount: number) {
  return queryOptions({
    queryKey: ["fulfillment", "slots", branchId, itemCount],
    queryFn: () =>
      unwrap(
        api.GET("/branches/{branchId}/fulfillment/slots", {
          params: { path: { branchId }, query: { fulfillmentType: "PICKUP", ...(itemCount > 0 && { itemCount }) } },
        }),
      ),
    refetchOnWindowFocus: false,
  });
}
