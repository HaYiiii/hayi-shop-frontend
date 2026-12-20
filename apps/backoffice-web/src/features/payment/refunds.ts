import { ApiError } from "@hayi/api-client";
import { formatBranchDate, formatBranchDayMonth, formatBranchTime, formatVnd } from "@hayi/domain-utils";
import type { StatusBadgeTone } from "@hayi/ui";
import { parsePrice } from "../catalog/product-form";
import type { AdjustRefundBody, RefundRequestBody, RejectRefundBody } from "./api/refunds";
import type { BranchRefund } from "./api/payment-review";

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
}

export function validateAdjust(draft: AdjustDraft): { ok: true; body: AdjustRefundBody } | { ok: false; errors: DecisionErrors } {
  const amount = parsePrice(draft.amount);
  const reason = draft.reason.trim();
  const errors: DecisionErrors = {
    ...(!amount && { amount: decisionTexts.amount }),
    ...(!reason && { reason: decisionTexts.adjustReason }),
    ...(reason.length > REFUND_TEXT_MAX && { reason: texts.tooLong }),
  };
  if (Object.keys(errors).length || !amount) return { ok: false, errors };
  return { ok: true, body: { amount, adjustReason: reason } };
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
