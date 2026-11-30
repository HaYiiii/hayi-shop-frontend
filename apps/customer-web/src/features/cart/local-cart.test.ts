import { beforeEach, describe, expect, it } from "vitest";
import {
  type CartIntent,
  MAX_LINES,
  MAX_QUANTITY,
  addLine,
  cartKey,
  readCart,
  removeLine,
  replaceLine,
  setQuantity,
  writeCart,
} from "./local-cart";

const label = { productName: "Matcha latte nóng", variantName: "M", options: [{ optionItemId: "i-fresh", name: "Sữa tươi" }], imageUrl: null };

const intent = (overrides: Partial<CartIntent> = {}): CartIntent => ({
  productId: "p-hot",
  productSlug: "matcha-latte-nong",
  variantId: "v-m",
  optionItemIds: ["i-fresh"],
  note: null,
  quantity: 1,
  label,
  ...overrides,
});

let n = 0;
const nextRef = () => `l-${++n}`;

beforeEach(() => {
  n = 0;
  localStorage.clear();
});

describe("local guest cart (Cart §6.2, §6.3)", () => {
  it("adds a new line with its own ref", () => {
    const lines = addLine([], intent({ quantity: 2 }), nextRef);
    expect(lines).toEqual([expect.objectContaining({ ref: "l-1", productId: "p-hot", variantId: "v-m", optionItemIds: ["i-fresh"], quantity: 2 })]);
  });

  it("adds the quantity to an equivalent line: same product, size, options (any order, repeats) and note", () => {
    const first = addLine([], intent({ optionItemIds: ["i-fresh", "i-shot"], note: "Ít đá" }), nextRef);
    const lines = addLine(first, intent({ optionItemIds: ["i-shot", "i-fresh", "i-shot"], note: "  Ít   đá ", quantity: 3 }), nextRef);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ ref: "l-1", quantity: 4 });
  });

  it("keeps lines apart when the size, an option or the note differ (quantity is not part of the identity)", () => {
    let lines = addLine([], intent(), nextRef);
    lines = addLine(lines, intent({ variantId: "v-l" }), nextRef);
    lines = addLine(lines, intent({ optionItemIds: [] }), nextRef);
    lines = addLine(lines, intent({ note: "Ít đá" }), nextRef);
    expect(lines.map((l) => l.ref)).toEqual(["l-1", "l-2", "l-3", "l-4"]);
  });

  it("keeps a quantity within 1..99 (the resolve limit)", () => {
    const lines = addLine(addLine([], intent({ quantity: 98 }), nextRef), intent({ quantity: 5 }), nextRef);
    expect(lines[0]?.quantity).toBe(MAX_QUANTITY);
    expect(setQuantity(lines, "l-1", 0)[0]?.quantity).toBe(1);
    expect(setQuantity(lines, "l-1", 7)[0]?.quantity).toBe(7);
  });

  it("does not add a line beyond the resolve limit of 50 lines", () => {
    let lines: ReturnType<typeof addLine> = [];
    for (let i = 0; i < MAX_LINES; i++) lines = addLine(lines, intent({ variantId: `v-${i}` }), nextRef);
    expect(addLine(lines, intent({ variantId: "v-extra" }), nextRef)).toBe(lines);
    // An equivalent item still adds its quantity.
    expect(addLine(lines, intent({ variantId: "v-0" }), nextRef)[0]?.quantity).toBe(2);
  });

  it("edits a line in place, or merges it into an equal line (edit collision, Cart §6.3)", () => {
    let lines = addLine(addLine([], intent(), nextRef), intent({ variantId: "v-l", quantity: 2 }), nextRef);
    lines = addLine(lines, intent({ optionItemIds: [] }), nextRef);

    const edited = replaceLine(lines, "l-1", intent({ optionItemIds: ["i-oat"], quantity: 3 }), nextRef);
    expect(edited.map((l) => [l.ref, l.optionItemIds, l.quantity])).toEqual([
      ["l-1", ["i-oat"], 3],
      ["l-2", ["i-fresh"], 2],
      ["l-3", [], 1],
    ]);

    const merged = replaceLine(lines, "l-1", intent({ variantId: "v-l", quantity: 1 }), nextRef);
    expect(merged.map((l) => [l.ref, l.quantity])).toEqual([
      ["l-2", 3],
      ["l-3", 1],
    ]);

    expect(replaceLine(lines, "l-gone", intent({ variantId: "v-xl" }), nextRef).map((l) => l.ref)).toEqual(["l-1", "l-2", "l-3", "l-4"]);
  });

  it("removes a line", () => {
    const lines = addLine(addLine([], intent(), nextRef), intent({ variantId: "v-l" }), nextRef);
    expect(removeLine(lines, "l-1").map((l) => l.ref)).toEqual(["l-2"]);
  });

  it("keeps one cart per Branch in localStorage, with the intent only (no price)", () => {
    writeCart(localStorage, "b-q1", addLine([], intent(), nextRef));
    writeCart(localStorage, "b-q3", addLine([], intent({ variantId: "v-l" }), nextRef));

    expect(readCart(localStorage, "b-q1").map((l) => l.variantId)).toEqual(["v-m"]);
    expect(readCart(localStorage, "b-q3").map((l) => l.variantId)).toEqual(["v-l"]);
    expect(localStorage.getItem(cartKey("b-q1"))).not.toMatch(/price|total/i);
  });

  it("removes the stored cart when it becomes empty", () => {
    writeCart(localStorage, "b-q1", addLine([], intent(), nextRef));
    writeCart(localStorage, "b-q1", []);
    expect(localStorage.getItem(cartKey("b-q1"))).toBeNull();
  });

  it.each([
    ["not JSON", "{oops"],
    ["another version", JSON.stringify({ v: 9, lines: [] })],
    ["lines not a list", JSON.stringify({ v: 1, lines: "x" })],
    ["null", "null"],
  ])("reads a damaged cart (%s) as empty", (_, raw) => {
    localStorage.setItem(cartKey("b-q1"), raw);
    expect(readCart(localStorage, "b-q1")).toEqual([]);
  });

  it("drops only the malformed lines and keeps the rest", () => {
    const good = addLine([], intent(), nextRef)[0];
    localStorage.setItem(
      cartKey("b-q1"),
      JSON.stringify({
        v: 1,
        lines: [good, { ...good, ref: "l-x", quantity: "2" }, { ...good, ref: "l-y", optionItemIds: [1] }, { ...good, ref: "l-z", quantity: 500 }, 42, { ...good }],
      }),
    );
    // Wrong types, quantity outside 1..99 and a repeated ref are dropped.
    expect(readCart(localStorage, "b-q1").map((l) => l.ref)).toEqual(["l-1"]);
  });

  it("reads nothing when storage cannot be used", () => {
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };
    expect(readCart(broken, "b-q1")).toEqual([]);
    expect(() => writeCart(broken, "b-q1", [])).not.toThrow();
  });
});
