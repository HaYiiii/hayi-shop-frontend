import { describe, expect, it } from "vitest";
import { readTargets, scopeText, shownTargets, targetValue } from "./scope";

const tea = { type: "CATEGORY" as const, id: "cat-tea", excluded: false };
const topping = { type: "CATEGORY" as const, id: "cat-topping", excluded: true };
const milkTea = { type: "PRODUCT" as const, id: "p-milk-tea", excluded: false };
const peach = { type: "PRODUCT" as const, id: "p-peach", excluded: true };

const names: Record<string, string> = {
  "cat-tea": "Trà",
  "cat-topping": "Topping",
  "p-milk-tea": "Trà sữa trân châu",
  "p-peach": "Trà đào cam sả",
};
const nameOf = (t: { id: string }) => names[t.id] ?? "?";

describe("promotion scope (Decision BU4, D3o screens 61–62)", () => {
  it("writes a target as a form value and reads it back", () => {
    expect(targetValue(milkTea)).toBe("PRODUCT:p-milk-tea:0");
    expect(targetValue(topping)).toBe("CATEGORY:cat-topping:1");
    expect(readTargets(["PRODUCT:p-milk-tea:0", "CATEGORY:cat-topping:1"])).toEqual([milkTea, topping]);
  });

  it("drops values that are not a Product or Category target (VARIANT, COLLECTION come with S19)", () => {
    expect(readTargets(["VARIANT:v-1:0", "COLLECTION:c-1:1", "PRODUCT::0", "junk"])).toEqual([]);
  });

  it("keeps the included targets of the chosen kind, and every exclusion", () => {
    const all = [milkTea, tea, topping, peach];
    expect(shownTargets("ORDER", all)).toEqual([]);
    expect(shownTargets("PRODUCT", all)).toEqual([milkTea, topping, peach]);
    expect(shownTargets("CATEGORY", all)).toEqual([tea, topping, peach]);
  });

  it("says what the Promotion takes, by name", () => {
    expect(scopeText({ type: "ORDER", targets: [] }, nameOf)).toBe("Cả đơn");
    expect(scopeText({ type: "PRODUCT", targets: [milkTea] }, nameOf)).toBe("Món: Trà sữa trân châu");
    expect(scopeText({ type: "CATEGORY", targets: [tea, peach] }, nameOf)).toBe("Danh mục: Trà (gồm danh mục con) · trừ Trà đào cam sả");
    // Only exclusions: every other product (BU4).
    expect(scopeText({ type: "PRODUCT", targets: [topping] }, nameOf)).toBe("Mọi món · trừ danh mục Topping");
  });
});
