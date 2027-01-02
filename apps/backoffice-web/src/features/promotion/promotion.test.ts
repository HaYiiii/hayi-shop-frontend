import { ApiError } from "@hayi/api-client";
import { describe, expect, it } from "vitest";
import type { Promotion } from "./api/promotions";
import {
  benefitText,
  describeRules,
  parsePercent,
  patchOf,
  periodText,
  readPromotion,
  serverErrors,
  toLocalInput,
  weekdaysText,
} from "./promotion";
import { aPromotion } from "./test/promotions";

/** Intl puts a no-break space before ₫. */
const vnd = (text: string) => text.replace(/ ₫/g, "\u00a0₫");

type Values = Record<string, string | string[] | boolean>;

const filled: Values = {
  name: "Giảm 10% đơn đầu",
  code: "FIRST10",
  description: "",
  activationType: "COUPON",
  benefitType: "PERCENTAGE",
  value: "10",
  maxDiscountAmount: "30.000",
  startsAt: "2026-12-15T00:00",
  endsAt: "2027-01-31T23:59",
  weekday: ["1", "2", "3", "4", "5", "6", "7"],
  timeStart: "",
  timeEnd: "",
  minEligibleSubtotal: "50.000",
  branchMode: "ALL",
  firstOrderOnly: true,
  total: "1.000",
  perCustomer: "1",
  daily: "",
  cancellationUsagePolicy: "RESTORE_USAGE",
  stackingMode: "STACKABLE_WITH_SELECTED_GROUPS",
  stackingGroup: "ORDER_DISCOUNT",
  compatibleGroup: ["PRODUCT_DISCOUNT"],
};

/** A form holding these values, as the editor would submit them. */
function formOf(values: Values, disabled: string[] = []): HTMLFormElement {
  const form = document.createElement("form");
  for (const [name, value] of Object.entries(values)) {
    for (const v of Array.isArray(value) ? value : [value]) {
      const input = document.createElement("input");
      input.name = name;
      if (typeof v === "boolean") {
        input.type = "checkbox";
        input.checked = v;
      } else input.value = v;
      input.disabled = disabled.includes(name);
      form.append(input);
    }
  }
  return form;
}

describe("readPromotion (D3o screen 61)", () => {
  it("builds the create body of API 11 §2 from the editor", () => {
    const { body, errors } = readPromotion(formOf(filled));
    expect(errors).toEqual({});
    expect(body).toEqual({
      code: "FIRST10",
      name: "Giảm 10% đơn đầu",
      description: null,
      activationType: "COUPON",
      priority: 0,
      startsAt: "2026-12-14T17:00:00.000Z",
      endsAt: "2027-01-31T16:59:00.000Z",
      benefit: { type: "PERCENTAGE", value: 1000, maxDiscountAmount: 30000 },
      scope: { type: "ORDER", targets: [] },
      stacking: { mode: "STACKABLE_WITH_SELECTED_GROUPS", group: "ORDER_DISCOUNT", compatibleGroups: ["PRODUCT_DISCOUNT"] },
      eligibility: { branchIds: [], weekdays: [], timeWindows: [], minEligibleSubtotal: 50000, firstOrderOnly: true },
      limits: { total: 1000, perCustomer: 1, daily: null, perBranch: null },
      cancellationUsagePolicy: "RESTORE_USAGE",
      riskPolicy: "NONE",
    });
  });

  it("takes a fixed amount, with no cap, and a chosen set of days, hours and Branches", () => {
    const { body, errors } = readPromotion(
      formOf({
        ...filled,
        benefitType: "FIXED_AMOUNT",
        value: "20.000",
        weekday: ["1", "2", "3"],
        timeStart: "07:00",
        timeEnd: "11:00",
        branchMode: "SELECTED",
        branchId: ["b-q1", "b-q3"],
        stackingMode: "EXCLUSIVE",
      }),
    );
    expect(errors).toEqual({});
    expect(body.benefit).toEqual({ type: "FIXED_AMOUNT", value: 20000, maxDiscountAmount: null });
    expect(body.eligibility).toMatchObject({ weekdays: [1, 2, 3], timeWindows: [{ start: "07:00", end: "11:00" }], branchIds: ["b-q1", "b-q3"] });
    expect(body.stacking).toEqual({ mode: "EXCLUSIVE", group: "ORDER_DISCOUNT", compatibleGroups: [] });
  });

  it("takes a Product or Category scope with its targets and exclusions (Decision BU4)", () => {
    const { body, errors } = readPromotion(
      formOf({ ...filled, scopeType: "CATEGORY", target: ["CATEGORY:cat-tea:0", "PRODUCT:p-peach:1"] }),
    );
    expect(errors).toEqual({});
    expect(body.scope).toEqual({
      type: "CATEGORY",
      targets: [
        { type: "CATEGORY", id: "cat-tea", excluded: false },
        { type: "PRODUCT", id: "p-peach", excluded: true },
      ],
    });
    // The whole order sends no targets, whatever is left in the form.
    expect(readPromotion(formOf({ ...filled, scopeType: "ORDER", target: ["CATEGORY:cat-tea:0"] })).body.scope).toEqual({ type: "ORDER", targets: [] });
  });

  it("asks for a target, included or left out, once the scope is not the whole order", () => {
    expect(readPromotion(formOf({ ...filled, scopeType: "PRODUCT" })).errors).toEqual({
      targets: "Chọn ít nhất một món được giảm, hoặc một món / danh mục trừ ra.",
    });
    // Only exclusions: every other product (BU4).
    expect(readPromotion(formOf({ ...filled, scopeType: "PRODUCT", target: ["CATEGORY:cat-topping:1"] })).errors).toEqual({});
  });

  it("keeps a cap on a fixed amount taken off each unit (Decision BU3), not on the whole order", () => {
    const fixed = { ...filled, benefitType: "FIXED_AMOUNT", value: "5.000", maxDiscountAmount: "20.000" };
    expect(readPromotion(formOf({ ...fixed, scopeType: "PRODUCT", target: ["PRODUCT:p-milk-tea:0"] })).body.benefit).toEqual({
      type: "FIXED_AMOUNT",
      value: 5000,
      maxDiscountAmount: 20000,
    });
    expect(readPromotion(formOf(fixed)).body.benefit.maxDiscountAmount).toBeNull();
  });

  it("checks what the server checks, field by field", () => {
    const { errors } = readPromotion(
      formOf({
        ...filled,
        name: " ",
        code: "",
        value: "120",
        maxDiscountAmount: "abc",
        endsAt: "2026-12-01T00:00",
        weekday: [],
        timeStart: "11:00",
        timeEnd: "07:00",
        branchMode: "SELECTED",
        total: "0",
        compatibleGroup: [],
      }),
    );
    expect(errors).toEqual({
      name: "Nhập tên khuyến mãi.",
      code: "Nhập mã nội bộ, ví dụ FIRST10.",
      value: "Mức giảm từ 0,01% đến 100%.",
      maxDiscountAmount: "Nhập số tiền nguyên từ 1 ₫ đến 1.000.000.000 ₫, hoặc để trống.",
      endsAt: "Kết thúc phải sau lúc bắt đầu.",
      weekdays: "Chọn ít nhất một ngày.",
      timeEnd: "Giờ kết thúc phải sau giờ bắt đầu.",
      branchIds: "Chọn ít nhất một chi nhánh.",
      total: "Nhập số nguyên từ 1 trở lên, hoặc để trống.",
      compatibleGroups: "Chọn ít nhất một nhóm cộng dồn được.",
    });
  });

  it("takes a minimum of 0, as the server does", () => {
    const { body, errors } = readPromotion(formOf({ ...filled, minEligibleSubtotal: "0" }));
    expect(errors).toEqual({});
    expect(body.eligibility?.minEligibleSubtotal).toBe(0);
  });

  it("takes percentages with up to two decimals", () => {
    expect(parsePercent("12,5")).toBe(1250);
    expect(parsePercent("0,01")).toBe(1);
    expect(parsePercent("100")).toBe(10000);
    expect(parsePercent("0")).toBeNull();
    expect(parsePercent("100,01")).toBeNull();
    expect(parsePercent("1,234")).toBeNull();
  });
});

describe("patchOf", () => {
  it("sends every rule of a Promotion not used yet, but not its priority", () => {
    const { body, errors } = patchOf(aPromotion(), formOf(filled));
    expect(errors).toEqual({});
    expect(body).not.toHaveProperty("priority");
    expect(body).toMatchObject({ code: "FIRST10", benefit: { value: 1000 } });
  });

  it("once used, sends only the name, the description and a later end (API 11 §1)", () => {
    const used = aPromotion({ usage: { usedCount: 128, lockedByUsage: true }, endsAt: "2027-01-31T16:59:00Z" });
    const locked = Object.keys(filled).filter((k) => !["name", "description", "endsAt"].includes(k));
    const later = patchOf(used, formOf({ ...filled, name: "Giảm 10% đơn đầu tiên", endsAt: "2027-02-28T23:59" }, locked));
    expect(later).toEqual({
      body: { name: "Giảm 10% đơn đầu tiên", description: null, endsAt: "2027-02-28T16:59:00.000Z" },
      errors: {},
    });

    const same = patchOf(used, formOf(filled, locked));
    expect(same.body).toEqual({ name: "Giảm 10% đơn đầu", description: null });

    const earlier = patchOf(used, formOf({ ...filled, endsAt: "2027-01-10T23:59" }, locked));
    expect(earlier.errors).toEqual({ endsAt: "Chỉ kéo dài được ngày kết thúc." });

    // No end stored: none can be set once used (BE `requireFreeAfterUse`).
    const endless = aPromotion({ usage: { usedCount: 3, lockedByUsage: true }, endsAt: null });
    expect(patchOf(endless, formOf({ ...filled, endsAt: "" }, locked))).toEqual({ body: { name: "Giảm 10% đơn đầu", description: null }, errors: {} });
    expect(patchOf(endless, formOf(filled, locked)).errors).toEqual({
      endsAt: "Khuyến mãi đã có lượt dùng nên không đặt thêm ngày kết thúc được.",
    });
  });
});

describe("serverErrors", () => {
  const invalid = (errors: { field: string; code: string }[]) =>
    new ApiError({ type: "about:blank", title: "", status: 422, code: "PROMOTION_INVALID_CONFIG", errors });

  it("puts `422 PROMOTION_INVALID_CONFIG` errors[] on their fields", () => {
    expect(
      serverErrors(
        invalid([
          { field: "benefit.value", code: "OUT_OF_RANGE" },
          { field: "endsAt", code: "ALREADY_ENDED" },
          { field: "eligibility.timeWindows[0].end", code: "MUST_BE_AFTER_START" },
          { field: "limits.daily", code: "OUT_OF_RANGE" },
          { field: "stacking.compatibleGroups", code: "NOT_BLANK" },
          { field: "scope.targets", code: "DUPLICATE" },
        ]),
      ),
    ).toEqual({
      targets: "Một món hoặc danh mục được chọn hai lần. Bỏ bớt một dòng.",
      value: "Mức giảm chưa hợp lệ: từ 0,01% đến 100%, hoặc từ 1 ₫ đến 1.000.000.000 ₫.",
      endsAt: "Ngày kết thúc đã qua. Chọn một lúc trong tương lai.",
      timeEnd: "Giờ kết thúc phải sau giờ bắt đầu.",
      daily: "Nhập số nguyên từ 1 trở lên, hoặc để trống.",
      compatibleGroups: "Chọn ít nhất một nhóm cộng dồn được.",
    });
  });

  it("maps a taken code, and leaves what no field shows to the message above the form", () => {
    expect(serverErrors(new ApiError({ type: "about:blank", title: "", status: 409, code: "PROMOTION_CODE_TAKEN" }))).toEqual({
      code: "Mã này đã dùng cho khuyến mãi khác.",
    });
    expect(serverErrors(invalid([{ field: "scope.type", code: "NOT_SUPPORTED" }]))).toEqual({});
    expect(serverErrors(new Error("offline"))).toEqual({});
  });
});

describe("describing a Promotion", () => {
  it("says the benefit, the window and the days", () => {
    expect(benefitText(aPromotion())).toBe(vnd("10%, tối đa 30.000 ₫"));
    expect(benefitText(aPromotion({ benefit: { type: "FIXED_AMOUNT", value: 20000 } }))).toBe(vnd("20.000 ₫"));
    expect(periodText(aPromotion())).toBe("15/12 – 31/01");
    expect(periodText(aPromotion({ startsAt: null, endsAt: null }))).toBe("Chưa đặt");
    expect(weekdaysText([1, 2, 3, 4, 5])).toBe("T2–T6");
    expect(weekdaysText([6, 7])).toBe("T7, CN");
    expect(weekdaysText([])).toBe("mọi ngày");
    expect(toLocalInput("2026-12-14T17:00:00Z")).toBe("2026-12-15T00:00");
  });

  it("writes every rule for the detail and the editor summary (screens 61, 62)", () => {
    const p: Promotion = aPromotion({
      eligibility: { branchIds: ["b-q3"], weekdays: [1, 2, 3, 4, 5], timeWindows: [{ start: "07:00", end: "11:00" }], minEligibleSubtotal: 50000, firstOrderOnly: true },
    });
    expect(describeRules(p, () => "Quận 3 · Võ Văn Tần")).toEqual([
      { term: "Cách áp", text: "Khi khách nhập mã coupon" },
      { term: "Ưu đãi", text: vnd("Giảm 10%, tối đa 30.000 ₫") },
      { term: "Áp cho", text: "Cả đơn" },
      { term: "Thời gian đặt đơn", text: "15/12/2026 00:00 – 31/01/2027 23:59 · T2–T6 · 07:00–11:00" },
      { term: "Điều kiện", text: vnd("Đơn đầu tiên của khách, từ 50.000 ₫, Quận 3 · Võ Văn Tần") },
      { term: "Giới hạn", text: "Tối đa 1.000 lượt · 1 lượt mỗi khách · 100 lượt mỗi ngày" },
      { term: "Cộng dồn", text: "Chỉ với nhóm Giảm theo món" },
      { term: "Khi huỷ đơn", text: "Trả lại lượt" },
    ]);
  });

  it("names the targets and exclusions of a Product or Category scope", () => {
    const p = aPromotion({
      scope: {
        type: "CATEGORY",
        targets: [
          { type: "CATEGORY", id: "cat-tea", excluded: false },
          { type: "CATEGORY", id: "cat-topping", excluded: true },
        ],
      },
    });
    const names: Record<string, string> = { "cat-tea": "Trà", "cat-topping": "Topping" };
    const rules = describeRules(p, () => "", (t) => names[t.id] ?? "?");
    expect(rules.find((line) => line.term === "Áp cho")?.text).toBe("Danh mục: Trà (gồm danh mục con) · trừ danh mục Topping");
  });
});
