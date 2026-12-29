import type { BranchPayment, BranchPaymentTransaction, BranchRefund, PaymentReviewItem, PaymentReviewOpenRefund } from "../api/payment-review";

export function aRefund(overrides: Partial<BranchRefund> = {}): BranchRefund {
  return {
    refundId: "r-1",
    refundCode: "HYRF7M2Q4K",
    amount: 30000,
    status: "REQUESTED",
    method: "MANUAL_BANK_TRANSFER",
    reasonCode: "OUT_OF_STOCK",
    reasonText: "Hết topping trân châu",
    providerReference: null,
    requestedByUserId: "u-a",
    approvedByUserId: null,
    createdAt: "2026-12-15T05:40:00Z",
    approvedAt: null,
    completedAt: null,
    processingStartedAt: null,
    failReason: null,
    hasEvidence: false,
    ...overrides,
  };
}

export function aReviewItem(overrides: Partial<PaymentReviewItem> = {}): PaymentReviewItem {
  return {
    paymentId: "p-1",
    orderId: "o-1",
    orderCode: "HY261215K7Q2M",
    labels: ["PENDING_VERIFICATION", "PAYMENT_EXPIRING"],
    method: "MANUAL_QR_TRANSFER",
    requiredPrepaymentAmount: 115000,
    verifiedNetPaidAmount: 0,
    reportedTransactions: [
      { transactionId: "t-1", transactionCode: "HYPAY7K2M9", amount: 115000, reportedAt: "2026-12-15T05:06:00Z", hasEvidence: true, evidenceUsedElsewhere: false },
    ],
    paymentDueAt: "2026-12-15T05:20:00Z",
    orderStatus: "PENDING",
    slotStart: "15:00",
    requestedDate: "2026-12-15",
    openRefund: null,
    ...overrides,
  };
}

export function anOpenRefund(overrides: Partial<PaymentReviewOpenRefund> = {}): PaymentReviewOpenRefund {
  return {
    refundId: "r-1",
    amount: 30000,
    status: "REQUESTED",
    method: "MANUAL_BANK_TRANSFER",
    createdBy: { type: "STAFF", displayName: "Lê An" },
    createdAt: "2026-12-15T05:40:00Z",
    approvedBy: null,
    approvedAt: null,
    openRefundCount: 1,
    ...overrides,
  };
}

export function aTransaction(overrides: Partial<BranchPaymentTransaction> = {}): BranchPaymentTransaction {
  return {
    transactionId: "t-1",
    transactionCode: "HYPAY7K2M9",
    method: "MANUAL_QR_TRANSFER",
    amount: 115000,
    receivedAmount: null,
    status: "CUSTOMER_REPORTED",
    customerReportedAt: "2026-12-15T05:06:00Z",
    verifiedAt: null,
    expiresAt: "2026-12-15T05:15:00Z",
    hasEvidence: true,
    providerReference: null,
    failureReason: null,
    ...overrides,
  };
}

export function aBranchPayment(overrides: Partial<BranchPayment> = {}): BranchPayment {
  return {
    paymentId: "p-1",
    orderId: "o-1",
    orderCode: "HY261215K7Q2M",
    branchId: "b-q1",
    method: "MANUAL_QR_TRANSFER",
    prepaymentRequirement: "FULL_PREPAYMENT_REQUIRED",
    payableAmount: 115000,
    requiredPrepaymentAmount: 115000,
    paidAmount: 0,
    refundedAmount: 0,
    refundableAmount: 0,
    verifiedNetPaidAmount: 0,
    outstandingAmount: 115000,
    settlementStatus: "UNPAID",
    workflowState: "PENDING_VERIFICATION",
    paymentDueAt: "2026-12-15T05:20:00Z",
    labels: ["PENDING_VERIFICATION"],
    // Oldest first, as the API lists them.
    transactions: [
      aTransaction({ transactionId: "t-0", transactionCode: "HYPAY3B8R1", status: "EXPIRED", customerReportedAt: null, expiresAt: "2026-12-15T05:02:00Z", hasEvidence: false }),
      aTransaction(),
    ],
    holds: [],
    refunds: [],
    version: 3,
    ...overrides,
  };
}
