import type { BranchOrderDetail, OrderBoardItem } from "../api/orders";

export function aBoardItem(overrides: Partial<OrderBoardItem> = {}): OrderBoardItem {
  return {
    orderId: "o-1",
    orderCode: "HY261204K7Q2M",
    status: "PENDING",
    requestedDate: "2026-12-06",
    slotStart: "14:30",
    slotEnd: "14:45",
    minutesToSlot: 12,
    isLate: false,
    itemCount: 1,
    grandTotal: 110000,
    recipientName: "Chị Lan",
    recipientPhoneMasked: "090****218",
    payment: { method: "PAY_AT_STORE", settlementStatus: "UNPAID", workflowState: "NONE", eligibleForConfirmation: true, ineligibleReasons: [] },
    checklistProgress: { done: 0, total: 2 },
    allowedActions: ["CONFIRM", "CANCEL"],
    ...overrides,
  };
}

export function anOrderDetail(overrides: Partial<BranchOrderDetail> = {}): BranchOrderDetail {
  return {
    orderId: "o-1",
    orderCode: "HY261204K7Q2M",
    orderType: "INDIVIDUAL",
    source: "CUSTOMER_WEB",
    branch: { branchId: "b-q1", name: "Quận 1 · Lê Lợi", timezone: "Asia/Ho_Chi_Minh" },
    status: "PENDING",
    fulfillment: { type: "PICKUP", timing: "SCHEDULED", requestedDate: "2026-12-06", slotStart: "15:00", slotEnd: "15:30" },
    recipient: { name: "Ngọc Hà", phone: "090****567" },
    customerNote: "ít đá",
    items: [
      {
        orderItemId: "oi-1",
        lineNo: 1,
        productName: "Matcha latte",
        variantName: "L",
        options: [{ optionGroupName: "Đá", optionItemName: "Ít đá", extraPrice: 0 }],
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
    totals: {
      grossProductSubtotal: 110000,
      productDiscountTotal: 0,
      orderDiscountTotal: 0,
      deliveryFee: 0,
      deliveryDiscountTotal: 0,
      grandTotal: 110000,
    },
    payment: {
      paymentId: "pay-1",
      method: "PAY_AT_STORE",
      settlementStatus: "UNPAID",
      workflowState: "NONE",
      payableAmount: 110000,
      paidAmount: 0,
      refundedAmount: 0,
      outstandingAmount: 110000,
    },
    timeline: [{ status: "PENDING", at: "2026-12-06T07:02:00Z" }],
    pendingRevision: null,
    allowedActions: ["CONFIRM", "CANCEL"],
    selfCancelDeadline: null,
    version: 1,
    ...overrides,
  };
}
