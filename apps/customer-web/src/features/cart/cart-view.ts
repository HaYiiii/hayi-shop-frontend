import type { ResolveLine } from "./api/resolve";
import type { CartLine } from "./local-cart";

/** The names an issue sentence may use: the size and the picked options. */
export interface ItemNames {
  variantName: string | null;
  options: { optionItemId: string; name: string | null }[];
}

/** An issue as both the resolver (guest cart) and the server cart report it. */
export interface ItemIssue {
  code: string;
  optionItemId?: string | null;
}

/** One sentence per issue code (Catalog §5.8); by `code`, never by message. */
export function issueSentence(names: ItemNames, issue: ItemIssue): string {
  switch (issue.code) {
    case "PRODUCT_NOT_FOUND":
      return "Món này không còn trong menu của chi nhánh.";
    case "PRODUCT_SOLD_OUT":
    case "REQUIRED_OPTION_GROUP_UNSATISFIABLE":
      return "Món này đang tạm hết.";
    case "PRODUCT_PAUSED":
      return "Món này đang tạm ngưng bán.";
    case "OUTSIDE_SELLING_HOURS":
      return "Món này không bán vào giờ này.";
    case "VARIANT_SOLD_OUT":
      return names.variantName ? `Size ${names.variantName} đang tạm hết.` : "Size đã chọn đang tạm hết.";
    case "VARIANT_NOT_AVAILABLE":
      return names.variantName ? `Size ${names.variantName} không còn bán.` : "Size đã chọn không còn bán.";
    case "OPTION_ITEM_SOLD_OUT": {
      const name = names.options.find((o) => o.optionItemId === issue.optionItemId)?.name;
      return name ? `${name} đang tạm hết.` : "Một lựa chọn của món đang tạm hết.";
    }
    case "OPTION_SELECTION_INVALID":
      return "Lựa chọn của món đã thay đổi.";
    case "CART_ITEM_QUANTITY_LIMIT":
      return "Mỗi món tối đa 99 phần.";
    case "CART_ITEM_LIMIT":
      return "Giỏ hàng đã đủ 50 món.";
    default:
      // A code added to the API later.
      return "Món này hiện chưa đặt được.";
  }
}

/** Why the server could not price the cart (Problem `code`), and what to do. */
export function priceErrorText(code: string | undefined): string {
  switch (code) {
    case "RATE_LIMITED":
      return "Bạn thao tác hơi nhanh. Đợi một chút rồi thử lại nhé.";
    case "BRANCH_NOT_FOUND":
      return "Chi nhánh này hiện không nhận đơn.";
    default:
      return "Chưa lấy được giá. Kiểm tra kết nối rồi thử lại.";
  }
}

/** Why an item cannot be ordered and what to do (D3a screen 4); `null` when it can. */
export function issuesText(names: ItemNames, issues: ItemIssue[]): string | null {
  if (issues.length === 0) return null;
  if (issues.some((i) => i.code === "PRODUCT_NOT_FOUND")) return `${issueSentence(names, { code: "PRODUCT_NOT_FOUND" })} Bạn xoá món này nhé.`;
  // The whole product cannot be ordered now (AH3, AJ2): no other choice fixes it, so only removing it helps.
  const whole = issues.find((i) => wholeProductCodes.has(i.code));
  if (whole) return `${issueSentence(names, whole)} Bạn xoá món này để tiếp tục đặt đơn.`;
  const sentences = [...new Set(issues.map((i) => issueSentence(names, i)))];
  return `${sentences.join(" ")} Bạn sửa món hoặc xoá món này.`;
}

/** Issues about the product itself, not about the size or an option the customer picked. */
const wholeProductCodes = new Set(["PRODUCT_SOLD_OUT", "PRODUCT_PAUSED", "REQUIRED_OPTION_GROUP_UNSATISFIABLE"]);

/** The guest line's names, as an issue sentence needs them. */
export const lineNames = (line: CartLine): ItemNames => ({ variantName: line.label.variantName, options: line.label.options });

/** Why the guest line cannot be ordered (from resolve); `null` when it can. */
export function issueText(line: CartLine, resolved: ResolveLine): string | null {
  return issuesText(lineNames(line), resolved.issues);
}

/**
 * Whether "Sửa món" can help: the product is still on the menu and can be ordered, only a size or an option of it
 * cannot (its page is closed for a sold-out or paused product, D3a screen 3).
 */
export const canEditWith = (issues: ItemIssue[] | undefined) => !issues?.some((i) => i.code === "PRODUCT_NOT_FOUND" || wholeProductCodes.has(i.code));
export const canEdit = (resolved: ResolveLine | undefined) => canEditWith(resolved?.issues);

export interface CartSummary {
  /** Items in the cart (Σ quantity). */
  items: number;
  /** Items whose price the server knows, counted in `subtotal`. */
  pricedItems: number;
  /** Σ of the server's known `lineTotal`s, as `provisionalSubtotal` on the server cart (API 03 §1); `null` until it answers. */
  subtotal: number | null;
  /** Lines with an issue: they block "Tiếp tục đặt đơn". */
  blocked: number;
}

/** Only adds up the server's own line totals; no price is ever worked out here. */
export function cartSummary(lines: CartLine[], resolved: Map<string, ResolveLine> | undefined): CartSummary {
  let items = 0;
  let pricedItems = 0;
  let subtotal = 0;
  let blocked = 0;
  for (const line of lines) {
    items += line.quantity;
    const answer = resolved?.get(line.ref);
    if (!answer) continue;
    if (!answer.valid) blocked += 1;
    if (answer.lineTotal !== null) {
      pricedItems += line.quantity;
      subtotal += answer.lineTotal;
    }
  }
  return { items, pricedItems, subtotal: resolved ? subtotal : null, blocked };
}
