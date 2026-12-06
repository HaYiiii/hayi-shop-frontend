import { describe, expect, it } from "vitest";
import { groupBySlot, groupByStatus, isMaskedPhone, paymentLabel, slotCountdown, slotLabel } from "./order-board";
import { aBoardItem } from "./test/orders";

describe("Order Board helpers", () => {
  it("groups the page per slot in the server's order, ASAP orders on their own", () => {
    const groups = groupBySlot([
      aBoardItem({ orderId: "a", slotStart: "14:30" }),
      aBoardItem({ orderId: "b", slotStart: "14:30" }),
      aBoardItem({ orderId: "c", slotStart: "15:00", slotEnd: "15:15" }),
      aBoardItem({ orderId: "d", slotStart: null, slotEnd: null }),
    ]);
    expect(groups.map((g) => [slotLabel(g.slotStart, g.slotEnd), g.items.map((i) => i.orderId)])).toEqual([
      ["14:30 – 14:45", ["a", "b"]],
      ["15:00 – 15:15", ["c"]],
      ["Lấy sớm nhất", ["d"]],
    ]);
  });

  it("keeps the four active columns and adds others only when present", () => {
    expect(groupByStatus([aBoardItem({ status: "READY" })]).map((c) => [c.status, c.items.length])).toEqual([
      ["PENDING", 0],
      ["CONFIRMED", 0],
      ["PREPARING", 0],
      ["READY", 1],
    ]);
    expect(groupByStatus([aBoardItem({ status: "CANCELLED" })]).map((c) => c.status)).toContain("CANCELLED");
  });

  it("counts down to the slot and says when it has passed", () => {
    expect(slotCountdown(12).label).toBe("Còn 12 phút");
    expect(slotCountdown(125).label).toBe("Còn 2 giờ 5 phút");
    expect(slotCountdown(-3)).toEqual({ label: "Đã qua giờ hẹn", tone: "danger" });
  });

  it("names the payment by method and settlement", () => {
    expect(paymentLabel("PAY_AT_STORE", "UNPAID").label).toBe("Trả tại quầy · chưa thu");
    expect(paymentLabel("MANUAL_QR_TRANSFER", "PAID").label).toBe("Đã chuyển khoản");
  });

  it("tells a masked phone from a full one", () => {
    expect(isMaskedPhone("090****567")).toBe(true);
    expect(isMaskedPhone("0901234567")).toBe(false);
  });
});
