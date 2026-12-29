import { ApiError, StorageUploadError } from "@hayi/api-client";
import { formatBranchDate, formatBranchDayMonth, formatBranchTime, formatVnd } from "@hayi/domain-utils";
import type { StatusBadgeTone } from "@hayi/ui";
import { parsePrice } from "../catalog/product-form";
import { UnusableUploadError } from "../storage/use-upload";
import type { UploadMimeType } from "../storage/api/uploads";
import type { AdjustRefundBody, CompleteRefundBody, FailRefundBody, RefundRequestBody, RejectRefundBody } from "./api/refunds";
import type { BranchPayment, BranchRefund } from "./api/payment-review";

export const REFUND_TEXT_MAX = 500;

export type RefundMethod = RefundRequestBody["method"];
export type RefundReasonCode = RefundRequestBody["reasonCode"];

/** Decision BK2, in the design's order (D3k screen 39). */
export const refundMethods: { value: RefundMethod; label: string }[] = [
  { value: "MANUAL_BANK_TRANSFER", label: "Chuyển khoản lại" },
  { value: "CASH", label: "Tiền mặt tại quầy" },
];

/** Decision BK1: the Staff list. `ORDER_CANCELLED` is the system's only (G6), never offered. */
export const refundReasons: { value: RefundReasonCode; label: string }[] = [
  { value: "CUSTOMER_REQUEST", label: "Khách yêu cầu" },
  { value: "OUT_OF_STOCK", label: "Hết nguyên liệu" },
  { value: "STORE_ISSUE", label: "Sự cố tại tiệm" },
  { value: "OVERPAYMENT", label: "Khách chuyển dư" },
  { value: "OTHER", label: "Khác" },
];

const reasonLabels: Record<string, string> = {
  ...Object.fromEntries(refundReasons.map((r) => [r.value, r.label])),
  ORDER_CANCELLED: "Huỷ đơn",
};

/** A reason code as text; a code this screen does not know stays as it is. */
export function refundReason(code: string): string {
  return reasonLabels[code] ?? code;
}

export function refundMethod(method: RefundMethod): string {
  return refundMethods.find((m) => m.value === method)?.label ?? method;
}

const statuses: Record<BranchRefund["status"], { label: string; tone: StatusBadgeTone }> = {
  REQUESTED: { label: "Chờ duyệt", tone: "warning" },
  APPROVED: { label: "Đã duyệt · chờ hoàn", tone: "warning" },
  PROCESSING: { label: "Đang hoàn", tone: "info" },
  COMPLETED: { label: "Đã hoàn", tone: "success" },
  FAILED: { label: "Không hoàn được", tone: "danger" },
  CANCELLED: { label: "Đã từ chối", tone: "neutral" },
};

/** D3k screen 38 (Payment §9.9). */
export function refundStatus(status: BranchRefund["status"]): { label: string; tone: StatusBadgeTone } {
  return statuses[status];
}

/** What the create dialog holds while typing. */
export interface RefundDraft {
  amount: string;
  method: RefundMethod;
  reasonCode: RefundReasonCode | undefined;
  reasonText: string;
}

export type RefundField = "amount" | "method" | "reasonCode" | "reasonText";
export type RefundErrors = Partial<Record<RefundField, string>>;

const texts = {
  amount: "Nhập số tiền hoàn, lớn hơn 0.",
  reasonCode: "Chọn lý do hoàn tiền.",
  reasonText: "Ghi rõ lý do khi chọn “Khác”.",
  tooLong: `Tối đa ${REFUND_TEXT_MAX} ký tự.`,
};

/** The checks the server also makes (API 05 §3.4, Decision BK1), shown under the fields before sending. */
export function validateRefund(draft: RefundDraft): { ok: true; body: RefundRequestBody } | { ok: false; errors: RefundErrors } {
  const amount = parsePrice(draft.amount);
  const text = draft.reasonText.trim();
  const errors: RefundErrors = {
    ...(!amount && { amount: texts.amount }),
    ...(!draft.reasonCode && { reasonCode: texts.reasonCode }),
    ...(draft.reasonCode === "OTHER" && !text && { reasonText: texts.reasonText }),
    ...(text.length > REFUND_TEXT_MAX && { reasonText: texts.tooLong }),
  };
  if (!amount || !draft.reasonCode || Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, body: { amount, method: draft.method, reasonCode: draft.reasonCode, reasonText: text || null } };
}

export interface RefundFailure {
  /** The field to show it under; absent → a sentence for the whole dialog. */
  field?: RefundField;
  text: string;
}

function fieldFailure(error: ApiError): RefundFailure | null {
  const errors = (error.problem as { errors?: { field?: string; code?: string }[] }).errors ?? [];
  for (const { field, code } of errors) {
    if (field === "amount") return { field, text: texts.amount };
    if (field === "reasonCode") return { field, text: texts.reasonCode };
    if (field === "method") return { field, text: "Chọn cách hoàn tiền." };
    if (field === "reasonText") return { field, text: code === "TOO_LONG" ? texts.tooLong : texts.reasonText };
  }
  return null;
}

/** Why a refund request did not go through (API 05 §3.4, §5), branching on the Problem `code`. */
export function refundFailure(error: unknown): RefundFailure {
  if (!(error instanceof ApiError)) return { text: "Chưa gửi được. Kiểm tra mạng rồi thử lại." };
  switch (error.code) {
    case "REFUND_AMOUNT_EXCEEDS_REFUNDABLE":
      return exceedsFailure(error);
    case "VALIDATION_FAILED":
      return fieldFailure(error) ?? { text: "Thông tin chưa hợp lệ. Kiểm tra lại các ô rồi gửi lại." };
    case "PAYMENT_NOT_FOUND":
      return { text: "Không tìm thấy thanh toán này ở chi nhánh đang chọn." };
    case "PERMISSION_DENIED":
    case "BRANCH_SCOPE_DENIED":
      return { text: "Bạn không có quyền tạo hoàn tiền ở chi nhánh này." };
    case "IDEMPOTENCY_IN_PROGRESS":
      return { text: "Yêu cầu trước đang được xử lý. Đợi vài giây rồi thử lại." };
    default:
      return { text: "Chưa gửi được, có lỗi chưa rõ. Thử lại sau ít phút." };
  }
}

/** The three answers to a `REQUESTED` refund (API 05 §3.4, D3k screen 40). */
export type RefundDecisionKind = "approve" | "adjust" | "reject";

export type DecisionField = "amount" | "reason";
export type DecisionErrors = Partial<Record<DecisionField, string>>;

const decisionTexts = {
  amount: "Nhập số tiền hoàn mới, lớn hơn 0.",
  adjustReason: "Ghi lý do sửa số tiền.",
  rejectReason: "Ghi lý do từ chối.",
};

export interface AdjustDraft {
  amount: string;
  reason: string;
  /** Decision BK9: how the money goes back may change too while `REQUESTED`. */
  method?: RefundMethod;
}

/** `currentMethod` is the refund's: the draft's method goes only when it differs (BK9). */
export function validateAdjust(
  draft: AdjustDraft,
  currentMethod?: RefundMethod,
): { ok: true; body: AdjustRefundBody } | { ok: false; errors: DecisionErrors } {
  const amount = parsePrice(draft.amount);
  const reason = draft.reason.trim();
  const errors: DecisionErrors = {
    ...(!amount && { amount: decisionTexts.amount }),
    ...(!reason && { reason: decisionTexts.adjustReason }),
    ...(reason.length > REFUND_TEXT_MAX && { reason: texts.tooLong }),
  };
  if (Object.keys(errors).length || !amount) return { ok: false, errors };
  const method = draft.method && draft.method !== currentMethod ? { method: draft.method } : {};
  return { ok: true, body: { amount, ...method, adjustReason: reason } };
}

export function validateReject(draft: { reason: string }): { ok: true; body: RejectRefundBody } | { ok: false; errors: DecisionErrors } {
  const reason = draft.reason.trim();
  if (!reason) return { ok: false, errors: { reason: decisionTexts.rejectReason } };
  if (reason.length > REFUND_TEXT_MAX) return { ok: false, errors: { reason: texts.tooLong } };
  return { ok: true, body: { reason } };
}

export interface DecisionFailure {
  /** The refund is no longer `REQUESTED` (or gone): the dialog closes and the panel explains it. */
  conflict?: true;
  field?: DecisionField;
  text: string;
}

/** What did not happen, for "Thanh toán vừa thay đổi nên chưa …" (412 VERSION_CONFLICT, BE #205). */
const changedVerbs: Record<RefundDecisionKind | "start" | RefundProcessKind, string> = {
  approve: "duyệt",
  adjust: "lưu",
  reject: "từ chối",
  start: "bắt đầu hoàn",
  complete: "xác nhận đã hoàn",
  fail: "đánh dấu không hoàn được",
};

/**
 * The Payment moved on since it was shown (`412 VERSION_CONFLICT`; `409 CONCURRENT_MODIFICATION` when two commands
 * raced): nothing changed, the hook reloads the Payment and the user checks again.
 */
export function paymentChangedText(kind: keyof typeof changedVerbs): string {
  return `Thanh toán vừa thay đổi nên chưa ${changedVerbs[kind]}. Đã tải lại, kiểm tra lại rồi bấm lần nữa.`;
}

const stepUpTexts: Record<RefundDecisionKind, string> = {
  approve: "Cần xác thực lại để duyệt hoàn tiền. Bấm “Duyệt hoàn tiền” để thử lại.",
  adjust: "Cần xác thực lại để sửa số tiền. Bấm “Lưu số tiền” để thử lại.",
  reject: "Cần xác thực lại để từ chối hoàn tiền. Bấm “Từ chối hoàn tiền” để thử lại.",
};

/** Why approve / adjust / reject did not go through, branching on the Problem `code`. */
export function decisionFailure(error: unknown, kind: RefundDecisionKind): DecisionFailure {
  if (!(error instanceof ApiError)) return { text: "Chưa gửi được. Kiểm tra mạng rồi thử lại." };
  switch (error.code) {
    case "REFUND_INVALID_TRANSITION":
    case "REFUND_NOT_FOUND":
      return { conflict: true, text: "" };
    case "STEP_UP_REQUIRED":
      return { text: stepUpTexts[kind] };
    case "VERSION_CONFLICT":
    case "CONCURRENT_MODIFICATION":
      return { text: paymentChangedText(kind) };
    case "REFUND_AMOUNT_EXCEEDS_REFUNDABLE":
      return exceedsFailure(error);
    case "VALIDATION_FAILED": {
      const errors = (error.problem as { errors?: { field?: string; code?: string }[] }).errors ?? [];
      for (const { field, code } of errors) {
        if (field === "amount") return { field: "amount", text: decisionTexts.amount };
        if (field === "adjustReason" || field === "reason")
          return { field: "reason", text: code === "TOO_LONG" ? texts.tooLong : kind === "reject" ? decisionTexts.rejectReason : decisionTexts.adjustReason };
      }
      return { text: "Thông tin chưa hợp lệ. Kiểm tra lại rồi gửi lại." };
    }
    case "PERMISSION_DENIED":
    case "BRANCH_SCOPE_DENIED":
      return { text: "Bạn không có quyền duyệt hoàn tiền ở chi nhánh này." };
    case "IDEMPOTENCY_IN_PROGRESS":
      return { text: "Yêu cầu trước đang được xử lý. Đợi vài giây rồi thử lại." };
    default:
      return { text: "Chưa gửi được, có lỗi chưa rõ. Thử lại sau ít phút." };
  }
}

/** "12:40", or "14/12 12:40" for another day (Branch time). */
export function refundTime(instant: string, now: Date = new Date()): string {
  const time = formatBranchTime(instant);
  return formatBranchDate(instant) === formatBranchDate(now.toISOString()) ? time : `${formatBranchDayMonth(instant)} ${time}`;
}

/**
 * Who asked: "Bạn" for the signed-in user, else "Nhân viên"; `null` is the system (Decision G6). The API gives only
 * the user id, so no name.
 */
export function refundRequester(refund: BranchRefund, meId: string): string {
  if (!refund.requestedByUserId) return "Hệ thống";
  return refund.requestedByUserId === meId ? "Bạn" : "Nhân viên";
}

/** The requester approved it themself (Decision G7; the audit says `selfApproved`). */
export function isSelfApproved(refund: BranchRefund): boolean {
  return refund.approvedByUserId !== null && refund.approvedByUserId === refund.requestedByUserId;
}

/** A system refund for a cancelled Order cannot be rejected, only adjusted then approved (Decision BK5). */
export function canReject(refund: BranchRefund): boolean {
  return !(refund.requestedByUserId === null && refund.reasonCode === "ORDER_CANCELLED");
}

/**
 * `422 REFUND_AMOUNT_EXCEEDS_REFUNDABLE` (API 05 §3.4): the problem carries the server's limit at that moment
 * (`refundableAmount`, BE #200); the client never computes it. An older answer without it still reads well.
 */
function exceedsFailure(error: ApiError): { field: "amount"; text: string } {
  const limit = (error.problem as { refundableAmount?: unknown }).refundableAmount;
  if (typeof limit !== "number") return { field: "amount", text: "Vượt số còn hoàn được. Đã tải lại thanh toán, kiểm tra lại số tiền." };
  return { field: "amount", text: `Vượt số còn hoàn được: tối đa ${formatVnd(limit)}. Đã tải lại thanh toán.` };
}

/** The two ways to close a `PROCESSING` refund (D3k screen 40, BK7). `start` needs no dialog. */
export type RefundProcessKind = "complete" | "fail";

export const PROVIDER_REFERENCE_MAX = 128;

/** A finalized `REFUND_EVIDENCE` upload, as the complete dialog shows it. */
export interface UploadedEvidence {
  storedObjectId: string;
  name: string;
  sizeBytes: number;
}

export interface CompleteDraft {
  method: RefundMethod;
  providerReference: string;
  evidence: UploadedEvidence | null;
}

export type ProcessField = "providerReference" | "evidence" | "reason";
export type ProcessErrors = Partial<Record<ProcessField, string>>;

const processTexts = {
  providerReference: "Nhập mã giao dịch ngân hàng của lần chuyển trả.",
  referenceTooLong: `Tối đa ${PROVIDER_REFERENCE_MAX} ký tự.`,
  evidence: "Chọn ảnh hoặc PDF chứng từ hoàn tiền.",
  evidenceUnusable: "Chứng từ này không dùng được nữa. Chọn tệp khác.",
  failReason: "Ghi lý do không hoàn được.",
};

/** API 05 §3.4: the bank reference is required for a transfer back, optional for cash; the evidence always. */
export function validateComplete(draft: CompleteDraft): { ok: true; body: CompleteRefundBody } | { ok: false; errors: ProcessErrors } {
  const reference = draft.providerReference.trim();
  const errors: ProcessErrors = {
    ...(draft.method === "MANUAL_BANK_TRANSFER" && !reference && { providerReference: processTexts.providerReference }),
    ...(reference.length > PROVIDER_REFERENCE_MAX && { providerReference: processTexts.referenceTooLong }),
    ...(!draft.evidence && { evidence: processTexts.evidence }),
  };
  if (Object.keys(errors).length || !draft.evidence) return { ok: false, errors };
  return { ok: true, body: { providerReference: reference || null, evidenceObjectId: draft.evidence.storedObjectId } };
}

export function validateFail(draft: { reason: string }): { ok: true; body: FailRefundBody } | { ok: false; errors: ProcessErrors } {
  const reason = draft.reason.trim();
  if (!reason) return { ok: false, errors: { reason: processTexts.failReason } };
  if (reason.length > REFUND_TEXT_MAX) return { ok: false, errors: { reason: texts.tooLong } };
  return { ok: true, body: { reason } };
}

export interface ProcessFailure {
  /** The refund is no longer where this action applies (or gone): the dialog closes and the panel explains it. */
  conflict?: true;
  field?: ProcessField;
  text: string;
}

/** Why start / complete / fail did not go through (API 05 §3.4, BK7), branching on the Problem `code`. */
export function processFailure(error: unknown, kind: "start" | RefundProcessKind): ProcessFailure {
  if (!(error instanceof ApiError)) return { text: "Chưa gửi được. Kiểm tra mạng rồi thử lại." };
  switch (error.code) {
    case "REFUND_INVALID_TRANSITION":
    case "REFUND_NOT_FOUND":
      return { conflict: true, text: "" };
    case "VERSION_CONFLICT":
    case "CONCURRENT_MODIFICATION":
      return { text: paymentChangedText(kind) };
    case "VALIDATION_FAILED": {
      const errors = (error.problem as { errors?: { field?: string; code?: string }[] }).errors ?? [];
      for (const { field, code } of errors) {
        if (field === "evidenceObjectId") return { field: "evidence", text: processTexts.evidenceUnusable };
        if (field === "providerReference")
          return { field: "providerReference", text: code === "TOO_LONG" ? processTexts.referenceTooLong : processTexts.providerReference };
        if (field === "reason") return { field: "reason", text: code === "TOO_LONG" ? texts.tooLong : processTexts.failReason };
      }
      return { text: "Thông tin chưa hợp lệ. Kiểm tra lại rồi gửi lại." };
    }
    case "PERMISSION_DENIED":
    case "BRANCH_SCOPE_DENIED":
      return { text: "Bạn không có quyền xử lý hoàn tiền ở chi nhánh này." };
    case "IDEMPOTENCY_IN_PROGRESS":
      return { text: "Yêu cầu trước đang được xử lý. Đợi vài giây rồi thử lại." };
    default:
      return { text: "Chưa gửi được, có lỗi chưa rõ. Thử lại sau ít phút." };
  }
}

/** `REFUND_EVIDENCE` policy (API 06 §1): checked before anything is sent. */
export const EVIDENCE_MAX_BYTES = 5 * 1024 * 1024;
export const EVIDENCE_TYPES: readonly UploadMimeType[] = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
export const EVIDENCE_ACCEPT = EVIDENCE_TYPES.join(",");

const evidenceRefused = (fileName: string) => `“${fileName}” không dùng được: chỉ nhận ảnh JPG, PNG, WebP hoặc PDF, tối đa 5 MB.`;

export function checkEvidenceFile(file: File): { ok: true; contentType: UploadMimeType } | { ok: false; message: string } {
  const contentType = EVIDENCE_TYPES.find((t) => t === file.type);
  if (!contentType || file.size === 0 || file.size > EVIDENCE_MAX_BYTES) return { ok: false, message: evidenceRefused(file.name) };
  return { ok: true, contentType };
}

/** Why the evidence upload failed (API 06 §1, Decision AF2); `null` when it was cancelled. */
export function evidenceUploadText(error: unknown, fileName: string): string | null {
  if (error instanceof StorageUploadError) return error.kind === "aborted" ? null : `Chưa tải được “${fileName}”. Kiểm tra mạng rồi chọn lại tệp.`;
  if (error instanceof UnusableUploadError) return `Không đọc được “${fileName}”. Chọn tệp khác.`;
  if (!(error instanceof ApiError)) return `Chưa tải được “${fileName}”. Bạn thử lại sau ít phút nhé.`;
  switch (error.code) {
    case "UPLOAD_EXPIRED":
      // The intent passed its 10 minutes: picking the file again starts a new one (same text as FE #150).
      return "Phiên tải lên đã hết hạn, vui lòng chọn lại ảnh.";
    case "UPLOAD_TOO_LARGE":
    case "UPLOAD_MIME_MISMATCH":
    case "VALIDATION_FAILED":
      return evidenceRefused(fileName);
    case "UPLOAD_CHECKSUM_MISMATCH":
    case "UPLOAD_NOT_FOUND_IN_STORAGE":
      return `“${fileName}” bị lỗi khi tải lên. Chọn lại tệp nhé.`;
    case "PERMISSION_DENIED":
      return "Bạn không có quyền tải chứng từ hoàn tiền.";
    default:
      return `Chưa tải được “${fileName}”. Bạn thử lại sau ít phút nhé.`;
  }
}

/** "1,2 MB", "820 KB" (D3k screen 40 file row). */
export function fileSize(bytes: number): string {
  const format = (n: number) => new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 }).format(n);
  return bytes >= 1024 * 1024 ? `${format(bytes / (1024 * 1024))} MB` : `${format(Math.max(bytes / 1024, 1))} KB`;
}

/** The settlement after refunds (BK6) as a header badge (D3k screen 40); other settlements have their own. */
export function settlementBadge(status: BranchPayment["settlementStatus"]): { label: string; tone: StatusBadgeTone } | null {
  if (status === "REFUNDED") return { label: "Đã hoàn tiền", tone: "neutral" };
  if (status === "PARTIALLY_REFUNDED") return { label: "Đã hoàn một phần", tone: "info" };
  return null;
}
