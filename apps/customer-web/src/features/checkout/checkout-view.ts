import type { CustomerComponents, PublicComponents } from "@hayi/api-client";
import { formatVnd, todayInBranch } from "@hayi/domain-utils";
import { type ItemNames, issueSentence } from "../cart/cart-view";

export type CheckoutPreview = CustomerComponents["schemas"]["CheckoutPricingResult"];
export type CheckoutIssue = CustomerComponents["schemas"]["CheckoutIssue"];
export type PaymentMethod = CustomerComponents["schemas"]["CheckoutPaymentOption"]["method"];
export type PickupSlots = PublicComponents["schemas"]["PickupSlots"];

/** The pickup time the preview is asked about: a slot start on a date, both in Branch time. */
export interface PickupChoice {
  date: string;
  slotStart: string;
}

const weekday = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

/** "Hôm nay", "Mai 02/12", "T7 05/12" for a calendar date (`yyyy-MM-dd`, Branch time; D3a screen 5). */
export function dayLabel(date: string, now: Date = new Date()): string {
  const day = new Date(`${date}T00:00:00Z`);
  const days = Math.round((day.getTime() - Date.parse(`${todayInBranch(now)}T00:00:00Z`)) / 86_400_000);
  const dm = `${String(day.getUTCDate()).padStart(2, "0")}/${String(day.getUTCMonth() + 1).padStart(2, "0")}`;
  if (days === 0) return "Hôm nay";
  if (days === 1) return `Mai ${dm}`;
  return `${weekday[day.getUTCDay()] ?? ""} ${dm}`;
}

/** Slots that can be picked (Decision T4): a guide only, capacity is claimed when the order is created. */
export const bookable = (status: PickupSlots["days"][number]["slots"][number]["status"]) => status === "AVAILABLE" || status === "NEARLY_FULL";

/** The first slot that can still be booked, or `null` when none is open in the coming days. */
export function firstOpenSlot(slots: PickupSlots): PickupChoice | null {
  for (const day of slots.days) {
    if (!day.isOpen) continue;
    const slot = day.slots.find((s) => bookable(s.status));
    if (slot) return { date: day.date, slotStart: slot.slotStart };
  }
  return null;
}

/** What the customer needs to know about one cart item. */
export interface ItemLabel extends ItemNames {
  productName: string;
}

export interface BlockingNote {
  text: string;
  /** The item has to be changed or removed in the cart. */
  fixInCart: boolean;
}

export interface CheckoutNotes {
  /** Price increases to agree to before ordering (`ACK_REQUIRED`). */
  acknowledge: string[];
  /** Why the order cannot be placed (`BLOCKING`). */
  blocking: BlockingNote[];
  /** Good to know (`INFO`, e.g. a price drop). */
  info: string[];
}

/** Sentences for the issues that are not about one item (API 03 §2 issue table); by `code`. */
function orderSentence(code: CheckoutIssue["code"]): string {
  switch (code) {
    case "SLOT_FULL":
      return "Khung giờ này đã đầy. Bạn chọn giờ khác nhé.";
    case "SLOT_CUTOFF_PASSED":
      return "Đã quá giờ nhận đơn cho khung giờ này. Bạn chọn giờ khác nhé.";
    case "BRANCH_CLOSED_ON_DATE":
      return "Chi nhánh nghỉ ngày này. Bạn chọn ngày khác nhé.";
    case "BEYOND_ADVANCE_HORIZON":
      return "Ngày này xa hơn thời gian nhận đặt trước. Bạn chọn ngày gần hơn nhé.";
    case "FULFILLMENT_TYPE_NOT_AVAILABLE":
      return "Chi nhánh chưa nhận đơn lấy tại quầy cho giờ này.";
    case "PAYMENT_METHOD_NOT_AVAILABLE":
      return "Cách thanh toán này chưa dùng được. Bạn chọn cách khác nhé.";
    case "CART_EMPTY":
      return "Giỏ hàng đang trống.";
    default:
      return "Đơn này chưa đặt được.";
  }
}

const money = (amount: number | null) => (amount === null ? "?" : formatVnd(amount));

/**
 * The preview's issues in words (API 03 §2): price increases to agree to, reasons the order is blocked, and price
 * drops for information. Item issues are named after the cart item (`names` by `cartItemId`).
 */
export function checkoutNotes(preview: CheckoutPreview, names: Map<string, ItemLabel>): CheckoutNotes {
  const lines = new Map(preview.lines.map((l) => [l.cartItemId, l]));
  const notes: CheckoutNotes = { acknowledge: [], blocking: [], info: [] };
  const seen = new Set<string>();
  for (const issue of preview.issues) {
    const item = issue.cartItemId ? names.get(issue.cartItemId) : undefined;
    const line = issue.cartItemId ? lines.get(issue.cartItemId) : undefined;
    const name = item?.productName ?? "Một món";
    let text: string;
    if (issue.code === "PRICE_INCREASED") {
      text = `Giá ${name} tăng từ ${money(line?.previousUnitPrice ?? null)} lên ${money(line?.unitPrice ?? null)} kể từ lúc bạn thêm vào giỏ.`;
    } else if (issue.code === "PRICE_DECREASED") {
      text = `Giá ${name} giảm từ ${money(line?.previousUnitPrice ?? null)} xuống ${money(line?.unitPrice ?? null)}.`;
    } else if (issue.cartItemId) {
      text = `${name}: ${issueSentence(item ?? { variantName: null, options: [] }, issue)}`;
    } else {
      text = orderSentence(issue.code);
    }
    if (seen.has(text)) continue;
    seen.add(text);
    if (issue.severity === "ACK_REQUIRED") notes.acknowledge.push(text);
    else if (issue.severity === "BLOCKING") notes.blocking.push({ text, fixInCart: Boolean(issue.cartItemId) });
    else notes.info.push(text);
  }
  return notes;
}

/** A discount row only when something is discounted (S4 has no promotions: none). */
export const hasDiscount = (preview: CheckoutPreview) => preview.totals.productDiscountTotal + preview.totals.orderDiscountTotal > 0;

/** How each payment method is shown (D3a screen 5). */
export const paymentText: Record<PaymentMethod, { title: string; detail: string }> = {
  PAY_AT_STORE: { title: "Trả tại quầy", detail: "Tiền mặt hoặc thẻ khi lấy nước." },
  MANUAL_QR_TRANSFER: { title: "Chuyển khoản QR", detail: "Trả trước toàn bộ, nhân viên kiểm tra rồi xác nhận đơn." },
};
