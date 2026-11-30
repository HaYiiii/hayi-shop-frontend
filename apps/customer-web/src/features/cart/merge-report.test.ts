import { describe, expect, it } from "vitest";
import type { CartLine } from "./local-cart";
import { mergeNotes, toMergeLines } from "./merge-report";

const line = (ref: string, productName: string, overrides: Partial<CartLine> = {}): CartLine => ({
  ref,
  productId: `p-${ref}`,
  productSlug: ref,
  variantId: "v-m",
  optionItemIds: ["i-oat"],
  note: "Ít đá",
  quantity: 2,
  label: { productName, variantName: "M", options: [{ optionItemId: "i-oat", name: "Sữa yến mạch" }], imageUrl: null },
  ...overrides,
});

describe("guest cart merge report (Cart §6.8, Decision AX)", () => {
  it("sends the intent only, note included", () => {
    expect(toMergeLines([line("a", "Matcha")])).toEqual([
      { ref: "a", productId: "p-a", variantId: "v-m", optionItemIds: ["i-oat"], quantity: 2, note: "Ít đá" },
    ]);
  });

  it("tells about rejected and flagged lines, and nothing about merged or added ones", () => {
    const lines = [line("a", "Matcha latte"), line("b", "Oat latte"), line("c", "Houjicha"), line("d", "Bánh"), line("e", "Trà")];
    const notes = mergeNotes(lines, [
      { ref: "a", result: "MERGED", cartItemId: "c1" },
      { ref: "b", result: "ADDED_FLAGGED", cartItemId: "c2", issueCode: "OPTION_ITEM_SOLD_OUT" },
      { ref: "c", result: "REJECTED", issueCode: "PRODUCT_NOT_FOUND" },
      { ref: "d", result: "ADDED", cartItemId: "c3" },
      { ref: "e", result: "REJECTED", issueCode: "CART_ITEM_QUANTITY_LIMIT" },
    ]);
    expect(notes).toEqual([
      { ref: "b", productName: "Oat latte", text: "Một lựa chọn của món đang tạm hết. Món vẫn ở trong giỏ để bạn sửa hoặc xoá." },
      { ref: "c", productName: "Houjicha", text: "Món này không còn trong menu của chi nhánh. Món này chưa được thêm vào giỏ." },
      { ref: "e", productName: "Trà", text: "Mỗi món tối đa 99 phần. Món này chưa được thêm vào giỏ." },
    ]);
  });
});
