import type { SoldOutActionResult, SoldOutOptionItem, SoldOutProduct, SoldOutVariant, SoldOutWorkspace } from "../api/sold-out";

export function aSoldOutResult(overrides: Partial<SoldOutActionResult> = {}): SoldOutActionResult {
  return {
    target: { type: "OPTION_ITEM", id: "oi-oat" },
    state: "SOLD_OUT",
    heldState: null,
    soldOutUntil: null,
    reason: null,
    stockShortage: false,
    changedAt: "2026-12-15T07:30:00Z",
    changedByUserId: "u-minh",
    affectedProducts: [],
    ...overrides,
  };
}

export function aSoldOutProduct(overrides: Partial<SoldOutProduct> = {}): SoldOutProduct {
  return {
    productId: "p-hou",
    name: "Houjicha latte nóng",
    state: "PAUSED",
    soldOutUntil: null,
    reason: "máy rang đang bảo trì",
    stockShortage: false,
    changedAt: "2026-12-14T13:10:00Z", // yesterday 20:10 in Asia/Ho_Chi_Minh
    changedByUserId: "u-ha",
    changedBy: "Nguyễn Hà",
    ...overrides,
  };
}

export function aSoldOutVariant(overrides: Partial<SoldOutVariant> = {}): SoldOutVariant {
  return {
    productId: "p-mat",
    productName: "Matcha latte đá",
    variantId: "v-l",
    variantName: "L",
    state: "SOLD_OUT",
    soldOutUntil: null,
    reason: null,
    stockShortage: false,
    changedAt: "2026-12-15T02:15:00Z", // 09:15
    changedByUserId: "u-minh",
    changedBy: "Trần Minh",
    ...overrides,
  };
}

export function aSoldOutOptionItem(overrides: Partial<SoldOutOptionItem> = {}): SoldOutOptionItem {
  return {
    optionItemId: "oi-oat",
    name: "Sữa yến mạch",
    optionGroupId: "og-milk",
    optionGroupName: "Loại sữa",
    state: "SOLD_OUT",
    soldOutUntil: "2026-12-15T10:00:00Z", // 17:00
    reason: "hết hàng giao",
    stockShortage: false,
    changedAt: "2026-12-15T07:02:00Z", // 14:02
    changedByUserId: "u-lan",
    changedBy: "Barista Lan",
    affectedProductCount: 6,
    ...overrides,
  };
}

/** D3l screen 44: two option items, one size, one Product, two Products off sale through them. */
export function aSoldOutWorkspace(overrides: Partial<SoldOutWorkspace> = {}): SoldOutWorkspace {
  return {
    products: [aSoldOutProduct()],
    variants: [aSoldOutVariant()],
    optionItems: [
      aSoldOutOptionItem({
        optionItemId: "oi-cheese",
        name: "Kem cheese",
        optionGroupId: "og-top",
        optionGroupName: "Topping",
        soldOutUntil: null,
        reason: null,
        stockShortage: true,
        changedAt: "2026-12-15T04:40:00Z", // 11:40
        changedByUserId: "u-minh",
        changedBy: "Trần Minh",
        affectedProductCount: 3,
      }),
      aSoldOutOptionItem(),
    ],
    derivedUnavailableProducts: [
      { productId: "p-oat", name: "Oat matcha latte", cause: "REQUIRED_OPTION_GROUP_UNSATISFIABLE" },
      { productId: "p-hts", name: "Trà sữa houjicha", cause: "ALL_VARIANTS_UNAVAILABLE" },
    ],
    inventoryWarnings: [],
    ...overrides,
  };
}

export const emptyWorkspace: SoldOutWorkspace = {
  products: [],
  variants: [],
  optionItems: [],
  derivedUnavailableProducts: [],
  inventoryWarnings: [],
};
