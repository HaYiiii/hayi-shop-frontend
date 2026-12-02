import type { OrderDetail } from "../order-view";

/** A pay-at-store order, PENDING, pickup 15:00–15:30 on 2026-12-02 at Quận 1 (API 04 §1). */
export function anOrder(overrides: Partial<OrderDetail> = {}): OrderDetail {
  return {
    orderId: "o-1",
    orderCode: "HY261202K7Q2M",
    orderType: "INDIVIDUAL",
    source: "CUSTOMER_WEB",
    branch: { branchId: "b-q1", name: "Quận 1 · Lê Lợi", timezone: "Asia/Ho_Chi_Minh" },
    status: "PENDING",
    fulfillment: { type: "PICKUP", timing: "SCHEDULED", requestedDate: "2026-12-02", slotStart: "15:00", slotEnd: "15:30" },
    recipient: { name: "Ngọc Hà", phone: "0901234567" },
    customerNote: null,
    items: [
      {
        orderItemId: "oi-1",
        lineNo: 1,
        productName: "Matcha latte đá",
        variantName: "M",
        options: [{ optionGroupName: "Độ ngọt", optionItemName: "70%", extraPrice: 0 }],
        note: null,
        quantity: 2,
        unitPrice: 55000,
        grossLineTotal: 110000,
        productDiscountAmount: 0,
        orderDiscountAllocated: 0,
        netLineTotal: 110000,
        participant: null,
      },
    ],
    discounts: [],
    totals: { grossProductSubtotal: 110000, productDiscountTotal: 0, orderDiscountTotal: 0, deliveryFee: 0, deliveryDiscountTotal: 0, grandTotal: 110000 },
    payment: { paymentId: "p-1", method: "PAY_AT_STORE", settlementStatus: "UNPAID", workflowState: "NONE", payableAmount: 110000, paidAmount: 0, refundedAmount: 0, outstandingAmount: 110000 },
    timeline: [{ status: "PENDING", at: "2026-12-02T05:01:00Z" }],
    pendingRevision: null,
    allowedActions: ["CANCEL"],
    selfCancelDeadline: "2026-12-02T07:00:00Z",
    version: 1,
    ...overrides,
  };
}
