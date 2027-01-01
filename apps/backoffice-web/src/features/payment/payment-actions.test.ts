import { ApiError } from "@hayi/api-client";
import { describe, expect, it } from "vitest";
import { aBranchPayment, aTransaction } from "./test/payment-review";
import {
  actionFailure,
  branchInputToIso,
  canReject,
  canVerify,
  isOpen,
  isoToBranchInput,
  prepaymentShortfall,
} from "./payment-actions";

describe("which transaction can be verified or rejected (Decision BI)", () => {
  it.each([
    ["CUSTOMER_REPORTED", true, true],
    ["CREATED", true, true],
    ["EXPIRED", true, false],
    ["SUCCEEDED", false, false],
    ["FAILED", false, false],
    ["CANCELLED", false, false],
  ] as const)("%s: verify %s, reject %s", (status, verify, reject) => {
    expect(canVerify(aTransaction({ status }), aBranchPayment())).toBe(verify);
    expect(canReject(aTransaction({ status }), aBranchPayment())).toBe(reject);
  });

  it("on a cancelled Order only a reported transfer, while CANCELLED_TRANSFER_PENDING is shown (Decision BR3, BR5)", () => {
    for (const settlementStatus of ["CANCELLED", "REFUNDED"] as const) {
      const late = aBranchPayment({ settlementStatus, labels: ["CANCELLED_TRANSFER_PENDING"] });
      expect(canVerify(aTransaction({ status: "CUSTOMER_REPORTED" }), late)).toBe(true);
      expect(canReject(aTransaction({ status: "CUSTOMER_REPORTED" }), late)).toBe(true);
      for (const status of ["CREATED", "EXPIRED"] as const) {
        expect(canVerify(aTransaction({ status }), late)).toBe(false);
        expect(canReject(aTransaction({ status }), late)).toBe(false);
      }
      const closed = aBranchPayment({ settlementStatus, labels: [] });
      expect(canVerify(aTransaction({ status: "CUSTOMER_REPORTED" }), closed)).toBe(false);
      expect(canReject(aTransaction({ status: "CUSTOMER_REPORTED" }), closed)).toBe(false);
    }
  });

  it("a Payment is open for actions until it is settled or cancelled", () => {
    expect(isOpen(aBranchPayment())).toBe(true);
    expect(isOpen(aBranchPayment({ settlementStatus: "PARTIALLY_PAID" }))).toBe(true);
    expect(isOpen(aBranchPayment({ settlementStatus: "PAID" }))).toBe(false);
    expect(isOpen(aBranchPayment({ settlementStatus: "CANCELLED" }))).toBe(false);
  });
});

describe("the hold's end time is typed in Branch time (UTC+7)", () => {
  it("shows an instant as a datetime-local value at the Branch", () => {
    expect(isoToBranchInput("2026-12-15T06:30:00Z")).toBe("2026-12-15T13:30");
  });

  it("reads a datetime-local value back as an instant", () => {
    expect(branchInputToIso("2026-12-15T13:30")).toBe("2026-12-15T06:30:00.000Z");
    expect(branchInputToIso("")).toBeNull();
    expect(branchInputToIso("13:30")).toBeNull();
  });
});

describe("why an action did not go through, by Problem code", () => {
  const error = (code: string, extra: Record<string, unknown> = {}) => new ApiError({ status: 409, code, ...extra });

  it("a bank reference already used goes under its field", () => {
    expect(actionFailure(error("PAYMENT_REFERENCE_DUPLICATE"))).toEqual({
      field: "providerReference",
      text: "Mã giao dịch này đã dùng cho một lần xác nhận khác. Kiểm tra lại giao dịch.",
    });
  });

  it("a hold in the past or a missing reason goes under its field", () => {
    const invalid = new ApiError({ status: 400, code: "VALIDATION_FAILED", errors: [{ field: "holdUntil", code: "MUST_BE_FUTURE" }] });
    expect(actionFailure(invalid)).toEqual({ field: "holdUntil", text: "Chọn một thời điểm sau bây giờ." });
    const noReason = new ApiError({ status: 400, code: "VALIDATION_FAILED", errors: [{ field: "reason", code: "REQUIRED" }] });
    expect(actionFailure(noReason)).toEqual({ field: "reason", text: "Ghi lý do." });
    const noTime = new ApiError({ status: 400, code: "VALIDATION_FAILED", errors: [{ field: "holdUntil", code: "REQUIRED" }] });
    expect(actionFailure(noTime)).toEqual({ field: "holdUntil", text: "Chọn giờ giữ đến." });
  });

  it("other refusals are a sentence for the dialog", () => {
    expect(actionFailure(error("PAYMENT_TRANSACTION_INVALID_STATE")).text).toBe(
      "Thanh toán vừa đổi ở nơi khác nên không làm được thao tác này. Đã tải lại, bạn xem trạng thái mới.",
    );
    expect(actionFailure(error("PAYMENT_HOLD_NOT_FOUND")).text).toBe("Lần giữ này không còn. Đã tải lại thanh toán.");
    expect(actionFailure(error("PERMISSION_DENIED")).text).toBe("Bạn không có quyền làm thao tác này ở chi nhánh này.");
    expect(actionFailure(new Error("offline")).text).toBe("Chưa gửi được. Kiểm tra mạng rồi thử lại.");
  });
});

describe("PREPAYMENT_NOT_SATISFIED explained with its amounts (API 04 §3.2)", () => {
  it("reads the required and verified amounts from the Problem", () => {
    const error = new ApiError({
      status: 422,
      code: "PREPAYMENT_NOT_SATISFIED",
      requiredPrepaymentAmount: 115000,
      verifiedNetPaidAmount: 100000,
      reasons: ["PREPAYMENT_NOT_SATISFIED"],
    });
    expect(prepaymentShortfall(error)).toEqual({ required: 115000, verified: 100000, missing: 15000, pendingVerification: false });
  });

  it("says when a reported transfer still waits for the shop", () => {
    const error = new ApiError({
      status: 422,
      code: "PREPAYMENT_NOT_SATISFIED",
      requiredPrepaymentAmount: 90000,
      verifiedNetPaidAmount: 0,
      reasons: ["PAYMENT_PENDING_VERIFICATION"],
    });
    expect(prepaymentShortfall(error)).toMatchObject({ missing: 90000, pendingVerification: true });
  });

  it("is null for any other error, or without amounts", () => {
    expect(prepaymentShortfall(new ApiError({ status: 409, code: "ORDER_INVALID_TRANSITION" }))).toBeNull();
    expect(prepaymentShortfall(new ApiError({ status: 422, code: "PREPAYMENT_NOT_SATISFIED" }))).toBeNull();
  });
});
