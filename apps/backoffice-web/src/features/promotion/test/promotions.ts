import { json } from "../../../test/fake-api";
import type { CouponCode, Promotion } from "../api/promotions";

/** "Giảm 10% đơn đầu" of the D3o mockups. */
export function aPromotion(overrides: Partial<Promotion> = {}): Promotion {
  return {
    promotionId: "pr-1",
    code: "FIRST10",
    name: "Giảm 10% đơn đầu",
    description: null,
    activationType: "COUPON",
    status: "ACTIVE",
    priority: 0,
    startsAt: "2026-12-14T17:00:00Z",
    endsAt: "2027-01-31T16:59:00Z",
    benefit: { type: "PERCENTAGE", value: 1000, maxDiscountAmount: 30000 },
    scope: { type: "ORDER", targets: [] },
    stacking: { mode: "STACKABLE_WITH_SELECTED_GROUPS", group: "ORDER_DISCOUNT", compatibleGroups: ["PRODUCT_DISCOUNT"] },
    eligibility: { branchIds: [], weekdays: [], timeWindows: [], minEligibleSubtotal: 50000, firstOrderOnly: true },
    limits: { total: 1000, perCustomer: 1, daily: 100, perBranch: null },
    cancellationUsagePolicy: "RESTORE_USAGE",
    riskPolicy: "NONE",
    usage: { usedCount: 0, lockedByUsage: false },
    createdAt: "2026-12-10T03:00:00Z",
    updatedAt: "2026-12-10T03:00:00Z",
    version: 2,
    ...overrides,
  };
}

/** A Promotion response with its `ETag`, as the API sends it (API README §8). */
export function promotionResponse(promotion: Promotion, status = 200) {
  const response = json(promotion, status);
  response.headers.set("ETag", `"v${promotion.version}"`);
  return response;
}

/** A typed code of "Giảm 10% đơn đầu" (D3o screen 63). */
export function aCouponCode(overrides: Partial<CouponCode> = {}): CouponCode {
  return {
    codeId: "cc-1",
    promotionId: "pr-1",
    code: "FIRST10",
    status: "ACTIVE",
    assignedCustomerId: null,
    maxRedemptions: null,
    redeemedCount: 121,
    validUntil: null,
    createdAt: "2026-12-15T02:12:00Z",
    updatedAt: "2026-12-15T02:12:00Z",
    ...overrides,
  };
}

export function codePage(items: CouponCode[], { number = 0, totalItems = items.length, totalPages = items.length ? 1 : 0 } = {}) {
  return json({ items, page: { number, size: 20, totalItems, totalPages } });
}
