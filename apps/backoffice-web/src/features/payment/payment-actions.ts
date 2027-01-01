import { ApiError } from "@hayi/api-client";
import type { BranchPayment, BranchPaymentTransaction } from "./api/payment-review";

/** The Payment of a cancelled Order still has a reported transfer to verify or reject (Decision BR2, BR5). */
export function isLateTransfer(payment: BranchPayment): boolean {
  return payment.labels.includes("CANCELLED_TRANSFER_PENDING");
}

/** A cancelled or refunded Payment takes only a late reported transfer (Decision BR3, BR5); the server says the last word. */
function closedTo(tx: BranchPaymentTransaction, payment: BranchPayment): boolean | null {
  if (payment.settlementStatus !== "CANCELLED" && payment.settlementStatus !== "REFUNDED") return null;
  return isLateTransfer(payment) && tx.status === "CUSTOMER_REPORTED";
}

/** Verify takes a reported, open or expired transaction (Decision BI). */
export function canVerify(tx: BranchPaymentTransaction, payment: BranchPayment): boolean {
  return closedTo(tx, payment) ?? (tx.status === "CUSTOMER_REPORTED" || tx.status === "CREATED" || tx.status === "EXPIRED");
}

/** Reject ("không thấy tiền") takes a reported or open transaction (Decision BI). */
export function canReject(tx: BranchPaymentTransaction, payment: BranchPayment): boolean {
  return closedTo(tx, payment) ?? (tx.status === "CUSTOMER_REPORTED" || tx.status === "CREATED");
}

/** Collect and hold need money still owed; the server says the last word (409). */
export function isOpen(payment: BranchPayment): boolean {
  return payment.settlementStatus === "UNPAID" || payment.settlementStatus === "PARTIALLY_PAID";
}

// Branches are in Vietnam (Asia/Ho_Chi_Minh): UTC+7 all year, no daylight saving.
const BRANCH_OFFSET_MS = 7 * 60 * 60 * 1000;

/** An instant as a `datetime-local` value at the Branch ("2026-12-15T13:30"). */
export function isoToBranchInput(iso: string): string {
  return new Date(Date.parse(iso) + BRANCH_OFFSET_MS).toISOString().slice(0, 16);
}

/** A `datetime-local` value typed in Branch time, as an instant; `null` when it is not one. */
export function branchInputToIso(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const at = Date.parse(`${value}:00Z`);
  return Number.isNaN(at) ? null : new Date(at - BRANCH_OFFSET_MS).toISOString();
}

export type ActionField = "receivedAmount" | "providerReference" | "reason" | "holdUntil" | "amount";

export interface ActionFailure {
  /** The field to show it under; absent → a sentence for the whole dialog. */
  field?: ActionField;
  text: string;
}

/** Texts per field and code: `REQUIRED` on `holdUntil` asks for a time, on `reason` for a reason. */
const fieldTexts: Record<"holdUntil" | "reason", Record<string, string>> = {
  holdUntil: { MUST_BE_FUTURE: "Chọn một thời điểm sau bây giờ.", REQUIRED: "Chọn giờ giữ đến." },
  reason: { REQUIRED: "Ghi lý do.", TOO_LONG: "Tối đa 500 ký tự." },
};

function fieldFailure(error: ApiError): ActionFailure | null {
  const errors = (error.problem as { errors?: { field?: string; code?: string }[] }).errors ?? [];
  for (const { field, code } of errors) {
    if (field === "holdUntil" || field === "reason") return { field, text: fieldTexts[field][code ?? ""] ?? "Giá trị chưa hợp lệ." };
    if (field === "receivedAmount" || field === "amount") return { field, text: "Nhập số tiền lớn hơn 0." };
    if (field === "providerReference") return { field, text: "Nhập mã giao dịch ngân hàng." };
  }
  return null;
}

/** Why a payment action did not go through (API 05 §5), branching on the Problem `code`. */
export function actionFailure(error: unknown): ActionFailure {
  if (!(error instanceof ApiError)) return { text: "Chưa gửi được. Kiểm tra mạng rồi thử lại." };
  switch (error.code) {
    case "PAYMENT_REFERENCE_DUPLICATE":
      return { field: "providerReference", text: "Mã giao dịch này đã dùng cho một lần xác nhận khác. Kiểm tra lại giao dịch." };
    case "VALIDATION_FAILED":
      return fieldFailure(error) ?? { text: "Thông tin chưa hợp lệ. Kiểm tra lại các ô rồi gửi lại." };
    case "PAYMENT_TRANSACTION_INVALID_STATE":
    case "PAYMENT_ALREADY_SETTLED":
    case "CONCURRENT_MODIFICATION":
      return { text: "Thanh toán vừa đổi ở nơi khác nên không làm được thao tác này. Đã tải lại, bạn xem trạng thái mới." };
    case "PAYMENT_HOLD_NOT_FOUND":
      return { text: "Lần giữ này không còn. Đã tải lại thanh toán." };
    case "PAYMENT_NOT_FOUND":
    case "PAYMENT_TRANSACTION_NOT_FOUND":
      return { text: "Không tìm thấy thanh toán hoặc giao dịch này ở chi nhánh đang chọn." };
    case "PERMISSION_DENIED":
    case "BRANCH_SCOPE_DENIED":
      return { text: "Bạn không có quyền làm thao tác này ở chi nhánh này." };
    default:
      return { text: "Chưa gửi được, có lỗi chưa rõ. Thử lại sau ít phút." };
  }
}

/** Codes after which the Payment on screen is stale and is loaded again. */
export const reloadCodes = new Set(["PAYMENT_TRANSACTION_INVALID_STATE", "PAYMENT_ALREADY_SETTLED", "CONCURRENT_MODIFICATION", "PAYMENT_HOLD_NOT_FOUND"]);

export interface PrepaymentShortfall {
  required: number;
  verified: number;
  missing: number;
  /** A reported transfer is still waiting for the shop to verify it. */
  pendingVerification: boolean;
}

/** The amounts of a `422 PREPAYMENT_NOT_SATISFIED` on confirm / start-preparing (API 04 §3.2); `null` otherwise. */
export function prepaymentShortfall(error: unknown): PrepaymentShortfall | null {
  if (!(error instanceof ApiError) || error.code !== "PREPAYMENT_NOT_SATISFIED") return null;
  const { requiredPrepaymentAmount: required, verifiedNetPaidAmount: verified, reasons } = error.problem as {
    requiredPrepaymentAmount?: unknown;
    verifiedNetPaidAmount?: unknown;
    reasons?: unknown;
  };
  if (typeof required !== "number" || typeof verified !== "number") return null;
  return {
    required,
    verified,
    missing: Math.max(required - verified, 0),
    pendingVerification: Array.isArray(reasons) && reasons.includes("PAYMENT_PENDING_VERIFICATION"),
  };
}
