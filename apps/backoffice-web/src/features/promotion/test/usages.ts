import type { PromotionSimulation, PromotionUsageEntry } from "../usages";

/** A CONSUME row of the usage log that can still be given back (API 11 §1.2). */
export function anEntry(overrides: Partial<PromotionUsageEntry> = {}): PromotionUsageEntry {
  return {
    usageId: "u-1",
    occurredAt: "2026-12-28T05:10:00Z",
    action: "CONSUME",
    source: null,
    discountAmount: 9500,
    couponCode: "FIRST10",
    order: { orderId: "o-1", orderCode: "HY261228Q4M7T" },
    recipientName: "Chị My",
    recipientPhoneMasked: "097****302",
    branch: { branchId: "b-td", name: "Thủ Đức · Võ Văn Ngân" },
    restoredBy: null,
    reason: null,
    restorable: true,
    ...overrides,
  };
}

/** A simulation with one automatic product discount and the coupon's order discount (D3o 65). */
export function aSimulation(overrides: Partial<PromotionSimulation> = {}): PromotionSimulation {
  return {
    lines: [
      { index: 0, productId: "p-ts", quantity: 2, unitPrice: 65000, grossLineTotal: 130000, productDiscountAmount: 19500, orderDiscountAllocated: 11050, netLineTotal: 99450, issues: [] },
      { index: 1, productId: "p-ml", quantity: 1, unitPrice: 55000, grossLineTotal: 55000, productDiscountAmount: 0, orderDiscountAllocated: 5500, netLineTotal: 49500, issues: [] },
    ],
    appliedPromotions: [
      { promotionId: "pr-auto", name: "Trà sữa sáng −15%", scope: "CATEGORY", amount: 19500, viaCoupon: false },
      { promotionId: "pr-1", name: "Giảm 10% đơn đầu", scope: "ORDER", amount: 16550, viaCoupon: true },
    ],
    coupon: { code: "FIRST10", status: "APPLIED", reason: null },
    totals: { grossProductSubtotal: 185000, productDiscountTotal: 19500, orderDiscountTotal: 16550, total: 148950 },
    ...overrides,
  };
}
