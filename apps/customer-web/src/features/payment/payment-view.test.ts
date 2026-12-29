import { describe, expect, it } from "vitest";
import { countdown, payState, payStep, payText, prepayment, qrNow, qrOptionNote, qrRefusal, qrStart } from "./payment-view";
import { aPayment, aQr } from "./test/payment";

const at = (iso: string) => new Date(iso);
const before = at("2026-12-02T05:05:00Z");
const tx = (status: "CREATED" | "CUSTOMER_REPORTED" | "SUCCEEDED" | "FAILED" | "EXPIRED", extra: object = {}) => ({
  transactionId: `t-${status}`,
  transactionCode: `HYPAY${status.slice(0, 3)}`,
  method: "MANUAL_QR_TRANSFER" as const,
  amount: 110000,
  status,
  customerReportedAt: null,
  verifiedAt: null,
  expiresAt: "2026-12-02T05:15:00Z",
  ...extra,
});

describe("checkout QR option (D3j screen 5c)", () => {
  const option = (prepaymentRequirement: "NOT_REQUIRED" | "FULL_PREPAYMENT_REQUIRED" | "PARTIAL_PREPAYMENT_REQUIRED", requiredPrepaymentAmount: number) => ({
    method: "MANUAL_QR_TRANSFER" as const,
    prepaymentRequirement,
    requiredPrepaymentAmount,
    paymentDueInMinutes: 15,
  });

  it("says how much is prepaid by QR", () => {
    expect(qrOptionNote(option("FULL_PREPAYMENT_REQUIRED", 115000))).toBe("Trả trước toàn bộ qua QR.");
    expect(qrOptionNote(option("PARTIAL_PREPAYMENT_REQUIRED", 57500))).toMatch(/^Trả trước 57\.500\s₫ qua QR, phần còn lại trả tại quầy\.$/);
    expect(qrOptionNote(option("NOT_REQUIRED", 0))).toBe("Chuyển khoản qua QR, tiệm kiểm tra rồi xác nhận đơn.");
  });

  it("splits the server's total into what is transferred now and what is paid at the counter", () => {
    expect(prepayment(option("FULL_PREPAYMENT_REQUIRED", 115000), 115000)).toEqual({ now: 115000, atStore: 0, dueMinutes: 15 });
    expect(prepayment(option("PARTIAL_PREPAYMENT_REQUIRED", 57500), 115000)).toEqual({ now: 57500, atStore: 57500, dueMinutes: 15 });
    // No prepayment rule: the QR asks for the whole order (API 05 §2, BF1).
    expect(prepayment(option("NOT_REQUIRED", 0), 115000)).toEqual({ now: 115000, atStore: 0, dueMinutes: 15 });
  });
});

describe("payment state (D3j screens 6c, 6d, 7d)", () => {
  it("is unpaid before the deadline, missed after it or under review", () => {
    expect(payState(aPayment(), before)).toBe("unpaid");
    expect(payState(aPayment(), at("2026-12-02T05:20:00Z"))).toBe("dueMissed");
    expect(payState(aPayment({ workflowState: "REVIEW_REQUIRED" }), before)).toBe("dueMissed");
  });

  it("waits for the shop once a transfer is reported, and is paid or deposit-paid once verified", () => {
    expect(payState(aPayment({ transactions: [tx("CUSTOMER_REPORTED")], workflowState: "PENDING_VERIFICATION" }), before)).toBe("verifying");
    expect(payState(aPayment({ settlementStatus: "PAID", verifiedNetPaidAmount: 110000, outstandingAmount: 0 }), before)).toBe("paid");
    // Part refunded on an order that goes on (FE #148): the net drops below the prepayment, still nothing to pay.
    expect(
      payState(aPayment({ settlementStatus: "PARTIALLY_REFUNDED", paidAmount: 110000, refundedAmount: 20000, verifiedNetPaidAmount: 90000 }), at("2026-12-02T05:30:00Z")),
    ).toBe("paid");
    const deposit = aPayment({ requiredPrepaymentAmount: 55000, verifiedNetPaidAmount: 55000, outstandingAmount: 55000, settlementStatus: "PARTIALLY_PAID" });
    // Verified before the deadline: the deadline passing later changes nothing.
    expect(payState(deposit, at("2026-12-02T06:00:00Z"))).toBe("deposit");
    expect(payState(aPayment({ settlementStatus: "CANCELLED" }), before)).toBe("cancelled");
  });

  it("words each state with the deadline in Branch time", () => {
    expect(payText("unpaid", aPayment())).toEqual({
      label: "Chưa thanh toán",
      tone: "warning",
      note: "Chuyển trước 12:20 để giữ khung giờ. Quá hạn, tiệm sẽ xem lại đơn.",
    });
    const reported = aPayment({ transactions: [tx("CUSTOMER_REPORTED", { customerReportedAt: "2026-12-02T05:06:00Z" })] });
    expect(payText("verifying", reported).note).toBe("Bạn báo đã chuyển lúc 12:06. Tiệm kiểm tra rồi xác nhận đơn.");
    expect(payText("dueMissed", aPayment()).note).toBe("Tiệm chưa nhận đủ tiền trước 12:20. Tiệm đang xem lại đơn và có thể huỷ nếu không nhận được tiền.");
    expect(payText("paid", aPayment()).label).toBe("Đã nhận đủ");
    expect(payText("deposit", aPayment()).label).toBe("Đã nhận tiền cọc");
  });

  it("puts a payment step in the progress: waiting, checking, then received with the time", () => {
    expect(payStep("unpaid", aPayment())).toEqual({ label: "Chờ bạn chuyển khoản", state: "now", at: null });
    expect(payStep("verifying", aPayment())).toEqual({ label: "Tiệm đang kiểm tra tiền", state: "now", at: null });
    const paid = aPayment({ settlementStatus: "PAID", transactions: [tx("SUCCEEDED", { verifiedAt: "2026-12-02T05:09:00Z" })] });
    expect(payStep("paid", paid)).toEqual({ label: "Tiệm đã nhận tiền", state: "done", at: "12:09" });
    expect(payStep("cancelled", aPayment())).toBeNull();
  });
});

describe("QR screen (D3j screens 6b, 6d)", () => {
  it("asks for a QR only when the Payment still waits for one", () => {
    expect(qrStart(aPayment(), before)).toEqual({ kind: "create" });
    // An expired QR on load: the server makes a new one (BF2).
    expect(qrStart(aPayment({ transactions: [tx("EXPIRED")] }), before)).toEqual({ kind: "create" });
    expect(qrStart(aPayment({ transactions: [tx("FAILED")] }), before)).toEqual({ kind: "rejected", code: "HYPAYFAI" });
    expect(qrStart(aPayment(), at("2026-12-02T05:21:00Z"))).toEqual({ kind: "dueMissed" });
    expect(qrStart(aPayment({ transactions: [tx("CUSTOMER_REPORTED")] }), before)).toEqual({ kind: "reported" });
    expect(qrStart(aPayment({ settlementStatus: "PAID" }), before)).toEqual({ kind: "settled" });
    expect(qrStart(aPayment({ method: "PAY_AT_STORE", paymentDueAt: null }), before)).toEqual({ kind: "unavailable" });
  });

  it("turns an open QR into expired, or missed once the payment deadline passes", () => {
    const qr = aQr();
    expect(qrNow(qr, "2026-12-02T05:20:00Z", before)).toEqual({ kind: "active", qr });
    expect(qrNow(qr, "2026-12-02T05:20:00Z", at("2026-12-02T05:15:00Z"))).toEqual({ kind: "expired", code: "HYPAY7K2M9AB", at: "2026-12-02T05:15:00Z" });
    expect(qrNow(qr, "2026-12-02T05:20:00Z", at("2026-12-02T05:20:00Z"))).toEqual({ kind: "dueMissed" });
  });

  it("reads a refused QR by its Problem code", () => {
    expect(qrRefusal("PAYMENT_TRANSACTION_INVALID_STATE")).toEqual({ kind: "dueMissed" });
    expect(qrRefusal("PAYMENT_ALREADY_SETTLED")).toEqual({ kind: "settled" });
    expect(qrRefusal("PAYMENT_METHOD_NOT_AVAILABLE")).toEqual({ kind: "unavailable" });
    expect(qrRefusal("IDEMPOTENCY_IN_PROGRESS")).toBeNull();
    expect(qrRefusal(undefined)).toBeNull();
  });

  it("counts down in minutes and seconds", () => {
    expect(countdown(872_000)).toBe("14:32");
    expect(countdown(999)).toBe("00:01");
    expect(countdown(-5)).toBe("00:00");
    expect(countdown(3_909_000)).toBe("1:05:09");
  });
});
