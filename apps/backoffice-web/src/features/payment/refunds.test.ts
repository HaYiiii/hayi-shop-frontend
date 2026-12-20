import { ApiError } from "@hayi/api-client";
import { formatVnd } from "@hayi/domain-utils";
import { describe, expect, it } from "vitest";
import { aRefund } from "./test/payment-review";
import {
  type RefundDraft,
  canReject,
  decisionFailure,
  refundFailure,
  refundReason,
  refundStatus,
  validateAdjust,
  validateReject,
  validateRefund,
} from "./refunds";

const problem = (status: number, body: { code: string } & Record<string, unknown>) => new ApiError({ status, ...body });

const draft = (over: Partial<RefundDraft> = {}): RefundDraft => ({
  amount: "30.000",
  method: "MANUAL_BANK_TRANSFER",
  reasonCode: "OUT_OF_STOCK",
  reasonText: "",
  ...over,
});

describe("validateRefund (API 05 §3.4, Decision BK1)", () => {
  it("builds the request body from a valid draft, trimming the text", () => {
    expect(validateRefund(draft({ reasonText: "  Hết trân châu  " }))).toEqual({
      ok: true,
      body: { amount: 30000, method: "MANUAL_BANK_TRANSFER", reasonCode: "OUT_OF_STOCK", reasonText: "Hết trân châu" },
    });
  });

  it("sends no text when none was typed", () => {
    expect(validateRefund(draft())).toMatchObject({ ok: true, body: { reasonText: null } });
  });

  it("asks for an amount above 0 and for a reason", () => {
    expect(validateRefund(draft({ amount: "0", reasonCode: undefined }))).toEqual({
      ok: false,
      errors: { amount: "Nhập số tiền hoàn, lớn hơn 0.", reasonCode: "Chọn lý do hoàn tiền." },
    });
  });

  it("asks for a text when the reason is OTHER", () => {
    expect(validateRefund(draft({ reasonCode: "OTHER", reasonText: "   " }))).toEqual({
      ok: false,
      errors: { reasonText: "Ghi rõ lý do khi chọn “Khác”." },
    });
  });
});

describe("refundFailure: by Problem code", () => {
  it("puts REFUND_AMOUNT_EXCEEDS_REFUNDABLE on the amount, with the server's limit (BE #200)", () => {
    expect(refundFailure(problem(422, { code: "REFUND_AMOUNT_EXCEEDS_REFUNDABLE", refundableAmount: 65000, requestedAmount: 200000 }))).toEqual({
      field: "amount",
      text: `Vượt số còn hoàn được: tối đa ${formatVnd(65000)}. Đã tải lại thanh toán.`,
    });
    // Without the extension (an older server) the text still makes sense.
    expect(refundFailure(problem(422, { code: "REFUND_AMOUNT_EXCEEDS_REFUNDABLE" }))).toEqual({
      field: "amount",
      text: "Vượt số còn hoàn được. Đã tải lại thanh toán, kiểm tra lại số tiền.",
    });
  });

  it("maps VALIDATION_FAILED errors to their fields", () => {
    expect(refundFailure(problem(400, { code: "VALIDATION_FAILED", errors: [{ field: "reasonText", code: "REQUIRED" }] }))).toEqual({
      field: "reasonText",
      text: "Ghi rõ lý do khi chọn “Khác”.",
    });
    expect(refundFailure(problem(400, { code: "VALIDATION_FAILED", errors: [{ field: "reasonText", code: "TOO_LONG" }] }))).toEqual({
      field: "reasonText",
      text: "Tối đa 500 ký tự.",
    });
  });

  it("explains a missing permission and a lost network", () => {
    expect(refundFailure(problem(403, { code: "PERMISSION_DENIED" })).text).toBe("Bạn không có quyền tạo hoàn tiền ở chi nhánh này.");
    expect(refundFailure(new TypeError("Failed to fetch")).text).toBe("Chưa gửi được. Kiểm tra mạng rồi thử lại.");
  });
});

describe("labels (D3k screen 38)", () => {
  it("names each status", () => {
    expect(refundStatus("REQUESTED")).toEqual({ label: "Chờ duyệt", tone: "warning" });
    expect(refundStatus("APPROVED")).toEqual({ label: "Đã duyệt · chờ hoàn", tone: "warning" });
    expect(refundStatus("PROCESSING")).toEqual({ label: "Đang hoàn", tone: "info" });
    expect(refundStatus("COMPLETED")).toEqual({ label: "Đã hoàn", tone: "success" });
    expect(refundStatus("FAILED")).toEqual({ label: "Không hoàn được", tone: "danger" });
    expect(refundStatus("CANCELLED")).toEqual({ label: "Đã từ chối", tone: "neutral" });
  });

  it("names the reason, the system's ORDER_CANCELLED included, and keeps an unknown code readable", () => {
    expect(refundReason("STORE_ISSUE")).toBe("Sự cố tại tiệm");
    expect(refundReason("ORDER_CANCELLED")).toBe("Huỷ đơn");
    expect(refundReason("NEW_CODE")).toBe("NEW_CODE");
  });
});

describe("validateAdjust / validateReject (API 05 §3.4)", () => {
  it("needs a new amount above 0 and a reason, trimmed, at most 500 characters", () => {
    expect(validateAdjust({ amount: "100.000", reason: "  Giữ lại 1 ly  " })).toEqual({ ok: true, body: { amount: 100000, adjustReason: "Giữ lại 1 ly" } });
    expect(validateAdjust({ amount: "", reason: " " })).toEqual({
      ok: false,
      errors: { amount: "Nhập số tiền hoàn mới, lớn hơn 0.", reason: "Ghi lý do sửa số tiền." },
    });
    expect(validateAdjust({ amount: "1", reason: "x".repeat(501) })).toEqual({ ok: false, errors: { reason: "Tối đa 500 ký tự." } });
  });

  it("needs a reason to reject", () => {
    expect(validateReject({ reason: " Khách đổi ý " })).toEqual({ ok: true, body: { reason: "Khách đổi ý" } });
    expect(validateReject({ reason: "" })).toEqual({ ok: false, errors: { reason: "Ghi lý do từ chối." } });
  });
});

describe("decisionFailure (API 05 §3.4, API 01 §7)", () => {
  it("says the refund was handled by someone else on 409 / 404, and the list reloaded", () => {
    expect(decisionFailure(problem(409, { code: "REFUND_INVALID_TRANSITION" }), "approve")).toEqual({ conflict: true, text: "" });
    expect(decisionFailure(problem(404, { code: "REFUND_NOT_FOUND" }), "reject")).toEqual({ conflict: true, text: "" });
  });

  it("keeps the dialog open after a cancelled step-up, saying how to try again", () => {
    expect(decisionFailure(problem(403, { code: "STEP_UP_REQUIRED" }), "approve").text).toBe(
      "Cần xác thực lại để duyệt hoàn tiền. Bấm “Duyệt hoàn tiền” để thử lại.",
    );
    expect(decisionFailure(problem(403, { code: "STEP_UP_REQUIRED" }), "adjust").text).toBe(
      "Cần xác thực lại để sửa số tiền. Bấm “Lưu số tiền” để thử lại.",
    );
  });

  it("puts a too-large amount and field errors under their field", () => {
    expect(decisionFailure(problem(422, { code: "REFUND_AMOUNT_EXCEEDS_REFUNDABLE", refundableAmount: 100000, requestedAmount: 120000 }), "adjust")).toEqual({
      field: "amount",
      text: `Vượt số còn hoàn được: tối đa ${formatVnd(100000)}. Đã tải lại thanh toán.`,
    });
    const invalid = problem(400, { code: "VALIDATION_FAILED", errors: [{ field: "adjustReason", code: "REQUIRED" }] });
    expect(decisionFailure(invalid, "adjust")).toEqual({ field: "reason", text: "Ghi lý do sửa số tiền." });
    const invalidReject = problem(400, { code: "VALIDATION_FAILED", errors: [{ field: "reason", code: "TOO_LONG" }] });
    expect(decisionFailure(invalidReject, "reject")).toEqual({ field: "reason", text: "Tối đa 500 ký tự." });
  });

  it("explains permission, in-progress and network failures", () => {
    expect(decisionFailure(problem(403, { code: "PERMISSION_DENIED" }), "approve").text).toBe("Bạn không có quyền duyệt hoàn tiền ở chi nhánh này.");
    expect(decisionFailure(problem(409, { code: "IDEMPOTENCY_IN_PROGRESS" }), "approve").text).toBe(
      "Yêu cầu trước đang được xử lý. Đợi vài giây rồi thử lại.",
    );
    expect(decisionFailure(new TypeError("Failed to fetch"), "reject").text).toBe("Chưa gửi được. Kiểm tra mạng rồi thử lại.");
  });
});

describe("canReject (Decision BK5)", () => {
  it("refuses a system refund for a cancelled Order and allows a Staff refund", () => {
    expect(canReject(aRefund({ requestedByUserId: null, reasonCode: "ORDER_CANCELLED" }))).toBe(false);
    expect(canReject(aRefund())).toBe(true);
  });
});
