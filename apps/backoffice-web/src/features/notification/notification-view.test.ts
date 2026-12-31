import { describe, expect, it } from "vitest";
import { badgeText, internalPath, noticeTime, typeLabel } from "./notification-view";

// 2026-12-31 15:43 in Asia/Ho_Chi_Minh.
const now = new Date("2026-12-31T08:43:00Z");

describe("noticeTime (D3m screens 48–49)", () => {
  it("gives the time today", () => {
    expect(noticeTime("2026-12-31T07:41:00Z", now)).toBe("14:41");
  });
  it("says 'Hôm qua' the day before, by the branch's calendar", () => {
    expect(noticeTime("2026-12-30T13:12:00Z", now)).toBe("Hôm qua · 20:12");
  });
  it("gives day and time before that", () => {
    expect(noticeTime("2026-12-30T14:00:00Z", new Date("2027-01-01T03:00:00Z"))).toBe("30/12 · 21:00");
  });
});

describe("typeLabel", () => {
  it("names the staff types of D3m", () => {
    expect(typeLabel("PAYMENT_REVIEW_REMINDER")).toBe("Nhắc duyệt");
    expect(typeLabel("SOLD_OUT_DIGEST")).toBe("Tóm tắt hết hàng");
  });
  it("falls back for a type the app does not know yet", () => {
    expect(typeLabel("SOMETHING_NEW")).toBe("Thông báo");
  });
});

describe("badgeText", () => {
  it("is nothing at 0, the count up to 9, then 9+", () => {
    expect(badgeText(0)).toBeNull();
    expect(badgeText(2)).toBe("2");
    expect(badgeText(42)).toBe("9+");
  });
});

describe("internalPath", () => {
  it("keeps a path on this site", () => {
    expect(internalPath("/branches/b-q1/payments/p-1")).toBe("/branches/b-q1/payments/p-1");
  });
  it("drops anything else", () => {
    expect(internalPath(null)).toBeNull();
    expect(internalPath("https://example.com/x")).toBeNull();
    expect(internalPath("//example.com/x")).toBeNull();
    expect(internalPath("/\\example.com/x")).toBeNull();
    expect(internalPath("/\t/example.com/x")).toBeNull();
  });
});
