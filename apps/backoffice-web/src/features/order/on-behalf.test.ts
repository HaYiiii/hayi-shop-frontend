import { describe, expect, it } from "vitest";
import type { MenuProduct, ProductDetail } from "./api/on-behalf";
import { defaultSelection, invalidGroups, menuProducts, searchMenu, slotBlocked } from "./on-behalf";

const product = (productId: string, name: string): MenuProduct => ({
  productId,
  slug: productId,
  name,
  primaryImageUrl: null,
  fromPrice: 40_000,
  availability: "AVAILABLE",
  tags: [],
});

describe("order on behalf helpers", () => {
  it("lists each Product once and finds it without accents", () => {
    const latte = product("p-1", "Matcha latte đá");
    const all = menuProducts([
      { categoryId: "a", name: "A", slug: "a", imageUrl: null, products: [latte], children: [] },
      { categoryId: "b", name: "B", slug: "b", imageUrl: null, products: [latte, product("p-2", "Trà đào")], children: [] },
    ]);
    expect(all.map((p) => p.productId)).toEqual(["p-1", "p-2"]);
    expect(searchMenu(all, "matcha da").map((p) => p.name)).toEqual(["Matcha latte đá"]);
    expect(searchMenu(all, "  ")).toEqual([]);
  });

  it("starts from the default size and options and checks min/max", () => {
    const detail = {
      variants: [
        { variantId: "v-s", name: "S", price: 1, isDefault: true, availability: "SOLD_OUT" },
        { variantId: "v-m", name: "M", price: 1, isDefault: false, availability: "AVAILABLE" },
      ],
      optionGroups: [
        {
          optionGroupId: "g",
          name: "Đá",
          selectionType: "SINGLE",
          minSelect: 1,
          maxSelect: 1,
          items: [{ optionItemId: "o-1", name: "Ít đá", extraPrice: 0, isDefaultSelected: true, availability: "AVAILABLE" }],
        },
      ],
    } as unknown as ProductDetail;
    expect(defaultSelection(detail)).toEqual({ variantId: "v-m", optionItemIds: ["o-1"] });
    expect(invalidGroups(detail, [])).toEqual(["Đá"]);
    expect(invalidGroups(detail, ["o-1"])).toEqual([]);
  });

  it("names why a slot cannot be picked", () => {
    expect(slotBlocked("FULL")).toBe("đầy");
    expect(slotBlocked("CUTOFF_PASSED")).toBe("quá giờ đặt");
    expect(slotBlocked("NEARLY_FULL")).toBeNull();
  });
});
