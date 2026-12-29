import type { StatusBadgeTone } from "@hayi/ui";
import type { OrderBoardItem, OrderStatus, PaymentMethod, SettlementStatus, StaffOrderAction } from "./api/orders";

interface Label {
  label: string;
  tone: StatusBadgeTone;
}

/** Lifecycle order: the STATUS view's columns (API 04 §3.1). */
export const statusOrder: OrderStatus[] = ["PENDING", "CONFIRMED", "PREPARING", "READY", "DELIVERING", "COMPLETED", "CANCELLED"];

/** Columns the STATUS view always shows; the others only when the page holds such an Order. */
export const activeStatuses: OrderStatus[] = ["PENDING", "CONFIRMED", "PREPARING", "READY"];

const statusLabels: Record<OrderStatus, Label> = {
  PENDING: { label: "Chờ xác nhận", tone: "warning" },
  CONFIRMED: { label: "Đã xác nhận", tone: "info" },
  PREPARING: { label: "Đang pha", tone: "promo" },
  READY: { label: "Sẵn sàng lấy", tone: "success" },
  DELIVERING: { label: "Đang giao", tone: "info" },
  COMPLETED: { label: "Hoàn tất", tone: "neutral" },
  CANCELLED: { label: "Đã huỷ", tone: "danger" },
};

export function orderStatusLabel(status: OrderStatus): Label {
  return statusLabels[status];
}

/** The payment as the Board shows it (D3i screen 8): method and how far it is settled. */
export function paymentLabel(method: PaymentMethod, settlement: SettlementStatus): Label {
  switch (settlement) {
    case "PAID":
      return { label: method === "PAY_AT_STORE" ? "Đã thu tại quầy" : "Đã chuyển khoản", tone: "success" };
    case "PARTIALLY_PAID":
      return { label: "Trả một phần", tone: "warning" };
    case "PARTIALLY_REFUNDED":
      return { label: "Đã hoàn một phần", tone: "neutral" };
    case "REFUNDED":
      return { label: "Đã hoàn tiền", tone: "neutral" };
    case "CANCELLED":
      return { label: "Thanh toán đã huỷ", tone: "neutral" };
    case "UNPAID":
      return method === "PAY_AT_STORE"
        ? { label: "Trả tại quầy · chưa thu", tone: "neutral" }
        : { label: "Chờ chuyển khoản", tone: "warning" };
  }
}

export interface PrepaymentState extends Label {
  /** Why confirm / start-preparing is missing, under the badge; `null` when nothing blocks. */
  hint: string | null;
}

/**
 * D3j screen 37: whether a QR Order's prepayment lets it be confirmed or prepared (the server's projection,
 * Decision C). `null` when the plain payment badge says enough: paid at the counter, or past start-preparing.
 */
export function prepaymentState(item: Pick<OrderBoardItem, "status" | "payment">): PrepaymentState | null {
  const { payment, status } = item;
  if (payment.method === "PAY_AT_STORE" || (status !== "PENDING" && status !== "CONFIRMED")) return null;
  if (payment.eligibleForConfirmation) return { label: "Đủ trả trước", tone: "success", hint: null };
  if (payment.ineligibleReasons.includes("PAYMENT_PENDING_VERIFICATION"))
    return { label: "Chờ kiểm tra chuyển khoản", tone: "info", hint: status === "PENDING" ? "Kiểm tra khoản chuyển trước khi xác nhận." : "Kiểm tra khoản chuyển trước khi pha." };
  return { label: "Chưa đủ trả trước", tone: "warning", hint: status === "PENDING" ? "Cần đủ trả trước để xác nhận." : "Cần thu đủ trước khi pha." };
}

const actionLabels: Record<StaffOrderAction, string> = {
  CONFIRM: "Xác nhận đơn",
  START_PREPARING: "Bắt đầu pha",
  MARK_READY: "Báo sẵn sàng",
  COMPLETE: "Khách đã nhận",
  CANCEL: "Huỷ đơn",
};

export function actionLabel(action: StaffOrderAction): string {
  return actionLabels[action];
}

/** "14:30 – 14:45", or the ASAP wording when the Order has no slot. */
export function slotLabel(slotStart: string | null, slotEnd: string | null): string {
  if (!slotStart) return "Lấy sớm nhất";
  return slotEnd ? `${slotStart} – ${slotEnd}` : slotStart;
}

/** How far the slot is: "Còn 12 phút", "Còn 2 giờ 5 phút", or past it. */
export function slotCountdown(minutesToSlot: number): Label {
  if (minutesToSlot < 0) return { label: "Đã qua giờ hẹn", tone: "danger" };
  if (minutesToSlot < 60) return { label: `Còn ${minutesToSlot} phút`, tone: minutesToSlot <= 15 ? "warning" : "neutral" };
  const hours = Math.floor(minutesToSlot / 60);
  const minutes = minutesToSlot % 60;
  return { label: minutes ? `Còn ${hours} giờ ${minutes} phút` : `Còn ${hours} giờ`, tone: "neutral" };
}

export interface SlotGroup {
  key: string;
  slotStart: string | null;
  slotEnd: string | null;
  minutesToSlot: number;
  items: OrderBoardItem[];
}

/** The SLOT view: the page's Orders per slot, in the server's order (API 04 §3.1 sorts by date, slot, placedAt). */
export function groupBySlot(items: OrderBoardItem[]): SlotGroup[] {
  const groups = new Map<string, SlotGroup>();
  for (const item of items) {
    const key = `${item.requestedDate}|${item.slotStart ?? ""}`;
    const group = groups.get(key);
    if (group) group.items.push(item);
    else groups.set(key, { key, slotStart: item.slotStart, slotEnd: item.slotEnd, minutesToSlot: item.minutesToSlot, items: [item] });
  }
  return [...groups.values()];
}

/** The STATUS view: one column per active status, plus any other status present on the page. */
export function groupByStatus(items: OrderBoardItem[]): { status: OrderStatus; items: OrderBoardItem[] }[] {
  return statusOrder
    .map((status) => ({ status, items: items.filter((i) => i.status === status) }))
    .filter((column) => activeStatuses.includes(column.status) || column.items.length > 0);
}

/** A masked phone carries `*` (API 04 §3.1: full only with CUSTOMER_PII_VIEW). */
export function isMaskedPhone(phone: string): boolean {
  return phone.includes("*");
}

/** Why a command did not go through (API 04 §3.2), as a clause after the order code. */
export function failureReason(code: string | null | undefined): string {
  switch (code) {
    case "ORDER_INVALID_TRANSITION":
      return "đơn vừa đổi trạng thái ở nơi khác";
    case "PREPAYMENT_NOT_SATISFIED":
      return "chưa đủ tiền trả trước";
    case "CHECKLIST_INCOMPLETE":
      return "checklist pha chế chưa xong";
    case "CANCEL_REASON_REQUIRED":
      return "cần ghi lý do huỷ";
    case "PERMISSION_DENIED":
      return "bạn không có quyền làm thao tác này ở trạng thái hiện tại";
    case "ORDER_NOT_FOUND":
      return "không tìm thấy đơn ở chi nhánh này";
    default:
      return "có lỗi chưa rõ, thử lại sau ít phút";
  }
}

const doneLabels: Record<StaffOrderAction, string> = {
  CONFIRM: "Đã xác nhận",
  START_PREPARING: "Đã bắt đầu pha",
  MARK_READY: "Đã báo sẵn sàng",
  COMPLETE: "Đã giao cho khách",
  CANCEL: "Đã huỷ",
};

/** "Đã xác nhận" — the success notice's verb for a command. */
export function doneLabel(action: StaffOrderAction): string {
  return doneLabels[action];
}

const cancelReasonLabels: Record<string, string> = {
  CUSTOMER_REQUEST: "Khách gọi báo huỷ",
  OUT_OF_STOCK: "Hết nguyên liệu",
  STORE_ISSUE: "Sự cố tại tiệm",
  OTHER: "Khác",
};

export function cancelReasonLabel(code: string): string {
  return cancelReasonLabels[code] ?? code;
}

/** Cancelling from PREPARING or READY needs ORDER_CANCEL_PRIVILEGED and a written reason (Order §7.6). */
export function isPrivilegedCancel(status: OrderStatus): boolean {
  return status === "PREPARING" || status === "READY";
}

/** The shop holds verified money for the Order, so cancelling it creates a Refund (Decision G6). */
export function holdsMoney(settlementStatus: SettlementStatus): boolean {
  return settlementStatus === "PAID" || settlementStatus === "PARTIALLY_PAID" || settlementStatus === "PARTIALLY_REFUNDED";
}

/**
 * What cancelling an Order the shop holds money for will refund (G6). The amount is the Payment's `refundableAmount`
 * (verified net paid less the open refunds, API 05 §3.4; never computed here); none is created when it is 0. Without
 * the Payment (no PAYMENT_VIEW, not loaded, failed) the dialog explains it without an amount.
 */
export function cancelRefund(
  payment: { verifiedNetPaidAmount: number; refundableAmount: number; settlementStatus: SettlementStatus } | undefined,
): CancelRefund {
  if (!payment) return { kind: "unknown" };
  if (payment.refundableAmount === 0) return { kind: "covered", held: payment.verifiedNetPaidAmount };
  return { kind: "amount", held: payment.verifiedNetPaidAmount, amount: payment.refundableAmount, deposit: payment.settlementStatus === "PARTIALLY_PAID" };
}

export type CancelRefund =
  | { kind: "amount"; held: number; amount: number; deposit: boolean }
  /** Open refunds already cover all the money: the cancel creates none. */
  | { kind: "covered"; held: number }
  | { kind: "unknown" };

/** The sentence added to "Đã huỷ đơn …" once the cancel went through. */
export function cancelRefundDone(refund: CancelRefund | null, format: (amount: number) => string): string {
  if (!refund || refund.kind === "covered") return "";
  return refund.kind === "amount" ? ` Hệ thống đã tạo yêu cầu hoàn ${format(refund.amount)}.` : " Hệ thống tạo yêu cầu hoàn cho phần chưa có yêu cầu hoàn (nếu còn).";
}
