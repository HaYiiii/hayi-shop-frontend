import { describe, expect, it } from "vitest";
import { Route as Branches } from "./_app/admin/branches/index";
import { Route as Categories } from "./_app/admin/categories";
import { Route as Collections } from "./_app/admin/collections";
import { Route as Options } from "./_app/admin/options";
import { Route as ProductDetail } from "./_app/admin/products/$id";
import { Route as Products } from "./_app/admin/products/index";
import { Route as Listings } from "./_app/branches/$branchId/listings";
import { Route as Expenses } from "./_app/expenses/index";
import { Route as ExpenseSummary } from "./_app/expenses/summary";

/**
 * TanStack Router merges the raw search under what `validateSearch` returns, so a key left out keeps its unchecked
 * URL value. Every route must return all its keys, `undefined` when invalid (FE #138, FE #140).
 */
const validate = (route: { options: { validateSearch?: unknown } }, search: Record<string, unknown>) =>
  (route.options.validateSearch as (s: Record<string, unknown>) => Record<string, unknown>)(search);

const cases = [
  { name: "categories", route: Categories, invalid: { archived: "toString" }, valid: { archived: "1" }, kept: { archived: 1 } },
  { name: "options", route: Options, invalid: { group: 12 }, valid: { group: "g-size" }, kept: { group: "g-size" } },
  {
    name: "products",
    route: Products,
    invalid: { status: "toString", categoryId: 7, q: "  ", page: "toString" },
    valid: { status: "DRAFT", categoryId: "c-tea", q: " latte ", page: "2" },
    kept: { status: "DRAFT", categoryId: "c-tea", q: "latte", page: 2 },
  },
  { name: "product detail", route: ProductDetail, invalid: { created: "toString" }, valid: { created: 1 }, kept: { created: 1 } },
  { name: "collections", route: Collections, invalid: { c: "" }, valid: { c: "col-1" }, kept: { c: "col-1" } },
  { name: "branches", route: Branches, invalid: { status: "toString" }, valid: { status: "ACTIVE" }, kept: { status: "ACTIVE" } },
  { name: "listings", route: Listings, invalid: { q: 3, page: "-1" }, valid: { q: "tra", page: 3 }, kept: { q: "tra", page: 3 } },
  {
    name: "expenses",
    route: Expenses,
    invalid: { from: "1/12", to: 3, category: "toString", branchId: "", status: "x", page: "-1" },
    valid: { from: "2026-12-01", to: "2026-12-31", category: "LABOR", branchId: "b-q1", status: "VOIDED", page: "1" },
    kept: { from: "2026-12-01", to: "2026-12-31", category: "LABOR", branchId: "b-q1", status: "VOIDED", page: 1 },
  },
  {
    name: "expense summary",
    route: ExpenseSummary,
    invalid: { month: "2026-13", branchId: "" },
    valid: { month: "2026-12", branchId: "b-q1" },
    kept: { month: "2026-12", branchId: "b-q1" },
  },
] as const;

describe("admin routes' validateSearch", () => {
  it.each(cases)("$name: every key comes back, undefined when the URL value is invalid", ({ route, invalid }) => {
    const result = validate(route, invalid);
    expect(Object.keys(result).sort()).toEqual(Object.keys(invalid).sort());
    expect(Object.values(result).every((v) => v === undefined)).toBe(true);
  });

  it.each(cases)("$name: valid values are kept", ({ route, valid, kept }) => {
    expect(validate(route, valid)).toEqual(kept);
  });
});
