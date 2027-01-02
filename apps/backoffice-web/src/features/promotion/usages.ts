import type { StatusBadgeTone } from "@hayi/ui";
import type { BackofficeComponents } from "@hayi/api-client";

type Schemas = BackofficeComponents["schemas"];
export type PromotionUsageEntry = Schemas["PromotionUsageEntry"];
export type PromotionSimulation = Schemas["PromotionSimulation"];
export type PromotionSimulateRequest = Schemas["PromotionSimulateRequest"];

/** The longest reason the server takes (API 11 §1.2). */
export const REASON_MAX = 500;

/** The "Sự kiện" cell of a log row (D3o screen 64): the badge, and who did it and why for a restore. */
export function usageEvent(entry: PromotionUsageEntry): { label: string; tone: StatusBadgeTone; detail: string | null } {
  if (entry.action === "CONSUME") return { label: "Dùng lượt", tone: "brand", detail: null };
  if (entry.source === "MANUAL") {
    const who = entry.restoredBy?.name ?? "Nhân viên";
    return { label: "Trả lại tay", tone: "warning", detail: entry.reason ? `${who} · “${entry.reason}”` : who };
  }
  return { label: "Trả lại · đơn huỷ", tone: "neutral", detail: "Hệ thống" };
}

/** "Chị My · 097****302": the Order's recipient as placed (not the account holder, API 11 §1.2). */
export function recipientText(entry: PromotionUsageEntry): string {
  return [entry.recipientName, entry.recipientPhoneMasked].filter(Boolean).join(" · ") || "—";
}

/** The reason as sent: trimmed; an error when blank or too long (the server also says so, 422). */
export function readReason(value: string): { reason: string; error: string | null } {
  const reason = value.trim();
  if (!reason) return { reason, error: "Ghi lý do trả lại lượt." };
  if (reason.length > REASON_MAX) return { reason, error: `Lý do tối đa ${REASON_MAX} ký tự.` };
  return { reason, error: null };
}

const couponReasons: Record<NonNullable<NonNullable<PromotionSimulation["coupon"]>["reason"]>, string> = {
  COUPON_INVALID: "mã không đúng hoặc đã ngừng dùng",
  COUPON_NOT_ELIGIBLE: "giỏ hàng hoặc khách này chưa đủ điều kiện của mã",
  COUPON_USAGE_EXHAUSTED: "mã đã hết lượt dùng",
};

/** Why the typed coupon did not apply in a simulation (D3o screen 65); `null` when it applied or none was typed. */
export function simulatedCouponNote(coupon: PromotionSimulation["coupon"]): string | null {
  if (!coupon || coupon.status === "APPLIED") return null;
  return `Mã ${coupon.code} chưa áp được: ${coupon.reason ? couponReasons[coupon.reason] : "không rõ lý do"}.`;
}

const scopeWords: Record<PromotionSimulation["appliedPromotions"][number]["scope"], string> = {
  ORDER: "cả đơn",
  PRODUCT: "theo món",
  CATEGORY: "theo danh mục",
};

/** "· tự động · theo món" / "· mã FIRST10 · cả đơn" under an applied Promotion. */
export function appliedSource(promotion: PromotionSimulation["appliedPromotions"][number], coupon: PromotionSimulation["coupon"]): string {
  const via = promotion.viaCoupon && coupon ? `mã ${coupon.code}` : "tự động";
  return `${via} · ${scopeWords[promotion.scope]}`;
}

/** `YYYY-MM-DD` and `HH:mm` of a pickup, checked as the server will (API 11 §1.1). */
export function readPickup(date: string, time: string): { requestedDate: string; slotStart: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  return { requestedDate: date, slotStart: time };
}

/** The phone of the optional Customer, as `GET /customers?phone=` takes it; `null` when it is not a phone. */
export function readPhone(value: string): string | null {
  const phone = value.replace(/[\s.-]/g, "");
  return /^(?:0|\+84)\d{9}$/.test(phone) ? phone : null;
}

/** The coupon code as the server takes it (API 11 §1.1); an error when it cannot be one. */
export function readCoupon(value: string): { code: string | null; error: string | null } {
  const code = value.trim();
  if (!code) return { code: null, error: null };
  return /^[A-Za-z0-9_-]{3,64}$/.test(code)
    ? { code, error: null }
    : { code: null, error: "Mã chỉ gồm chữ, số, dấu - hoặc _, dài 3 đến 64 ký tự." };
}
