import { describe, expect, it } from "vitest";
import { canEditWith, cartSummary, issueText } from "./cart-view";
import type { CartLine } from "./local-cart";
import type { ResolveLine } from "./api/resolve";

const line = (ref: string, quantity = 1): CartLine => ({
  ref,
  productId: "p-oat",
  productSlug: "oat-matcha-latte",
  variantId: "v-m",
  optionItemIds: ["i-oat"],
  note: null,
  quantity,
  label: { productName: "Oat matcha latte", variantName: "M", options: [{ optionItemId: "i-oat", name: "Sữa yến mạch" }], imageUrl: null },
});

const resolved = (ref: string, overrides: Partial<ResolveLine> = {}): ResolveLine => ({
  ref,
  valid: true,
  normalizedOptionItemIds: [],
  unitPrice: 55000,
  lineTotal: 55000,
  issues: [],
  ...overrides,
});

describe("issue text on the cart (D3a screen 4, Catalog §5.8)", () => {
  it("names the sold-out option and asks to change or remove the item", () => {
    expect(issueText(line("a"), resolved("a", { valid: false, issues: [{ code: "OPTION_ITEM_SOLD_OUT", optionItemId: "i-oat" }] }))).toBe(
      "Sữa yến mạch đang tạm hết. Bạn sửa món hoặc xoá món này.",
    );
  });

  it("names the size, and says when the product left the menu (only removing helps)", () => {
    expect(issueText(line("a"), resolved("a", { valid: false, issues: [{ code: "VARIANT_SOLD_OUT" }] }))).toBe(
      "Size M đang tạm hết. Bạn sửa món hoặc xoá món này.",
    );
    expect(issueText(line("a"), resolved("a", { valid: false, issues: [{ code: "PRODUCT_NOT_FOUND" }] }))).toBe(
      "Món này không còn trong menu của chi nhánh. Bạn xoá món này nhé.",
    );
  });

  it("each sold-out code of FE #167 (AJ2, Decision F)", () => {
    const text = (code: string, extra: object = {}) => issueText(line("a"), resolved("a", { valid: false, issues: [{ code, ...extra } as ResolveLine["issues"][number]] }));
    // A size or an option can be changed on the product page ("Sửa món").
    expect(text("VARIANT_SOLD_OUT")).toBe("Size M đang tạm hết. Bạn sửa món hoặc xoá món này.");
    expect(text("OPTION_ITEM_SOLD_OUT", { optionItemId: "i-oat" })).toBe("Sữa yến mạch đang tạm hết. Bạn sửa món hoặc xoá món này.");
    // The whole product cannot be ordered: changing it does not help, the page is closed too.
    expect(text("PRODUCT_SOLD_OUT")).toBe("Món này đang tạm hết. Bạn xoá món này để tiếp tục đặt đơn.");
    expect(text("PRODUCT_PAUSED")).toBe("Món này đang tạm ngưng bán. Bạn xoá món này để tiếp tục đặt đơn.");
    expect(text("REQUIRED_OPTION_GROUP_UNSATISFIABLE", { optionGroupId: "g-milk" })).toBe("Món này đang tạm hết. Bạn xoá món này để tiếp tục đặt đơn.");
  });

  it("offers 'Sửa món' only when changing the choice can help", () => {
    expect(canEditWith([{ code: "VARIANT_SOLD_OUT" }])).toBe(true);
    expect(canEditWith([{ code: "OPTION_ITEM_SOLD_OUT", optionItemId: "i-oat" }])).toBe(true);
    expect(canEditWith([{ code: "PRODUCT_SOLD_OUT" }])).toBe(false);
    expect(canEditWith([{ code: "PRODUCT_PAUSED" }])).toBe(false);
    expect(canEditWith([{ code: "REQUIRED_OPTION_GROUP_UNSATISFIABLE" }])).toBe(false);
    expect(canEditWith([{ code: "PRODUCT_NOT_FOUND" }])).toBe(false);
  });

  it("joins several issues, without repeating the same sentence", () => {
    const text = issueText(
      line("a"),
      resolved("a", { valid: false, issues: [{ code: "OUTSIDE_SELLING_HOURS" }, { code: "OPTION_SELECTION_INVALID", optionGroupId: "g1" }, { code: "OPTION_SELECTION_INVALID", optionItemId: "x" }] }),
    );
    expect(text).toBe("Món này không bán vào giờ này. Lựa chọn của món đã thay đổi. Bạn sửa món hoặc xoá món này.");
  });

  it("still says something useful for an issue code added to the API later", () => {
    const later = { code: "SOMETHING_NEW" } as unknown as ResolveLine["issues"][number];
    expect(issueText(line("a"), resolved("a", { valid: false, issues: [later] }))).toBe("Món này hiện chưa đặt được. Bạn sửa món hoặc xoá món này.");
  });

  it("has nothing to say about a valid line", () => {
    expect(issueText(line("a"), resolved("a"))).toBeNull();
  });
});

describe("cart summary from the resolve answer", () => {
  it("adds up the server line totals that are known and counts their items; counts the blocked lines", () => {
    const lines = [line("a", 2), line("b"), line("c")];
    const answer = new Map([
      ["a", resolved("a", { lineTotal: 110000 })],
      ["b", resolved("b", { valid: false, lineTotal: 60000, issues: [{ code: "PRODUCT_SOLD_OUT" }] })],
      ["c", resolved("c", { valid: false, unitPrice: null, lineTotal: null, issues: [{ code: "PRODUCT_NOT_FOUND" }] })],
    ]);
    expect(cartSummary(lines, answer)).toEqual({ items: 4, pricedItems: 3, subtotal: 170000, blocked: 2 });
  });

  it("has no subtotal before the server answers", () => {
    expect(cartSummary([line("a")], undefined)).toEqual({ items: 1, pricedItems: 0, subtotal: null, blocked: 0 });
  });
});
