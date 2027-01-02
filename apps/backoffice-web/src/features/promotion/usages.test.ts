import { describe, expect, it } from "vitest";
import { anEntry } from "./test/usages";
import { appliedSource, readCoupon, readPhone, readPickup, readReason, recipientText, simulatedCouponNote, usageEvent } from "./usages";

describe("usage log rows (D3o 64, API 11 §1.2)", () => {
  it("names the event: a use, a restore by the cancel, a restore by hand with who and why", () => {
    expect(usageEvent(anEntry())).toEqual({ label: "Dùng lượt", tone: "brand", detail: null });
    expect(usageEvent(anEntry({ action: "RESTORE", source: "ORDER_CANCEL", restorable: false }))).toEqual({
      label: "Trả lại · đơn huỷ",
      tone: "neutral",
      detail: "Hệ thống",
    });
    expect(
      usageEvent(
        anEntry({ action: "RESTORE", source: "MANUAL", restorable: false, restoredBy: { userId: "u-1", name: "Ngọc Hà" }, reason: "Khách khiếu nại, món làm sai" }),
      ),
    ).toEqual({ label: "Trả lại tay", tone: "warning", detail: "Ngọc Hà · “Khách khiếu nại, món làm sai”" });
  });

  it("shows the Order's recipient, masked, and a dash when the Order has none", () => {
    expect(recipientText(anEntry())).toBe("Chị My · 097****302");
    expect(recipientText(anEntry({ recipientName: null, recipientPhoneMasked: null }))).toBe("—");
  });

  it("needs a reason of at most 500 characters", () => {
    expect(readReason("  ")).toEqual({ reason: "", error: "Ghi lý do trả lại lượt." });
    expect(readReason("x".repeat(501)).error).toBe("Lý do tối đa 500 ký tự.");
    expect(readReason(" Món làm sai ")).toEqual({ reason: "Món làm sai", error: null });
  });
});

describe("simulate (D3o 65, API 11 §1.1)", () => {
  it("says why a typed coupon did not apply", () => {
    expect(simulatedCouponNote({ code: "FIRST10", status: "NOT_APPLIED", reason: "COUPON_NOT_ELIGIBLE" })).toBe(
      "Mã FIRST10 chưa áp được: giỏ hàng hoặc khách này chưa đủ điều kiện của mã.",
    );
    expect(simulatedCouponNote({ code: "FIRST10", status: "APPLIED", reason: null })).toBeNull();
    expect(simulatedCouponNote(null)).toBeNull();
  });

  it("says where a discount came from and what it covers", () => {
    const coupon = { code: "FIRST10", status: "APPLIED" as const, reason: null };
    expect(appliedSource({ promotionId: "p", name: "Giảm 10%", scope: "ORDER", amount: 1, viaCoupon: true }, coupon)).toBe("mã FIRST10 · cả đơn");
    expect(appliedSource({ promotionId: "p", name: "Trà sữa −15%", scope: "CATEGORY", amount: 1, viaCoupon: false }, coupon)).toBe("tự động · theo danh mục");
  });

  it("takes a pickup day and a slot start HH:mm", () => {
    expect(readPickup("2027-01-04", "08:30")).toEqual({ requestedDate: "2027-01-04", slotStart: "08:30" });
    expect(readPickup("2027-01-04", "8:30")).toBeNull();
    expect(readPickup("", "08:30")).toBeNull();
  });
});

describe("simulate inputs", () => {
  it("takes a Vietnamese phone, spaces allowed", () => {
    expect(readPhone("090 123 4567")).toBe("0901234567");
    expect(readPhone("12345")).toBeNull();
  });

  it("takes an optional coupon code of the server's format", () => {
    expect(readCoupon("  ")).toEqual({ code: null, error: null });
    expect(readCoupon(" first10 ")).toEqual({ code: "first10", error: null });
    expect(readCoupon("mã giảm").error).toBe("Mã chỉ gồm chữ, số, dấu - hoặc _, dài 3 đến 64 ký tự.");
  });
});
