import { describe, expect, it } from "vitest";
import { aSoldOutOptionItem, aSoldOutProduct, aSoldOutVariant, aSoldOutWorkspace, emptyWorkspace } from "./test/sold-out";
import { causeText, changedText, levelCounts, liveNotice, reopenText, soldOutRows, stateBadge } from "./sold-out";

const now = new Date("2026-12-15T07:30:00Z"); // 14:30 in Asia/Ho_Chi_Minh

describe("soldOutRows (D3l screen 44, API 08 §3)", () => {
  it("puts the three levels in one list, newest change first", () => {
    const rows = soldOutRows(aSoldOutWorkspace());
    expect(rows.map((r) => [r.level, r.name])).toEqual([
      ["OPTION_ITEM", "Sữa yến mạch"],
      ["OPTION_ITEM", "Kem cheese"],
      ["VARIANT", "Matcha latte đá · Size L"],
      ["PRODUCT", "Houjicha latte nóng"],
    ]);
  });

  it("describes each row: group and Products using an option, the reason", () => {
    const [oat, cheese, size, product] = soldOutRows(aSoldOutWorkspace());
    expect(oat!.detail).toBe("Nhóm Loại sữa · 6 món dùng tuỳ chọn này · Lý do: hết hàng giao");
    expect(cheese!.detail).toBe("Nhóm Topping · 3 món dùng tuỳ chọn này");
    expect(cheese!.stockShortage).toBe(true);
    expect(size!.detail).toBe("");
    expect(product!.detail).toBe("Lý do: máy rang đang bảo trì");
  });

  it("an item never changed by a person goes last", () => {
    const rows = soldOutRows({ ...emptyWorkspace, products: [aSoldOutProduct({ changedAt: null })], variants: [aSoldOutVariant()] });
    expect(rows.map((r) => r.level)).toEqual(["VARIANT", "PRODUCT"]);
  });

  it("counts the rows per level for the filter chips", () => {
    expect(levelCounts(soldOutRows(aSoldOutWorkspace()))).toEqual({ all: 4, PRODUCT: 1, VARIANT: 1, OPTION_ITEM: 2 });
  });
});

describe("row texts", () => {
  it("state: sold out until a time, sold out, paused", () => {
    expect(stateBadge(aSoldOutOptionItem(), now)).toEqual({ label: "Hết đến 17:00", tone: "danger" });
    expect(stateBadge(aSoldOutOptionItem({ soldOutUntil: "2026-12-16T02:00:00Z" }), now)).toEqual({ label: "Hết đến 16/12 09:00", tone: "danger" });
    expect(stateBadge(aSoldOutVariant(), now)).toEqual({ label: "Hết hàng", tone: "danger" });
    expect(stateBadge(aSoldOutProduct(), now)).toEqual({ label: "Tạm ngưng", tone: "warning" });
  });

  it("reopen: by itself at a time, or by hand", () => {
    expect(reopenText(aSoldOutOptionItem(), now)).toBe("tự mở 17:00 hôm nay");
    expect(reopenText(aSoldOutOptionItem({ soldOutUntil: "2026-12-16T02:00:00Z" }), now)).toBe("tự mở 09:00 ngày mai");
    expect(reopenText(aSoldOutOptionItem({ soldOutUntil: "2026-12-20T02:00:00Z" }), now)).toBe("tự mở 09:00 20/12");
    expect(reopenText(aSoldOutVariant(), now)).toBeNull();
  });

  it("who changed it and when", () => {
    expect(changedText(aSoldOutOptionItem(), now)).toBe("Barista Lan · 14:02");
    expect(changedText(aSoldOutProduct(), now)).toBe("Nguyễn Hà · hôm qua 20:10");
    expect(changedText(aSoldOutProduct({ changedAt: "2026-12-10T13:10:00Z" }), now)).toBe("Nguyễn Hà · 10/12 20:10");
    expect(changedText(aSoldOutProduct({ changedBy: null }), now)).toBe("hôm qua 20:10");
    expect(changedText(aSoldOutProduct({ changedAt: null, changedBy: null }), now)).toBeNull();
  });

  it("why a Product is off sale indirectly (AH3)", () => {
    expect(causeText("REQUIRED_OPTION_GROUP_UNSATISFIABLE")).toBe("Một nhóm tuỳ chọn bắt buộc không còn lựa chọn nào bán được");
    expect(causeText("ALL_VARIANTS_UNAVAILABLE")).toBe("Mọi size đều hết hoặc tạm ngưng");
  });
});

describe("liveNotice (D3l screens 44, 47)", () => {
  const rows = soldOutRows(aSoldOutWorkspace());

  it("first load: the newest change made today", () => {
    expect(liveNotice(undefined, rows, now)).toBe("14:02 Barista Lan vừa báo hết Sữa yến mạch");
    const paused = soldOutRows({ ...emptyWorkspace, products: [aSoldOutProduct({ changedAt: "2026-12-15T07:10:00Z" })] });
    expect(liveNotice(undefined, paused, now)).toBe("14:10 Nguyễn Hà vừa tạm ngưng Houjicha latte nóng");
    const nameless = soldOutRows({ ...emptyWorkspace, products: [aSoldOutProduct({ changedAt: "2026-12-15T07:10:00Z", changedBy: null })] });
    expect(liveNotice(undefined, nameless, now)).toBe("14:10 Nhân viên vừa tạm ngưng Houjicha latte nóng");
  });

  it("nothing changed today: no notice", () => {
    const old = soldOutRows({ ...emptyWorkspace, products: [aSoldOutProduct()] });
    expect(liveNotice(undefined, old, now)).toBeNull();
    expect(liveNotice(undefined, [], now)).toBeNull();
  });

  it("after a reload, a row that left the list was put back on sale", () => {
    const next = rows.filter((r) => r.name !== "Sữa yến mạch");
    expect(liveNotice(rows, next, now)).toBe("14:30 Sữa yến mạch đã mở bán lại");
    expect(liveNotice(rows, [], now)).toBe("14:30 Sữa yến mạch, Kem cheese, Matcha latte đá · Size L và 1 mục khác đã mở bán lại");
  });

  it("after a reload with nothing removed, the newest change", () => {
    expect(liveNotice(rows, rows, now)).toBe("14:02 Barista Lan vừa báo hết Sữa yến mạch");
  });

  it("a later reopen time on the same stop is an extension (#181 review)", () => {
    const extended = rows.map((r) =>
      r.key === "OPTION_ITEM:oi-oat" ? { ...r, soldOutUntil: "2026-12-15T12:00:00Z", changedAt: "2026-12-15T07:25:00Z" } : r,
    );
    expect(liveNotice(rows, extended, now)).toBe("14:25 Barista Lan vừa gia hạn Sữa yến mạch đến 19:00");
  });

  it("a change older than 30 minutes is not 'vừa' (#181 review)", () => {
    const old = soldOutRows({ ...emptyWorkspace, products: [aSoldOutProduct({ changedAt: "2026-12-15T02:10:00Z" })] });
    expect(liveNotice(undefined, old, now)).toBe("09:10 Nguyễn Hà đã tạm ngưng Houjicha latte nóng");
  });
});
