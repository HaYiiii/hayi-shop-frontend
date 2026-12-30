import { describe, expect, it } from "vitest";
import {
  type ActionTarget,
  actionErrorText,
  dayChoices,
  extendChoices,
  markInput,
  resultNotice,
  submitLabel,
  untilFieldError,
  untilFormValues,
  untilProblem,
} from "./sold-out-action";
import { aSoldOutResult } from "./test/sold-out";
import { aListing, aListingRow } from "./test/listings";
import { aGroup, aSugarGroup } from "./test/option-groups";
import { optionMatches, productMatches } from "./sold-out-action";

describe("search of the mark sheet (D3l screen 45)", () => {
  it("Products listed at the Branch, with their sizes and whether they are off sale", () => {
    const rows = [
      aListingRow(),
      aListingRow({ productId: "p-frappe", name: "Matcha đá xay", listing: aListing({ availabilityState: "SOLD_OUT", variants: [aListing().variants[0]!] }) }),
      aListingRow({ productId: "p-new", name: "Matcha mới", listing: null }),
    ];
    expect(productMatches(rows)).toEqual([
      { productId: "p-latte", name: "Matcha Latte", hint: "2 size", variants: [{ variantId: "v-m", name: "M" }, { variantId: "v-l", name: "L" }] },
      { productId: "p-frappe", name: "Matcha đá xay", hint: "1 size · đang hết", variants: [{ variantId: "v-m", name: "M" }] },
    ]);
  });

  it("option items by name, accents ignored, archived ones left out", () => {
    const groups = [aGroup(), aSugarGroup(), aGroup({ optionGroupId: "g-old", name: "Cũ", status: "ARCHIVED" })];
    expect(optionMatches(groups, "thach")).toEqual([{ optionItemId: "i-jelly", name: "Thạch matcha", hint: "nhóm Topping" }]);
    expect(optionMatches(groups, "pudding")).toEqual([]);
    expect(optionMatches(groups, "  ")).toEqual([]);
    expect(optionMatches(groups, "50").map((o) => o.name)).toEqual(["50%"]);
  });
});

const now = new Date("2026-12-15T07:30:00Z"); // 14:30 in Asia/Ho_Chi_Minh

const oat: ActionTarget = { target: { type: "OPTION_ITEM", id: "oi-oat" }, name: "Sữa yến mạch", short: "Sữa yến mạch" };
const sizeL: ActionTarget = {
  target: { type: "VARIANT", id: "v-l", productId: "p-mat" },
  name: "Matcha latte đá · Size L",
  short: "size L",
};
const latte: ActionTarget = { target: { type: "PRODUCT", id: "p-mat" }, name: "Matcha latte đá", short: "Matcha latte đá" };

describe("dayChoices (D3l screen 45)", () => {
  it("offers today and tomorrow in the Branch's calendar", () => {
    expect(dayChoices(now)).toEqual([
      { value: "2026-12-15", label: "Hôm nay 15/12" },
      { value: "2026-12-16", label: "Mai 16/12" },
    ]);
  });

  it("keeps a chosen day that is neither today nor tomorrow, in order (#185 review)", () => {
    expect(dayChoices(now, "2026-12-18")).toEqual([
      { value: "2026-12-15", label: "Hôm nay 15/12" },
      { value: "2026-12-16", label: "Mai 16/12" },
      { value: "2026-12-18", label: "18/12" },
    ]);
    expect(dayChoices(now, "2026-12-16")).toHaveLength(2);
    expect(dayChoices(now, "2026-12-14")[0]).toEqual({ value: "2026-12-14", label: "14/12" });
  });

  it("rolls over at midnight in the Branch, not in UTC", () => {
    // 00:30 on 31 Dec local, still 30 Dec in UTC.
    expect(dayChoices(new Date("2026-12-30T17:30:00Z")).map((d) => d.value)).toEqual(["2026-12-31", "2027-01-01"]);
  });
});

describe("markInput (API 08 §3)", () => {
  it("hết đến khi mở lại → SOLD_OUT_NOW, no until", () => {
    expect(markInput(oat, { kind: "SOLD_OUT_NOW", day: "2026-12-15", time: "17:00", reason: " hết hàng giao " })).toEqual({
      action: "SOLD_OUT_NOW",
      target: { type: "OPTION_ITEM", id: "oi-oat" },
      reason: "hết hàng giao",
    });
  });

  it("hết đến → SOLD_OUT_UNTIL with the Branch time as an instant", () => {
    expect(markInput(sizeL, { kind: "SOLD_OUT_UNTIL", day: "2026-12-15", time: "17:00", reason: "" })).toEqual({
      action: "SOLD_OUT_UNTIL",
      target: { type: "VARIANT", id: "v-l", productId: "p-mat" },
      until: "2026-12-15T10:00:00.000Z",
    });
  });

  it("tạm ngưng → PAUSE", () => {
    expect(markInput(latte, { kind: "PAUSE", day: "2026-12-15", time: "", reason: "máy bảo trì" })).toEqual({
      action: "PAUSE",
      target: { type: "PRODUCT", id: "p-mat" },
      reason: "máy bảo trì",
    });
  });
});

describe("untilProblem", () => {
  it("asks for a time after now", () => {
    expect(untilProblem("2026-12-15T06:30:00Z", now)).toBe("Giờ mở lại phải sau bây giờ (14:30). Chọn giờ muộn hơn.");
    expect(untilProblem("2026-12-15T07:30:00Z", now)).toBe("Giờ mở lại phải sau bây giờ (14:30). Chọn giờ muộn hơn.");
    expect(untilProblem("2026-12-15T07:31:00Z", now)).toBeNull();
  });
});

describe("untilFieldError", () => {
  it("says nothing before a save, then a missing or past time; the server's code says the same", () => {
    expect(untilFieldError(null, { tried: false, code: undefined, now })).toBeNull();
    expect(untilFieldError(null, { tried: true, code: undefined, now })).toBe("Chọn giờ mở lại.");
    expect(untilFieldError("2026-12-15T06:00:00Z", { tried: true, code: undefined, now })).toBe(
      "Giờ mở lại phải sau bây giờ (14:30). Chọn giờ muộn hơn.",
    );
    expect(untilFieldError("2026-12-15T10:00:00Z", { tried: true, code: undefined, now })).toBeNull();
    expect(untilFieldError("2026-12-15T10:00:00Z", { tried: false, code: "SOLD_OUT_UNTIL_IN_PAST", now })).toBe(
      "Giờ mở lại phải sau bây giờ (14:30). Chọn giờ muộn hơn.",
    );
  });
});

describe("untilFormValues", () => {
  it("splits an instant into the Branch day and time", () => {
    expect(untilFormValues("2026-12-15T17:30:00Z")).toEqual({ day: "2026-12-16", time: "00:30" });
  });
});

describe("extendChoices (D3l screen 46)", () => {
  it("adds 1 or 2 hours to the current reopen time, or reopens at 7:00 tomorrow", () => {
    expect(extendChoices("2026-12-15T10:00:00Z", now)).toEqual([
      { label: "+1 giờ", until: "2026-12-15T11:00:00.000Z" },
      { label: "+2 giờ", until: "2026-12-15T12:00:00.000Z" },
      { label: "Đến 7:00 mai", until: "2026-12-16T00:00:00.000Z" },
    ]);
  });

  it("counts from now when the reopen time has just passed", () => {
    expect(extendChoices("2026-12-15T07:00:00Z", now)[0]).toEqual({ label: "+1 giờ", until: "2026-12-15T08:30:00.000Z" });
  });
});

describe("submitLabel", () => {
  it("names the action and the short target", () => {
    expect(submitLabel(sizeL, "SOLD_OUT_UNTIL")).toBe("Báo hết size L");
    expect(submitLabel(oat, "SOLD_OUT_NOW")).toBe("Báo hết Sữa yến mạch");
    expect(submitLabel(latte, "PAUSE")).toBe("Tạm ngưng Matcha latte đá");
  });
});

describe("resultNotice (D3l screen 46)", () => {
  it("a stop until a time, with the Products it made unsellable", () => {
    const result = aSoldOutResult({
      soldOutUntil: "2026-12-15T10:00:00Z",
      affectedProducts: [
        { productId: "p-oat", name: "Oat matcha latte", cause: "REQUIRED_OPTION_GROUP_UNSATISFIABLE" },
        { productId: "p-yen", name: "Yến mạch houjicha", cause: "REQUIRED_OPTION_GROUP_UNSATISFIABLE" },
      ],
    });
    expect(resultNotice("SOLD_OUT_UNTIL", oat, result, now)).toEqual({
      title: "Đã báo hết Sữa yến mạch đến 17:00 hôm nay.",
      intro: "2 món không bán được nữa vì tuỳ chọn này:",
      affected: [
        "Oat matcha latte: một nhóm tuỳ chọn bắt buộc không còn lựa chọn nào bán được",
        "Yến mạch houjicha: một nhóm tuỳ chọn bắt buộc không còn lựa chọn nào bán được",
      ],
    });
  });

  it("says the day when the stop ends on another day", () => {
    const result = aSoldOutResult({ soldOutUntil: "2026-12-16T00:00:00Z" });
    expect(resultNotice("EXTEND", oat, result, now).title).toBe("Đã gia hạn Sữa yến mạch đến 07:00 ngày mai.");
    const later = aSoldOutResult({ soldOutUntil: "2026-12-18T00:00:00Z" });
    expect(resultNotice("SOLD_OUT_UNTIL", oat, later, now).title).toBe("Đã báo hết Sữa yến mạch đến 18/12 07:00.");
  });

  it("each other action, with no list when nothing else changed", () => {
    const result = aSoldOutResult();
    expect(resultNotice("SOLD_OUT_NOW", sizeL, result, now)).toEqual({ title: "Đã báo hết Matcha latte đá · Size L.", intro: null, affected: [] });
    expect(resultNotice("PAUSE", latte, result, now).title).toBe("Đã tạm ngưng Matcha latte đá.");
    expect(resultNotice("REOPEN_NOW", latte, result, now).title).toBe("Đã mở bán lại Matcha latte đá.");
  });

  it("names the level that caused it", () => {
    const result = aSoldOutResult({ affectedProducts: [{ productId: "p-mat", name: "Matcha latte đá", cause: "ALL_VARIANTS_UNAVAILABLE" }] });
    expect(resultNotice("SOLD_OUT_NOW", sizeL, result, now).intro).toBe("1 món không bán được nữa vì size này:");
  });

  it("a Product off sale here keeps the new state for later (Decision AD5)", () => {
    const result = aSoldOutResult({ state: "NOT_AVAILABLE", heldState: "SOLD_OUT" });
    expect(resultNotice("SOLD_OUT_NOW", latte, result, now).title).toBe(
      "Đã báo hết Matcha latte đá. Món đang không bán ở chi nhánh nên khách chưa thấy thay đổi.",
    );
  });
});

describe("actionErrorText (D3l screen 46, by Problem code)", () => {
  it("one sentence per code", () => {
    expect(actionErrorText("CONCURRENT_MODIFICATION")).toBe("Mục này vừa được người khác đổi. Đã tải lại trạng thái mới, bạn xem rồi thử lại.");
    expect(actionErrorText("BRANCH_INVALID_TRANSITION")).toBe("Chi nhánh đang đóng nên chưa đổi được hết hàng.");
    expect(actionErrorText("SOLD_OUT_TARGET_INVALID")).toBe(
      "Mục này không còn bán ở chi nhánh (đã gỡ bán hoặc lưu trữ). Đã tải lại danh sách.",
    );
    expect(actionErrorText("PERMISSION_DENIED")).toBe("Bạn không có quyền đổi hết hàng ở chi nhánh này.");
    expect(actionErrorText(undefined)).toBe("Chưa lưu được. Kiểm tra mạng rồi thử lại.");
  });
});
