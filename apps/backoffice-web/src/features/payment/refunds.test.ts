import { ApiError } from "@hayi/api-client";
import { describe, expect, it } from "vitest";
import { type RefundDraft, refundFailure, refundReason, refundStatus, validateRefund } from "./refunds";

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
  it("puts REFUND_AMOUNT_EXCEEDS_REFUNDABLE on the amount", () => {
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
