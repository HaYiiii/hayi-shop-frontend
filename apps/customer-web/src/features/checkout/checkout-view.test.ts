import { describe, expect, it } from "vitest";
import { type CheckoutPreview, type PickupSlots, checkoutNotes, dayLabel, firstOpenSlot, hasDiscount } from "./checkout-view";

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
