import { ApiError, StorageUploadError } from "@hayi/api-client";
import { formatVnd } from "@hayi/domain-utils";
import { describe, expect, it } from "vitest";
import { aRefund } from "./test/payment-review";
import {
  type RefundDraft,
  canReject,
  checkEvidenceFile,
  evidenceUploadText,
  fileSize,
  processFailure,
  settlementBadge,
  validateComplete,
  validateFail,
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
    // Decision BK9: the method goes only when it differs from the refund's.
    expect(validateAdjust({ amount: "30.000", reason: "Khách nhận tiền mặt", method: "CASH" }, "MANUAL_BANK_TRANSFER")).toEqual({
      ok: true,
      body: { amount: 30000, method: "CASH", adjustReason: "Khách nhận tiền mặt" },
    });
    expect(validateAdjust({ amount: "30.000", reason: "x", method: "CASH" }, "CASH")).toEqual({ ok: true, body: { amount: 30000, adjustReason: "x" } });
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

describe("validateComplete / validateFail (API 05 §3.4, BK7)", () => {
  const evidence = { storedObjectId: "o-ev", name: "sao-ke.png", sizeBytes: 1200 };

  it("needs the bank reference for a transfer back, not for cash, and always the evidence", () => {
    expect(validateComplete({ method: "MANUAL_BANK_TRANSFER", providerReference: "  FT25291987654 ", evidence })).toEqual({
      ok: true,
      body: { providerReference: "FT25291987654", evidenceObjectId: "o-ev" },
    });
    expect(validateComplete({ method: "MANUAL_BANK_TRANSFER", providerReference: " ", evidence: null })).toEqual({
      ok: false,
      errors: { providerReference: "Nhập mã giao dịch ngân hàng của lần chuyển trả.", evidence: "Chọn ảnh hoặc PDF chứng từ hoàn tiền." },
    });
    expect(validateComplete({ method: "CASH", providerReference: "", evidence })).toEqual({
      ok: true,
      body: { providerReference: null, evidenceObjectId: "o-ev" },
    });
    expect(validateComplete({ method: "CASH", providerReference: "x".repeat(129), evidence })).toEqual({
      ok: false,
      errors: { providerReference: "Tối đa 128 ký tự." },
    });
  });

  it("needs a reason to mark a refund failed", () => {
    expect(validateFail({ reason: "  Sai số tài khoản " })).toEqual({ ok: true, body: { reason: "Sai số tài khoản" } });
    expect(validateFail({ reason: " " })).toEqual({ ok: false, errors: { reason: "Ghi lý do không hoàn được." } });
    expect(validateFail({ reason: "x".repeat(501) })).toEqual({ ok: false, errors: { reason: "Tối đa 500 ký tự." } });
  });
});

describe("processFailure (API 05 §3.4, BK7)", () => {
  it("closes on a refund someone else moved on, and puts field errors under their field", () => {
    expect(processFailure(problem(409, { code: "REFUND_INVALID_TRANSITION" }), "complete")).toEqual({ conflict: true, text: "" });
    expect(processFailure(problem(400, { code: "VALIDATION_FAILED", errors: [{ field: "evidenceObjectId", code: "NOT_USABLE" }] }), "complete")).toEqual({
      field: "evidence",
      text: "Chứng từ này không dùng được nữa. Chọn tệp khác.",
    });
    expect(processFailure(problem(400, { code: "VALIDATION_FAILED", errors: [{ field: "providerReference", code: "REQUIRED" }] }), "complete")).toEqual({
      field: "providerReference",
      text: "Nhập mã giao dịch ngân hàng của lần chuyển trả.",
    });
    expect(processFailure(problem(400, { code: "VALIDATION_FAILED", errors: [{ field: "reason", code: "REQUIRED" }] }), "complete")).toEqual({
      field: "reason",
      text: "Ghi lý do không hoàn được.",
    });
    expect(processFailure(problem(403, { code: "PERMISSION_DENIED" }), "complete")).toEqual({ text: "Bạn không có quyền xử lý hoàn tiền ở chi nhánh này." });
    expect(processFailure(new TypeError("offline"), "complete")).toEqual({ text: "Chưa gửi được. Kiểm tra mạng rồi thử lại." });
  });

  it("names what did not happen when the Payment changed meanwhile (412 VERSION_CONFLICT / 409 CONCURRENT_MODIFICATION)", () => {
    expect(processFailure(problem(412, { code: "VERSION_CONFLICT" }), "fail")).toEqual({
      text: "Thanh toán vừa thay đổi nên chưa đánh dấu không hoàn được. Đã tải lại, kiểm tra lại rồi bấm lần nữa.",
    });
    expect(processFailure(problem(409, { code: "CONCURRENT_MODIFICATION" }), "complete")).toEqual({
      text: "Thanh toán vừa thay đổi nên chưa xác nhận đã hoàn. Đã tải lại, kiểm tra lại rồi bấm lần nữa.",
    });
    expect(decisionFailure(problem(412, { code: "VERSION_CONFLICT" }), "reject")).toEqual({
      text: "Thanh toán vừa thay đổi nên chưa từ chối. Đã tải lại, kiểm tra lại rồi bấm lần nữa.",
    });
  });
});

describe("refund evidence (API 06 §1: REFUND_EVIDENCE, private, 5 MB, jpeg/png/webp/pdf)", () => {
  const file = (name: string, type: string, size = 1200) => new File([new Uint8Array(size)], name, { type });

  it("takes images and PDF up to 5 MB, checked before anything is sent", () => {
    expect(checkEvidenceFile(file("sao-ke.pdf", "application/pdf"))).toEqual({ ok: true, contentType: "application/pdf" });
    expect(checkEvidenceFile(file("a.png", "image/png"))).toEqual({ ok: true, contentType: "image/png" });
    const refused = "“a.heic” không dùng được: chỉ nhận ảnh JPG, PNG, WebP hoặc PDF, tối đa 5 MB.";
    expect(checkEvidenceFile(file("a.heic", "image/heic"))).toEqual({ ok: false, message: refused });
    expect(checkEvidenceFile(file("a.png", "image/png", 0))).toEqual({ ok: false, message: "“a.png” không dùng được: chỉ nhận ảnh JPG, PNG, WebP hoặc PDF, tối đa 5 MB." });
  });

  it("explains a failed upload by code, including an expired upload session (409 UPLOAD_EXPIRED, Decision AF2)", () => {
    expect(evidenceUploadText(problem(409, { code: "UPLOAD_EXPIRED" }), "a.png")).toBe("Phiên tải lên đã hết hạn, vui lòng chọn lại ảnh.");
    expect(evidenceUploadText(problem(422, { code: "UPLOAD_MIME_MISMATCH" }), "a.png")).toBe(
      "“a.png” không dùng được: chỉ nhận ảnh JPG, PNG, WebP hoặc PDF, tối đa 5 MB.",
    );
    expect(evidenceUploadText(problem(422, { code: "UPLOAD_CHECKSUM_MISMATCH" }), "a.png")).toBe("“a.png” bị lỗi khi tải lên. Chọn lại tệp nhé.");
    expect(evidenceUploadText(new StorageUploadError("aborted"), "a.png")).toBeNull();
    expect(evidenceUploadText(new StorageUploadError("network"), "a.png")).toBe("Chưa tải được “a.png”. Kiểm tra mạng rồi chọn lại tệp.");
  });

  it("writes file sizes the Vietnamese way", () => {
    expect(fileSize(1_258_291)).toBe("1,2 MB");
    expect(fileSize(839_680)).toBe("820 KB");
  });
});

describe("settlementBadge (BK6)", () => {
  it("names the refunded settlements and nothing else", () => {
    expect(settlementBadge("REFUNDED")).toEqual({ label: "Đã hoàn tiền", tone: "neutral" });
    expect(settlementBadge("PARTIALLY_REFUNDED")).toEqual({ label: "Đã hoàn một phần", tone: "info" });
    expect(settlementBadge("PAID")).toBeNull();
  });
});
