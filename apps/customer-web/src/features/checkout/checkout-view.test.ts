import { describe, expect, it } from "vitest";
import {
  type CheckoutPreview,
  type PickupSlots,
  checkoutNotes,
  couponNote,
  dayLabel,
  discountRows,
  firstOpenSlot,
  hasDiscount,
  savedTotal,
  totalRise,
} from "./checkout-view";

const slots = (days: PickupSlots["days"]): PickupSlots => ({ branchId: "b-q1", fulfillmentType: "PICKUP", timezone: "Asia/Ho_Chi_Minh", asapAvailable: false, days });

const preview = (overrides: Partial<CheckoutPreview> = {}): CheckoutPreview => ({
  pricingResult: "VALID",
  fingerprint: "f-1",
  cartVersion: 3,
  lines: [],
  appliedPromotions: [],
  coupon: null,
  totals: { grossProductSubtotal: 110000, productDiscountTotal: 0, orderDiscountTotal: 0, deliveryFee: 0, deliveryDiscountTotal: 0, grandTotal: 110000 },
  fulfillment: { status: "OK", requestedDate: "2026-12-01", slotStart: "15:00", slotEnd: "15:30" },
  recipient: { name: "Ngọc Hà", phone: "0901234567" },
  payment: { method: "PAY_AT_STORE", prepaymentRequirement: "NOT_REQUIRED", requiredPrepaymentAmount: 0 },
  availablePaymentMethods: [{ method: "PAY_AT_STORE", prepaymentRequirement: "NOT_REQUIRED", requiredPrepaymentAmount: 0 }],
  issues: [],
  ...overrides,
});

const line = (cartItemId: string, overrides: Partial<CheckoutPreview["lines"][number]> = {}): CheckoutPreview["lines"][number] => ({
  cartItemId,
  quantity: 1,
  unitPrice: 70000,
  previousUnitPrice: 65000,
  priceChange: "UNCHANGED",
  grossLineTotal: 70000,
  productDiscountAmount: 0,
  orderDiscountAllocated: 0,
  netLineTotal: 70000,
  issues: [],
  ...overrides,
});

/** formatVnd separates the amount and ₫ with a no-break space. */
const plain = (text: string) => text.replace(/\u00a0/g, " ");

const names = new Map([
  ["ci-1", { productName: "Matcha latte nóng", variantName: "M", options: [{ optionItemId: "i-oat", name: "Sữa yến mạch" }] }],
  ["ci-2", { productName: "Oat latte", variantName: "L", options: [] }],
]);

describe("pickup day labels (D3a screen 5)", () => {
  const now = new Date("2026-12-01T03:00:00Z"); // Tuesday 1/12 in Branch time
  it("says Hôm nay, Mai dd/MM, then the weekday", () => {
    expect(dayLabel("2026-12-01", now)).toBe("Hôm nay");
    expect(dayLabel("2026-12-02", now)).toBe("Mai 02/12");
    expect(dayLabel("2026-12-05", now)).toBe("T7 05/12");
    expect(dayLabel("2026-12-06", now)).toBe("CN 06/12");
    expect(dayLabel("2026-12-07", now)).toBe("T2 07/12");
  });
});

describe("first open slot", () => {
  it("picks the first slot that can still be booked, skipping closed days and full or past slots", () => {
    const days = slots([
      { date: "2026-12-01", isOpen: true, slots: [{ slotStart: "08:00", slotEnd: "08:30", status: "CUTOFF_PASSED" }, { slotStart: "15:00", slotEnd: "15:30", status: "FULL" }] },
      { date: "2026-12-02", isOpen: false, slots: [] },
      { date: "2026-12-03", isOpen: true, slots: [{ slotStart: "09:00", slotEnd: "09:30", status: "NEARLY_FULL" }] },
    ]);
    expect(firstOpenSlot(days)).toEqual({ date: "2026-12-03", slotStart: "09:00" });
    expect(firstOpenSlot(slots([]))).toBeNull();
  });
});

describe("checkout notes from the preview (API 03 §2, Decision AZ)", () => {
  it("lists price increases to agree to, with the item name and both prices", () => {
    const notes = checkoutNotes(
      preview({
        pricingResult: "REQUIRES_ACKNOWLEDGMENT",
        lines: [line("ci-1", { priceChange: "INCREASED", issues: [{ code: "PRICE_INCREASED", severity: "ACK_REQUIRED", cartItemId: "ci-1" }] })],
        issues: [{ code: "PRICE_INCREASED", severity: "ACK_REQUIRED", cartItemId: "ci-1" }],
      }),
      names,
    );
    expect(notes.acknowledge.map(plain)).toEqual(["Giá Matcha latte nóng tăng từ 65.000 ₫ lên 70.000 ₫ kể từ lúc bạn thêm vào giỏ."]);
    expect(notes.blocking).toEqual([]);
  });

  it("says why the order is blocked: per item (with its name) and for the pickup time, payment or empty cart", () => {
    const notes = checkoutNotes(
      preview({
        pricingResult: "BLOCKED",
        lines: [line("ci-2", { unitPrice: null, grossLineTotal: null, issues: [{ code: "VARIANT_SOLD_OUT", severity: "BLOCKING", cartItemId: "ci-2" }] })],
        issues: [
          { code: "VARIANT_SOLD_OUT", severity: "BLOCKING", cartItemId: "ci-2" },
          { code: "SLOT_FULL", severity: "BLOCKING" },
          { code: "PAYMENT_METHOD_NOT_AVAILABLE", severity: "BLOCKING" },
        ],
      }),
      names,
    );
    expect(notes.blocking).toEqual([
      { text: "Oat latte: Size L đang tạm hết.", fixInCart: true },
      { text: "Khung giờ này đã đầy. Bạn chọn giờ khác nhé.", fixInCart: false },
      { text: "Cách thanh toán này chưa dùng được. Bạn chọn cách khác nhé.", fixInCart: false },
    ]);
  });

  it("mentions price drops as information only", () => {
    const notes = checkoutNotes(
      preview({
        lines: [line("ci-1", { unitPrice: 60000, previousUnitPrice: 65000, priceChange: "DECREASED" })],
        issues: [{ code: "PRICE_DECREASED", severity: "INFO", cartItemId: "ci-1" }],
      }),
      names,
    );
    expect(notes.info.map(plain)).toEqual(["Giá Matcha latte nóng giảm từ 65.000 ₫ xuống 60.000 ₫."]);
  });

  it("has a discount row only when there is a discount", () => {
    expect(hasDiscount(preview())).toBe(false);
    expect(hasDiscount(preview({ totals: { ...preview().totals, orderDiscountTotal: 10000 } }))).toBe(true);
  });
});

describe("coupon and discounts (D3o 5d, 5e; Decisions BT2, BU8)", () => {
  const applied = preview({
    coupon: { code: "HAYI10", status: "APPLIED", reason: null },
    appliedPromotions: [
      { promotionId: "pr-auto", name: "Matcha latte giảm 5.000 ₫", scope: "PRODUCT", amount: 10000, viaCoupon: false },
      { promotionId: "pr-1", name: "Giảm 10% đơn đầu", scope: "ORDER", amount: 12000, viaCoupon: true },
    ],
    totals: { grossProductSubtotal: 130000, productDiscountTotal: 10000, orderDiscountTotal: 12000, deliveryFee: 0, deliveryDiscountTotal: 0, grandTotal: 108000 },
  });

  it("lists each promotion with where it came from, and what the customer saves", () => {
    expect(discountRows(applied).map((r) => ({ ...r, amount: r.amount }))).toEqual([
      { key: "pr-auto", name: "Matcha latte giảm 5.000 ₫", source: "tự động", amount: 10000 },
      { key: "pr-1", name: "Giảm 10% đơn đầu", source: "mã HAYI10", amount: 12000 },
    ]);
    expect(savedTotal(applied)).toBe(22000);
    expect(hasDiscount(applied)).toBe(true);
  });

  it("says why a coupon does not apply, and that the order can still be placed (INFO)", () => {
    const off = (reason: "COUPON_INVALID" | "COUPON_NOT_ELIGIBLE" | "COUPON_USAGE_EXHAUSTED") =>
      couponNote({ code: "HAYI10", status: "NOT_APPLIED", reason });
    expect(off("COUPON_NOT_ELIGIBLE")).toBe("Mã HAYI10 chưa áp được cho đơn này. Bạn vẫn đặt đơn được, không giảm theo mã.");
    expect(off("COUPON_INVALID")).toBe("Mã HAYI10 không đúng hoặc đã ngừng dùng. Kiểm tra lại mã, hoặc đặt đơn không dùng mã.");
    expect(off("COUPON_USAGE_EXHAUSTED")).toBe("Mã HAYI10 đã hết lượt dùng. Bạn vẫn đặt đơn được, không giảm theo mã.");
    expect(couponNote({ code: "HAYI10", status: "APPLIED", reason: null })).toBeNull();
  });

  it("keeps coupon issues out of the general notes: the coupon card says them", () => {
    const lost = preview({
      pricingResult: "REQUIRES_ACKNOWLEDGMENT",
      coupon: { code: "HAYI10", status: "NOT_APPLIED", reason: "COUPON_USAGE_EXHAUSTED" },
      issues: [{ code: "COUPON_USAGE_EXHAUSTED", severity: "ACK_REQUIRED", cartItemId: null }],
    });
    expect(checkoutNotes(lost, names)).toEqual({ acknowledge: [], blocking: [], info: [] });
  });

  it("explains a higher total to agree to: the coupon lost, or any other rise since the total shown (BT2, BU8)", () => {
    const lost = preview({
      pricingResult: "REQUIRES_ACKNOWLEDGMENT",
      coupon: { code: "HAYI10", status: "NOT_APPLIED", reason: "COUPON_USAGE_EXHAUSTED" },
      issues: [{ code: "COUPON_USAGE_EXHAUSTED", severity: "ACK_REQUIRED", cartItemId: null }],
      totals: { ...applied.totals, orderDiscountTotal: 0, grandTotal: 120000 },
    });
    expect(plain(totalRise(lost, 108000)!)).toBe("Mã HAYI10 không còn áp được (mã vừa hết lượt dùng), nên tổng tiền tăng từ 108.000 ₫ lên 120.000 ₫.");
    const risen = preview({ pricingResult: "REQUIRES_ACKNOWLEDGMENT", totals: { ...applied.totals, grandTotal: 115000 } });
    expect(plain(totalRise(risen, 108000)!)).toBe("Tổng tiền tăng từ 108.000 ₫ lên 115.000 ₫ so với lúc bạn xem.");
    // Without the total seen, still something to agree to; nothing when there is nothing to agree to, or a price
    // note already explains it.
    expect(plain(totalRise(risen, null)!)).toBe("Giá đơn vừa thay đổi, tổng mới là 115.000 ₫.");
    expect(totalRise(applied, 108000)).toBeNull();
    const priceUp = preview({ pricingResult: "REQUIRES_ACKNOWLEDGMENT", issues: [{ code: "PRICE_INCREASED", severity: "ACK_REQUIRED", cartItemId: "ci-1" }] });
    expect(totalRise(priceUp, 100000)).toBeNull();
  });
});
