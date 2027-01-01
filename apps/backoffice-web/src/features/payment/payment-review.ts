import { branchDaysFromToday, formatBranchDayMonth, formatBranchTime } from "@hayi/domain-utils";
import type { StatusBadgeTone } from "@hayi/ui";
import type { BranchPaymentTransaction, PaymentReviewItem, PaymentReviewLabel, PaymentReviewOpenRefund } from "./api/payment-review";
import { refundMethod } from "./refunds";

export interface Label {
  label: string;
  tone: StatusBadgeTone;
}

/** D3j screen 33 (Staff Ops §16.6, Decision BH). */
const labels: Record<PaymentReviewLabel, Label> = {
  PENDING_VERIFICATION: { label: "Chờ kiểm tra", tone: "warning" },
  PAYMENT_EXPIRING: { label: "Sắp hết hạn", tone: "danger" },
  REVIEW_REQUIRED: { label: "Cần xem lại", tone: "danger" },
  PARTIALLY_PAID: { label: "Trả trước chưa đủ", tone: "neutral" },
  UNDERPAYMENT: { label: "Chuyển thiếu", tone: "neutral" },
  OVERPAYMENT: { label: "Chuyển dư", tone: "neutral" },
  STAFF_HOLD: { label: "Đang giữ", tone: "info" },
  // Decision BR2/BR5: a transfer still reported on a cancelled Order.
  CANCELLED_TRANSFER_PENDING: { label: "Chuyển khoản chờ xác minh (đơn đã huỷ)", tone: "warning" },
  // BE #188 (BK3, D3k screen 43).
  REFUND_REQUESTED: { label: "Hoàn do huỷ đơn", tone: "warning" },
  REFUND_APPROVAL_REQUIRED: { label: "Chờ duyệt hoàn", tone: "warning" },
  REFUND_PROCESSING: { label: "Đang hoàn tiền", tone: "info" },
};

export function reviewLabel(label: PaymentReviewLabel): Label {
  return labels[label];
}

/** The filter chips, in the design's order (D3j screen 33, then the refund labels of D3k screen 43). */
export const labelChips: { label: string; value: PaymentReviewLabel | undefined }[] = [
  { label: "Tất cả", value: undefined },
  ...(
    [
      "PENDING_VERIFICATION",
      "PAYMENT_EXPIRING",
      "REVIEW_REQUIRED",
      "PARTIALLY_PAID",
      "UNDERPAYMENT",
      "OVERPAYMENT",
      "STAFF_HOLD",
      "CANCELLED_TRANSFER_PENDING",
      "REFUND_REQUESTED",
      "REFUND_APPROVAL_REQUIRED",
      "REFUND_PROCESSING",
    ] as const
  ).map((value) => ({ label: labels[value].label, value })),
];

export function isReviewLabel(value: unknown): value is PaymentReviewLabel {
  return typeof value === "string" && Object.hasOwn(labels, value);
}

/** "12:20 · còn 2 phút" / "11:55 · quá 23 phút"; a held Payment waits, so it shows no countdown. */
export function dueText(paymentDueAt: string | null, now: Date, held: boolean) {
  if (!paymentDueAt) return null;
  const time = formatBranchTime(paymentDueAt);
  if (held) return { time, note: "đang giữ", late: false };
  const ms = Date.parse(paymentDueAt) - now.getTime();
  const minutes = Math.floor(Math.abs(ms) / 60_000);
  if (ms >= 0) return { time, note: minutes === 0 ? "còn dưới 1 phút" : `còn ${minutes} phút`, late: false };
  return { time, note: `quá ${Math.max(minutes, 1)} phút`, late: true };
}

/** The latest transfer the customer reported, as the queue's "Khách báo chuyển" cell. */
export function reportedText(item: PaymentReviewItem) {
  const reports = item.reportedTransactions;
  const last = reports.at(-1);
  if (!last) return null;
  const meta = [formatBranchTime(last.reportedAt), last.hasEvidence ? "có ảnh" : "không ảnh", ...(reports.length > 1 ? [`lần ${reports.length}`] : [])];
  return {
    code: last.transactionCode,
    amount: last.amount,
    meta: meta.join(" · "),
    warning: reports.some((r) => r.evidenceUsedElsewhere) ? "Ảnh này cũng gắn với đơn khác" : null,
  };
}

/**
 * The queue's "Hoàn tiền" cell: the Payment's oldest open refund (D3k screen 43, BE #231). A system refund comes
 * from a paid cancel (G6) and its amount needs checking; once approved, the method matters more than who asked.
 * A refund stays open across days: a time not today carries its day ("14/12 12:40").
 */
export function openRefundText(refund: PaymentReviewOpenRefund, now: Date) {
  const at = (instant: string) => {
    const time = formatBranchTime(instant);
    return branchDaysFromToday(instant, now) === 0 ? time : `${formatBranchDayMonth(instant)} ${time}`;
  };
  const approved = refund.status !== "REQUESTED";
  const system = refund.createdBy.type === "SYSTEM";
  const who = approved ? refundMethod(refund.method).toLowerCase() : system ? "hệ thống" : (refund.createdBy.displayName ?? "nhân viên");
  const meta = approved
    ? [`Đã duyệt ${at(refund.approvedAt ?? refund.createdAt)}`, ...(refund.approvedBy?.displayName ? [refund.approvedBy.displayName] : [])]
    : system
      ? [`Huỷ đơn ${at(refund.createdAt)}`, "kiểm tra số tiền"]
      : [`Tạo ${at(refund.createdAt)}`];
  return { amount: refund.amount, who, meta: meta.join(" · "), more: Math.max(refund.openRefundCount - 1, 0) };
}

/** What is still missing of the prepayment ("Còn thiếu"), never negative. */
export function outstandingDeposit(p: { requiredPrepaymentAmount: number; verifiedNetPaidAmount: number }): number {
  return Math.max(p.requiredPrepaymentAmount - p.verifiedNetPaidAmount, 0);
}

const transactionStates: Record<BranchPaymentTransaction["status"], Label> = {
  CREATED: { label: "Chờ chuyển", tone: "neutral" },
  PENDING: { label: "Chờ chuyển", tone: "neutral" },
  CUSTOMER_REPORTED: { label: "Khách báo đã chuyển", tone: "info" },
  PROCESSING: { label: "Đang xử lý", tone: "info" },
  SUCCEEDED: { label: "Đã xác minh", tone: "success" },
  FAILED: { label: "Không thấy tiền", tone: "danger" },
  EXPIRED: { label: "Hết hạn", tone: "neutral" },
  CANCELLED: { label: "Đã huỷ", tone: "neutral" },
  REVERSED: { label: "Đã hoàn lại", tone: "neutral" },
};

export function transactionStatus(status: BranchPaymentTransaction["status"]): Label {
  return transactionStates[status];
}

export const prepaymentLabel = {
  NOT_REQUIRED: "Không bắt buộc",
  FULL_PREPAYMENT_REQUIRED: "Toàn bộ",
  PARTIAL_PREPAYMENT_REQUIRED: "Đặt cọc",
} as const;

/** A refund label (BK3): its queue is about refunds, not transfers to check. */
export function isRefundLabel(label: PaymentReviewLabel | undefined): boolean {
  return label === "REFUND_REQUESTED" || label === "REFUND_APPROVAL_REQUIRED" || label === "REFUND_PROCESSING";
}
