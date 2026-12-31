import { describe, expect, it } from "vitest";
import { badgeText, noticeTime } from "./notification-view";

// 2026-12-31 15:43 in Asia/Ho_Chi_Minh.
const now = new Date("2026-12-31T08:43:00Z");

describe("noticeTime (D3m screen 10b)", () => {
  it("says 'Vừa xong' under a minute", () => {
    expect(noticeTime("2026-12-31T08:42:30Z", now)).toBe("Vừa xong");
  });
  it("counts minutes within the hour", () => {
    expect(noticeTime("2026-12-31T08:41:00Z", now)).toBe("2 phút trước");
    expect(noticeTime("2026-12-31T07:44:00Z", now)).toBe("59 phút trước");
  });
  it("gives the time later the same day", () => {
    expect(noticeTime("2026-12-31T02:00:00Z", now)).toBe("09:00");
  });
  it("says 'Hôm qua' the day before, by the branch's calendar", () => {
    expect(noticeTime("2026-12-30T13:12:00Z", now)).toBe("Hôm qua · 20:12");
    // 23:30 on the 30th in Vietnam, though still the 30th in UTC too.
    expect(noticeTime("2026-12-30T16:30:00Z", now)).toBe("Hôm qua · 23:30");
  });
  it("gives day and time before that", () => {
    expect(noticeTime("2026-12-29T11:05:00Z", now)).toBe("29/12 · 18:05");
  });
});

describe("badgeText", () => {
  it("is nothing at 0", () => {
    expect(badgeText(0)).toBeNull();
  });
  it("is the count up to 9, then 9+", () => {
    expect(badgeText(3)).toBe("3");
    expect(badgeText(9)).toBe("9");
    expect(badgeText(10)).toBe("9+");
  });
});
