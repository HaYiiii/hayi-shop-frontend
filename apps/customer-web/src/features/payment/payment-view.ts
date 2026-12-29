import type { CustomerComponents } from "@hayi/api-client";
import { branchDaysFromToday, formatBranchDayMonth, formatBranchTime, formatVnd } from "@hayi/domain-utils";
import type { StatusBadgeTone } from "@hayi/ui";

type Schemas = CustomerComponents["schemas"];
export type CustomerPayment = Schemas["CustomerPayment"];
export type QrTransaction = Schemas["QrTransaction"];
export type PaymentOption = Schemas["CheckoutPaymentOption"];

/** The QR option's line at checkout (D3j screen 5c), from the server's prepayment rule. */
export function qrOptionNote(option: PaymentOption): string {
  switch (option.prepaymentRequirement) {
    case "FULL_PREPAYMENT_REQUIRED":
      return "Trả trước toàn bộ qua QR.";
    case "PARTIAL_PREPAYMENT_REQUIRED":
      return `Trả trước ${formatVnd(option.requiredPrepaymentAmount)} qua QR, phần còn lại trả tại quầy.`;
    case "NOT_REQUIRED":
      return "Chuyển khoản qua QR, tiệm kiểm tra rồi xác nhận đơn.";
  }
}

export interface Prepayment {
  /** What the QR asks for right after placing: the required prepayment, else the whole order (API 05 §2, BF1). */
  now: number;
  /** Paid at the counter on pickup; 0 unless only part is prepaid. */
  atStore: number;
  /** Minutes after placing to transfer within (the Branch's `dueMinutes`). */
  dueMinutes: number | null;
}

/**
 * D3j screen 5c "Trả trước": both amounts are the server's (grand total and required prepayment); the counter part is
 * only their difference, shown, never sent.
 */
export function prepayment(option: PaymentOption, grandTotal: number): Prepayment {
  const now = option.requiredPrepaymentAmount > 0 ? option.requiredPrepaymentAmount : grandTotal;
  return { now, atStore: Math.max(grandTotal - now, 0), dueMinutes: option.paymentDueInMinutes ?? null };
}

/** Where a QR payment stands for the customer (D3j screens 6c, 6d, 7d). */
export type PayState = "unpaid" | "dueMissed" | "verifying" | "deposit" | "paid" | "cancelled";

const prepaid = (p: CustomerPayment) => p.requiredPrepaymentAmount > 0 && p.verifiedNetPaidAmount >= p.requiredPrepaymentAmount;
const latest = (p: CustomerPayment) => p.transactions.at(-1);

export function payState(p: CustomerPayment, now: Date = new Date()): PayState {
  if (p.settlementStatus === "CANCELLED" || p.settlementStatus === "REFUNDED") return "cancelled";
  // Paid, then part of it went back (a refund on an order that goes on): nothing more to pay before pickup.
  if (p.settlementStatus === "PAID" || p.settlementStatus === "PARTIALLY_REFUNDED") return "paid";
  if (prepaid(p)) return "deposit";
  if (p.transactions.some((t) => t.status === "CUSTOMER_REPORTED")) return "verifying";
  if (p.workflowState === "REVIEW_REQUIRED" || (p.paymentDueAt && now.getTime() >= Date.parse(p.paymentDueAt))) return "dueMissed";
  return "unpaid";
}

/** What the order screen says about a QR payment (D3j screen 7d). */
export function payText(state: PayState, p: CustomerPayment, timeZone?: string): { label: string; tone: StatusBadgeTone; note: string } {
  const due = p.paymentDueAt ? formatBranchTime(p.paymentDueAt, timeZone) : null;
  switch (state) {
    case "unpaid":
      return { label: "Chưa thanh toán", tone: "warning", note: `Chuyển trước ${due ?? "hạn"} để giữ khung giờ. Quá hạn, tiệm sẽ xem lại đơn.` };
    case "verifying": {
      const reported = p.transactions.find((t) => t.status === "CUSTOMER_REPORTED")?.customerReportedAt;
      const at = reported ? ` lúc ${formatBranchTime(reported, timeZone)}` : "";
      return { label: "Chờ tiệm kiểm tra", tone: "info", note: `Bạn báo đã chuyển${at}. Tiệm kiểm tra rồi xác nhận đơn.` };
    }
    case "deposit":
      return { label: "Đã nhận tiền cọc", tone: "success", note: "Tiệm đã nhận đủ tiền cọc. Phần còn lại trả tại quầy khi lấy nước." };
    case "paid":
      return { label: "Đã nhận đủ", tone: "success", note: "Tiệm đã nhận đủ tiền. Không cần trả thêm khi lấy nước." };
    case "dueMissed":
      return {
        label: "Quá hạn trả trước",
        tone: "danger",
        note: `Tiệm chưa nhận đủ tiền${due ? ` trước ${due}` : ""}. Tiệm đang xem lại đơn và có thể huỷ nếu không nhận được tiền.`,
      };
    case "cancelled":
      return { label: "Đã huỷ", tone: "neutral", note: "Đơn đã huỷ, không cần chuyển khoản." };
  }
}

export type CustomerRefund = Schemas["CustomerRefund"];

/** "13:05 hôm nay", or "13:05 ngày 02/12" on another day, in the Branch's timezone. */
export function whenText(instant: string, timeZone?: string, now: Date = new Date()): string {
  const time = formatBranchTime(instant, timeZone);
  return branchDaysFromToday(instant, now, timeZone) === 0 ? `${time} hôm nay` : `${time} ngày ${formatBranchDayMonth(instant, timeZone)}`;
}

/** Still moving: the order screen keeps following the Payment while one of these is open. */
export const isOpenRefund = (r: CustomerRefund) => r.status === "REQUESTED" || r.status === "APPROVED" || r.status === "PROCESSING";

export const refundMethodText = (method: CustomerRefund["method"]) => (method === "CASH" ? "Tiền mặt tại quầy" : "Chuyển khoản lại");

/**
 * A refund in plain words for the customer (D3k screen 7e, API 05 §1). `cancelledAt` is when the order was cancelled,
 * if it was: a refund the system made then may still change amount before the shop approves it (G6).
 */
export function refundText(
  r: CustomerRefund,
  { cancelledAt, timeZone, now = new Date() }: { cancelledAt?: string | null; timeZone?: string; now?: Date } = {},
): { label: string; tone: StatusBadgeTone; note: string; callShop: boolean } {
  const when = (instant: string) => whenText(instant, timeZone, now);
  switch (r.status) {
    case "REQUESTED":
      return {
        label: "Chờ tiệm xem",
        tone: "warning",
        note: cancelledAt
          ? `Đơn đã huỷ lúc ${when(cancelledAt)}. Tiệm đang xem yêu cầu hoàn tiền; số tiền có thể thay đổi theo chính sách hoàn tiền của tiệm.`
          : "Tiệm đang xem yêu cầu hoàn tiền.",
        callShop: false,
      };
    case "APPROVED":
    case "PROCESSING":
      return {
        label: "Đang hoàn tiền",
        tone: "info",
        note: r.method === "CASH" ? "Tiệm đã duyệt, bạn nhận tiền mặt tại quầy." : "Tiệm đã duyệt và đang chuyển tiền lại cho bạn.",
        callShop: false,
      };
    case "COMPLETED": {
      const at = r.completedAt ? ` lúc ${when(r.completedAt)}` : "";
      return {
        label: "Đã hoàn tiền",
        tone: "success",
        note: r.method === "CASH" ? `Tiệm đã hoàn tiền mặt${at}.` : `Tiệm đã hoàn tiền${at}. Tiền về tài khoản tuỳ ngân hàng của bạn.`,
        callShop: false,
      };
    }
    case "FAILED":
      return { label: "Tiệm chưa hoàn được", tone: "warning", note: "Tiệm chưa chuyển được tiền và sẽ liên hệ bạn. Bạn cũng có thể gọi tiệm.", callShop: true };
    case "CANCELLED":
      return { label: "Không hoàn", tone: "neutral", note: "Tiệm đã huỷ yêu cầu hoàn tiền này. Gọi tiệm nếu bạn cần hỏi thêm.", callShop: true };
  }
}

/** The amount asked before pickup: the required prepayment, else the whole order. */
export const requiredNow = (p: CustomerPayment) => (p.requiredPrepaymentAmount > 0 ? p.requiredPrepaymentAmount : p.payableAmount);

/** The payment step of the progress (D3j screen 7d), between "Đã đặt đơn" and the shop's confirmation. */
export function payStep(state: PayState, p: CustomerPayment, timeZone?: string): { label: string; state: "done" | "now"; at: string | null } | null {
  if (state === "cancelled") return null;
  if (state === "paid" || state === "deposit") {
    const verified = p.transactions.filter((t) => t.status === "SUCCEEDED" && t.verifiedAt).at(-1)?.verifiedAt;
    return { label: "Tiệm đã nhận tiền", state: "done", at: verified ? formatBranchTime(verified, timeZone) : null };
  }
  return { label: state === "verifying" ? "Tiệm đang kiểm tra tiền" : "Chờ bạn chuyển khoản", state: "now", at: null };
}

/** What the QR screen shows (D3j screens 6b, 6d). */
export type QrView =
  /** Ask the server for the open QR (it returns the one still valid, or a new one). */
  | { kind: "create" }
  | { kind: "active"; qr: QrTransaction }
  /** The QR ran out before the customer reported a transfer: a new one may be made. */
  | { kind: "expired"; code: string; at: string | null }
  /** The shop did not find the transfer (transaction `FAILED`): a new one may be made. */
  | { kind: "rejected"; code: string }
  /** Past the deadline or under review: no new QR, only "Gọi tiệm" (BD2, BF3). */
  | { kind: "dueMissed" }
  /** Reported, waiting for the shop to check. */
  | { kind: "reported" }
  /** Nothing (more) to pay before pickup. */
  | { kind: "settled" }
  | { kind: "cancelled" }
  /** Not a QR order, or the Branch has no valid receiver (`PAYMENT_METHOD_NOT_AVAILABLE`). */
  | { kind: "unavailable" };

/** Before any QR: what the Payment allows (API 05 §2). */
export function qrStart(p: CustomerPayment, now: Date = new Date()): QrView {
  if (p.method !== "MANUAL_QR_TRANSFER") return { kind: "unavailable" };
  switch (payState(p, now)) {
    case "paid":
    case "deposit":
      return { kind: "settled" };
    case "cancelled":
      return { kind: "cancelled" };
    case "verifying":
      return { kind: "reported" };
    case "dueMissed":
      return { kind: "dueMissed" };
    case "unpaid": {
      const last = latest(p);
      return last?.status === "FAILED" ? { kind: "rejected", code: last.transactionCode } : { kind: "create" };
    }
  }
}

/** An open QR as time passes: the payment deadline first, then the QR's own expiry. */
export function qrNow(qr: QrTransaction, paymentDueAt: string | null, now: Date = new Date()): QrView {
  if (paymentDueAt && now.getTime() >= Date.parse(paymentDueAt)) return { kind: "dueMissed" };
  if (now.getTime() >= Date.parse(qr.expiresAt)) return { kind: "expired", code: qr.transactionCode, at: qr.expiresAt };
  return { kind: "active", qr };
}

/** A refused "create QR", by Problem `code`; `null` = try again (network, 5xx, a twin request still running). */
export function qrRefusal(code: string | undefined): QrView | null {
  switch (code) {
    case "PAYMENT_TRANSACTION_INVALID_STATE":
      return { kind: "dueMissed" };
    case "PAYMENT_ALREADY_SETTLED":
      return { kind: "settled" };
    case "PAYMENT_METHOD_NOT_AVAILABLE":
      return { kind: "unavailable" };
    default:
      return null;
  }
}

/** Time left as "14:32" (minutes:seconds), "1:05:09" past an hour; never below zero. */
export function countdown(ms: number): string {
  const total = Math.max(Math.ceil(ms / 1000), 0);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${String(m).padStart(2, "0")}:${s}`;
}
