import type { CustomerPayment, QrTransaction } from "../payment-view";

/** A QR order's Payment, full prepayment of 110.000 ₫ due at 12:20 Branch time on 2026-12-02, nothing paid (API 05 §1). */
export function aPayment(overrides: Partial<CustomerPayment> = {}): CustomerPayment {
  return {
    paymentId: "p-1",
    orderId: "o-1",
    orderCode: "HY261202K7Q2M",
    method: "MANUAL_QR_TRANSFER",
    prepaymentRequirement: "FULL_PREPAYMENT_REQUIRED",
    payableAmount: 110000,
    requiredPrepaymentAmount: 110000,
    paidAmount: 0,
    refundedAmount: 0,
    verifiedNetPaidAmount: 0,
    outstandingAmount: 110000,
    settlementStatus: "UNPAID",
    workflowState: "NONE",
    paymentDueAt: "2026-12-02T05:20:00Z",
    transactions: [],
    refunds: [],
    version: 1,
    ...overrides,
  };
}

/** The open QR of that Payment, valid until 12:15 Branch time (API 05 §2 "Tạo QR — response"). */
export function aQr(overrides: Partial<QrTransaction> = {}): QrTransaction {
  return {
    transactionId: "t-1",
    transactionCode: "HYPAY7K2M9AB",
    amount: 110000,
    expiresAt: "2026-12-02T05:15:00Z",
    receiver: { bankCode: "VCB", bankName: "Vietcombank", accountNo: "0123456789", accountName: "CONG TY HAYI" },
    transferContent: "HYPAY7K2M9AB",
    qrPayload: "000201010212",
    qrImageUrl: "/api/customer/v1/orders/o-1/payment/qr-transactions/t-1/qr.png",
    ...overrides,
  };
}
