import type { CustomerComponents } from "@hayi/api-client";
import { formatVnd } from "@hayi/domain-utils";
import { type ItemNames, issueSentence } from "../cart/cart-view";

export { type PickupChoice, type PickupSlots, bookable, dayLabel, dayPhrase, firstOpenSlot } from "../fulfillment/pickup-choice";

export type CheckoutPreview = CustomerComponents["schemas"]["CheckoutPricingResult"];
export type CheckoutIssue = CustomerComponents["schemas"]["CheckoutIssue"];
export type PaymentMethod = CustomerComponents["schemas"]["CheckoutPaymentOption"]["method"];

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
    // The coupon card says these (D3o 5d), and `totalRise` the total they cost (5e).
    if (couponIssues.has(issue.code)) continue;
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

export type CheckoutCoupon = NonNullable<CheckoutPreview["coupon"]>;
type CouponReason = NonNullable<CheckoutCoupon["reason"]>;

const couponIssues = new Set<CheckoutIssue["code"]>(["COUPON_INVALID", "COUPON_NOT_ELIGIBLE", "COUPON_USAGE_EXHAUSTED"]);

/** What the customer saves, as the server took it off (D3o 5d "Bạn tiết kiệm"). */
export const savedTotal = (preview: Pick<CheckoutPreview, "totals">) =>
  preview.totals.productDiscountTotal + preview.totals.orderDiscountTotal + preview.totals.deliveryDiscountTotal;

/** A discount row only when something is discounted. */
export const hasDiscount = (preview: Pick<CheckoutPreview, "totals">) => savedTotal(preview) > 0;

export interface DiscountRow {
  key: string;
  name: string;
  /** "tự động", or the coupon it came with. */
  source: string;
  amount: number;
}

/** The promotions taken off, product discounts first, as the server applied them (D3o 5d "Tiền đơn"). */
export function discountRows(preview: Pick<CheckoutPreview, "appliedPromotions" | "coupon">): DiscountRow[] {
  return preview.appliedPromotions.map((p) => ({
    key: p.promotionId,
    name: p.name,
    source: p.viaCoupon && preview.coupon ? `mã ${preview.coupon.code}` : "tự động",
    amount: p.amount,
  }));
}

const couponNotes: Record<CouponReason, (code: string) => string> = {
  COUPON_NOT_ELIGIBLE: (code) => `Mã ${code} chưa áp được cho đơn này. Bạn vẫn đặt đơn được, không giảm theo mã.`,
  COUPON_INVALID: (code) => `Mã ${code} không đúng hoặc đã ngừng dùng. Kiểm tra lại mã, hoặc đặt đơn không dùng mã.`,
  COUPON_USAGE_EXHAUSTED: (code) => `Mã ${code} đã hết lượt dùng. Bạn vẫn đặt đơn được, không giảm theo mã.`,
};

/** Why the coupon does not apply (Decision BT2, INFO: the order can still be placed); `null` when it applies. */
export function couponNote(coupon: CheckoutCoupon): string | null {
  if (coupon.status === "APPLIED" || !coupon.reason) return null;
  return couponNotes[coupon.reason](coupon.code);
}

const lostBecause: Record<CouponReason, string> = {
  COUPON_USAGE_EXHAUSTED: "mã vừa hết lượt dùng",
  COUPON_NOT_ELIGIBLE: "đơn không còn đủ điều kiện của mã",
  COUPON_INVALID: "mã đã ngừng dùng",
};

/**
 * The higher total to agree to before ordering (D3o 5e): a coupon that applied and no longer does (BT2), or any
 * other rise since `shownTotal`, the total the customer saw (a Create Order refused with `PRICING_ACK_REQUIRED`,
 * BU8). `null` when there is no such rise, or another note (a price increase) already explains it.
 */
export function totalRise(preview: CheckoutPreview, shownTotal: number | null): string | null {
  if (preview.pricingResult !== "REQUIRES_ACKNOWLEDGMENT") return null;
  const now = preview.totals.grandTotal;
  const coupon = preview.coupon;
  const lost = preview.issues.find((i) => couponIssues.has(i.code) && i.severity === "ACK_REQUIRED");
  if (lost && coupon?.reason) {
    const from = shownTotal !== null && shownTotal < now ? ` từ ${formatVnd(shownTotal)}` : "";
    return `Mã ${coupon.code} không còn áp được (${lostBecause[coupon.reason]}), nên tổng tiền tăng${from} lên ${formatVnd(now)}.`;
  }
  if (preview.issues.some((i) => i.severity === "ACK_REQUIRED")) return null;
  // Nothing else explains it: say the total, so there is always something to agree to.
  if (shownTotal === null || now <= shownTotal) return `Giá đơn vừa thay đổi, tổng mới là ${formatVnd(now)}.`;
  return `Tổng tiền tăng từ ${formatVnd(shownTotal)} lên ${formatVnd(now)} so với lúc bạn xem.`;
}

/** How each payment method is shown (D3a screen 5). */
export const paymentText: Record<PaymentMethod, { title: string; detail: string }> = {
  PAY_AT_STORE: { title: "Trả tại quầy", detail: "Tiền mặt hoặc thẻ khi lấy nước." },
  MANUAL_QR_TRANSFER: { title: "Chuyển khoản QR", detail: "Trả trước toàn bộ, nhân viên kiểm tra rồi xác nhận đơn." },
};
