import type { BackofficeComponents } from "@hayi/api-client";
import { queryOptions } from "@tanstack/react-query";
import { type BackofficeClient, unwrap } from "../../../lib/api";

type Schemas = BackofficeComponents["schemas"];

export type Promotion = Schemas["Promotion"];
export type PromotionCreateRequest = Schemas["PromotionCreateRequest"];
export type PromotionPatch = Schemas["PromotionPatch"];
export type PromotionStatus = Schemas["PromotionStatus"];
export type PromotionActivationType = Schemas["PromotionActivationType"];
export type PromotionStackingGroup = Schemas["PromotionStackingGroup"];

export const PAGE_SIZE = 20;

/** What the list shows, as it lives in the URL; `page` is 0-based like the API and left out for the first page. */
export interface PromotionFilters {
  status?: PromotionStatus | undefined;
  activationType?: PromotionActivationType | undefined;
  branchId?: string | undefined;
  /** An instant (ISO-8601 with Z). */
  activeAt?: string | undefined;
  page?: number | undefined;
}

export const promotionKeys = {
  all: ["promotions"] as const,
  list: (filters: PromotionFilters) => [...promotionKeys.all, "list", filters] as const,
  detail: (promotionId: string) => [...promotionKeys.all, "detail", promotionId] as const,
};

/** One page of Promotions, newest first (API 11 §1). */
export function promotionsQuery(api: BackofficeClient, filters: PromotionFilters) {
  const { page = 0, ...rest } = filters;
  return queryOptions({
    queryKey: promotionKeys.list(filters),
    queryFn: () => unwrap(api.GET("/promotions", { params: { query: { ...rest, page, size: PAGE_SIZE } } })),
  });
}

export function promotionQuery(api: BackofficeClient, promotionId: string) {
  return queryOptions({
    queryKey: promotionKeys.detail(promotionId),
    queryFn: () => unwrap(api.GET("/promotions/{promotionId}", { params: { path: { promotionId } } })),
  });
}

export function createPromotion(api: BackofficeClient, body: PromotionCreateRequest, idempotencyKey: string) {
  return unwrap(api.POST("/promotions", { params: { header: { "Idempotency-Key": idempotencyKey } }, body }));
}

/** `If-Match: "v{version}"` of the Promotion the user is looking at (API README §8). */
const versionOf = (promotion: Promotion) => ({
  path: { promotionId: promotion.promotionId },
  header: { "If-Match": `"v${promotion.version}"` },
});

/** JSON Merge Patch; nested objects are replaced as a whole (API 11 §1). */
export function updatePromotion(api: BackofficeClient, promotion: Promotion, body: PromotionPatch) {
  return unwrap(
    api.PATCH("/promotions/{promotionId}", {
      params: versionOf(promotion),
      body,
      headers: { "Content-Type": "application/merge-patch+json" },
    }),
  );
}

export type LifecycleCommand = "schedule" | "pause" | "resume" | "archive";

export function changeLifecycle(api: BackofficeClient, promotion: Promotion, command: LifecycleCommand) {
  const params = { params: versionOf(promotion) };
  switch (command) {
    case "schedule":
      return unwrap(api.POST("/promotions/{promotionId}/schedule", params));
    case "pause":
      return unwrap(api.POST("/promotions/{promotionId}/pause", params));
    case "resume":
      return unwrap(api.POST("/promotions/{promotionId}/resume", params));
    case "archive":
      return unwrap(api.POST("/promotions/{promotionId}/archive", params));
  }
}

export type CouponCode = Schemas["CouponCode"];
export type CouponCodeStatus = Schemas["CouponCodeStatus"];
export type CouponCodeCreateRequest = Schemas["CouponCodeCreateRequest"];

/** The coupon codes tab, as it lives in the URL; `page` is 0-based and left out for the first page. */
export interface CouponCodeFilters {
  status?: CouponCodeStatus | undefined;
  /** Start of the code, case ignored (Decision BS1); trimmed, at most 64 characters. */
  q?: string | undefined;
  page?: number | undefined;
}

export const couponKeys = {
  all: (promotionId: string) => [...promotionKeys.all, "coupons", promotionId] as const,
  list: (promotionId: string, filters: CouponCodeFilters) => [...couponKeys.all(promotionId), filters] as const,
};

/** One page of a Promotion's coupon codes, oldest first (API 11 §2). */
export function couponCodesQuery(api: BackofficeClient, promotionId: string, filters: CouponCodeFilters) {
  const { page = 0, status, q } = filters;
  return queryOptions({
    queryKey: couponKeys.list(promotionId, filters),
    queryFn: () =>
      unwrap(
        api.GET("/promotions/{promotionId}/coupon-codes", {
          params: { path: { promotionId }, query: { ...(status ? { status } : {}), ...(q ? { q } : {}), page, size: PAGE_SIZE } },
        }),
      ),
  });
}

/** Typed codes or a generated batch; the same `Idempotency-Key` returns the first answer (API 11 §2). */
export function createCouponCodes(api: BackofficeClient, promotionId: string, body: CouponCodeCreateRequest, idempotencyKey: string) {
  return unwrap(
    api.POST("/promotions/{promotionId}/coupon-codes", {
      params: { path: { promotionId }, header: { "Idempotency-Key": idempotencyKey } },
      body,
    }),
  );
}

export function disableCouponCode(api: BackofficeClient, code: CouponCode) {
  return unwrap(
    api.POST("/promotions/{promotionId}/coupon-codes/{codeId}/disable", {
      params: { path: { promotionId: code.promotionId, codeId: code.codeId } },
    }),
  );
}

export type PromotionUsagePage = Schemas["PromotionUsagePage"];
export type PromotionUsageEntry = Schemas["PromotionUsageEntry"];

export const usageKeys = {
  all: (promotionId: string) => [...promotionKeys.all, "usages", promotionId] as const,
  page: (promotionId: string, page: number) => [...usageKeys.all(promotionId), page] as const,
};

/**
 * One page of the consume / restore log, newest first (API 11 §1.2). A MANAGER or STAFF gets only their Branches'
 * rows, and the page counts only those: the server filters.
 */
export function usagesQuery(api: BackofficeClient, promotionId: string, page: number) {
  return queryOptions({
    queryKey: usageKeys.page(promotionId, page),
    queryFn: () =>
      unwrap(api.GET("/promotions/{promotionId}/usages", { params: { path: { promotionId }, query: { page, size: PAGE_SIZE } } })),
  });
}

/**
 * Gives an Order's use back by hand (`PROMOTION_OVERRIDE` + step-up; the API client asks for the step-up and
 * retries). Idempotent: already given back → `200` with that entry.
 */
export function restoreUsage(api: BackofficeClient, promotionId: string, orderId: string, reason: string) {
  return unwrap(
    api.POST("/promotions/{promotionId}/usages/{orderId}/restore", { params: { path: { promotionId, orderId } }, body: { reason } }),
  );
}

export type PromotionSimulateRequest = Schemas["PromotionSimulateRequest"];

/** What the running Promotions would take off a basket; consumes nothing (API 11 §1.1, BT4). */
export function simulatePromotions(api: BackofficeClient, body: PromotionSimulateRequest) {
  return unwrap(api.POST("/promotions/simulate", { body }));
}
