import { describe, expect, it } from "vitest";
import { currentChoice, dayPhrase, parsePickupCookie, pickupAt, pickupInstant, pickupLabel, serializePickup } from "./pickup-choice";

describe("shared pickup choice (FE #85)", () => {
  it("round-trips through the cookie for its Branch", () => {
    const raw = serializePickup("b-q1", { date: "2026-12-02", slotStart: "09:30" });
    expect(parsePickupCookie(raw, "b-q1")).toEqual({ date: "2026-12-02", slotStart: "09:30" });
  });

  it("is reset by another Branch, and ignores damaged values", () => {
    const raw = serializePickup("b-q1", { date: "2026-12-02", slotStart: "09:30" });
    expect(parsePickupCookie(raw, "b-q3")).toBeNull();
    expect(parsePickupCookie(undefined, "b-q1")).toBeNull();
    expect(parsePickupCookie("b-q1|2026-13-40|09:30", "b-q1")).toBeNull();
    expect(parsePickupCookie("b-q1|2026-12-02|9h", "b-q1")).toBeNull();
    expect(parsePickupCookie("garbage", "b-q1")).toBeNull();
  });

  it("turns a slot into the instant the API takes as `at` (Branch time, UTC+7)", () => {
    expect(pickupInstant({ date: "2026-12-02", slotStart: "09:30" })).toBe("2026-12-02T02:30:00.000Z");
  });

  it("uses the chosen slot, else the Branch's earliest pickup, else now (no `at`)", () => {
    expect(pickupAt({ date: "2026-12-02", slotStart: "09:30" }, "2026-12-01T08:00:00Z")).toBe("2026-12-02T02:30:00.000Z");
    expect(pickupAt(null, "2026-12-01T08:00:00Z")).toBe("2026-12-01T08:00:00Z");
    expect(pickupAt(null, null)).toBeUndefined();
  });

  it("forgets a choice whose time has passed (the cookie lives a day)", () => {
    const choice = { date: "2026-12-01", slotStart: "09:00" };
    expect(currentChoice(choice, new Date("2026-12-01T01:00:00Z"))).toEqual(choice); // 08:00 Branch time
    expect(currentChoice(choice, new Date("2026-12-01T08:00:00Z"))).toBeNull(); // 15:00 Branch time
    expect(currentChoice(null)).toBeNull();
  });

  it("puts the day in a sentence: lower-case hôm nay / mai, weekday short names keep their capital", () => {
    const now = new Date("2026-12-01T03:00:00Z");
    expect(dayPhrase("2026-12-01", now)).toBe("hôm nay");
    expect(dayPhrase("2026-12-02", now)).toBe("mai 02/12");
    expect(dayPhrase("2026-12-05", now)).toBe("T7 05/12");
  });

  it("names the chosen time for the menu chip", () => {
    const now = new Date("2026-12-01T03:00:00Z");
    expect(pickupLabel({ date: "2026-12-01", slotStart: "15:00" }, now)).toBe("Lấy 15:00 hôm nay");
    expect(pickupLabel({ date: "2026-12-02", slotStart: "09:30" }, now)).toBe("Lấy 09:30 · Mai 02/12");
  });
});
