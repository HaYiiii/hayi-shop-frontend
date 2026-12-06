import { formatVnd } from "@hayi/domain-utils";
import type { CheckoutIssue, MenuCategory, MenuProduct, PricingResult, ProductDetail, SlotStatus } from "./api/on-behalf";

/** A line being built on the "Tạo đơn hộ" screen, with what the staff member saw when adding it. */
export interface DraftLine {
  key: string;
  productId: string;
  productName: string;
  variantId: string;
  variantName: string;
  optionItemIds: string[];
  optionNames: string[];
  quantity: number;
  note: string;
}

export function lineLabel(line: DraftLine): string {
  return [`${line.quantity} × ${line.productName}`, line.variantName, ...line.optionNames].filter(Boolean).join(" · ");
}

/** Every Product of the menu once (a Product can sit in several Categories), in menu order. */
export function menuProducts(categories: MenuCategory[]): MenuProduct[] {
  const seen = new Map<string, MenuProduct>();
  const walk = (list: MenuCategory[]) => {
    for (const c of list) {
      for (const p of c.products) if (!seen.has(p.productId)) seen.set(p.productId, p);
      walk(c.children);
    }
  };
  walk(categories);
  return [...seen.values()];
}

const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();

/** Products whose name contains the words typed, accents ignored ("matcha da" finds "Matcha đá"). */
export function searchMenu(products: MenuProduct[], query: string, limit = 8): MenuProduct[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return products.filter((p) => words.every((w) => fold(p.name).includes(w))).slice(0, limit);
}

/** The Product's defaults: the default size and the options selected by default (both only if available). */
export function defaultSelection(product: ProductDetail): { variantId: string | undefined; optionItemIds: string[] } {
  const variants = product.variants.filter((v) => v.availability === "AVAILABLE");
  const variant = variants.find((v) => v.isDefault) ?? variants[0];
  const optionItemIds = product.optionGroups.flatMap((g) =>
    g.items.filter((i) => i.isDefaultSelected && i.availability === "AVAILABLE").map((i) => i.optionItemId),
  );
  return { variantId: variant?.variantId, optionItemIds };
}

/** The option groups whose min/max the selection does not meet (Catalog option rules). */
export function invalidGroups(product: ProductDetail, optionItemIds: string[]): string[] {
  return product.optionGroups
    .filter((g) => {
      const n = g.items.filter((i) => optionItemIds.includes(i.optionItemId)).length;
      return n < g.minSelect || n > g.maxSelect;
    })
    .map((g) => g.name);
}

/** Why a slot chip cannot be picked, or `null` when it can (D3i 32: "· đầy", "· quá giờ đặt"). */
export function slotBlocked(status: SlotStatus): string | null {
  switch (status) {
    case "FULL":
      return "đầy";
    case "CUTOFF_PASSED":
      return "quá giờ đặt";
    case "CLOSED":
      return "đóng";
    default:
      return null;
  }
}

/** Sentences for the issues of an order on behalf (API 03 §2 issue table, adapted to the counter). */
export function issueSentence(issue: CheckoutIssue, lineName: string | undefined, pricing: PricingResult | undefined): string {
  const item = lineName ?? "Một món";
  switch (issue.code) {
    case "PRODUCT_NOT_FOUND":
      return `${item} không còn trong menu. Bỏ món này.`;
    case "PRODUCT_SOLD_OUT":
    case "VARIANT_SOLD_OUT":
      return `${item} đã hết. Bỏ món này hoặc chọn size khác.`;
    case "PRODUCT_PAUSED":
      return `${item} đang tạm ngưng bán.`;
    case "OUTSIDE_SELLING_HOURS":
      return `${item} không bán vào giờ lấy đã chọn.`;
    case "VARIANT_NOT_AVAILABLE":
      return `Size đã chọn của ${item} không bán ở chi nhánh này.`;
    case "OPTION_ITEM_SOLD_OUT":
      return `Một lựa chọn của ${item} đã hết.`;
    case "OPTION_SELECTION_INVALID":
    case "REQUIRED_OPTION_GROUP_UNSATISFIABLE":
      return `Lựa chọn của ${item} không còn hợp lệ. Bỏ rồi thêm lại món.`;
    case "PRICE_INCREASED":
    case "PRICE_DECREASED": {
      const line = pricing?.lines.find((l) => l.cartItemId === issue.cartItemId);
      const from = line?.previousUnitPrice;
      const to = line?.unitPrice;
      const change = from != null && to != null ? ` ${formatVnd(from)} → ${formatVnd(to)}` : "";
      return `Giá ${item} vừa ${issue.code === "PRICE_INCREASED" ? "tăng" : "giảm"}:${change}.`;
    }
    case "SLOT_FULL":
      return "Khung giờ này vừa đầy. Chọn giờ khác.";
    case "SLOT_CUTOFF_PASSED":
      return "Đã quá giờ nhận đơn cho khung giờ này. Chọn giờ khác.";
    case "BRANCH_CLOSED_ON_DATE":
      return "Chi nhánh nghỉ ngày này. Chọn ngày khác.";
    case "BEYOND_ADVANCE_HORIZON":
      return "Ngày này xa hơn thời gian nhận đặt trước.";
    case "FULFILLMENT_TYPE_NOT_AVAILABLE":
      return "Chi nhánh chưa nhận đơn lấy tại quầy cho giờ này.";
    case "PAYMENT_METHOD_NOT_AVAILABLE":
      return "Trả tại quầy chưa dùng được cho đơn này.";
    case "CART_EMPTY":
      return "Đơn chưa có món nào.";
    default:
      return `${item} chưa đặt được. Kiểm tra lại đơn rồi thử lại.`;
  }
}

/** Issue sentences of a pricing result, each line named after the draft line at the same position. */
export function pricingNotes(pricing: PricingResult, lines: DraftLine[]): { blocking: string[]; changes: string[] } {
  const nameOf = (cartItemId: string | null | undefined) => {
    const index = pricing.lines.findIndex((l) => l.cartItemId === cartItemId);
    return index >= 0 ? lines[index]?.productName : undefined;
  };
  const all = [...pricing.issues, ...pricing.lines.flatMap((l) => l.issues)];
  const unique = all.filter((i, n) => all.findIndex((j) => j.code === i.code && j.cartItemId === i.cartItemId) === n);
  return {
    blocking: unique.filter((i) => i.severity === "BLOCKING").map((i) => issueSentence(i, nameOf(i.cartItemId), pricing)),
    changes: unique.filter((i) => i.severity !== "BLOCKING").map((i) => issueSentence(i, nameOf(i.cartItemId), pricing)),
  };
}
