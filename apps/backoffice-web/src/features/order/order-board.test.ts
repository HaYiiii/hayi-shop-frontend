import { describe, expect, it } from "vitest";
import { failureReason, groupBySlot, groupByStatus, isMaskedPhone, paymentLabel, prepaymentState, slotCountdown, slotLabel } from "./order-board";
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

  it("shows the prepayment before confirm / start-preparing (D3j screen 37, Decision C)", () => {
    const qr = (eligible: boolean, reasons: string[], settlementStatus: "UNPAID" | "PARTIALLY_PAID" | "PAID" = "UNPAID") => ({
      method: "MANUAL_QR_TRANSFER" as const,
      settlementStatus,
      workflowState: "PENDING_VERIFICATION",
      eligibleForConfirmation: eligible,
      ineligibleReasons: reasons,
    });
    expect(prepaymentState(aBoardItem({ payment: qr(false, ["PAYMENT_PENDING_VERIFICATION"]) }))).toEqual({
      label: "Chờ kiểm tra chuyển khoản",
      tone: "info",
      hint: "Kiểm tra khoản chuyển trước khi xác nhận.",
    });
    expect(prepaymentState(aBoardItem({ payment: qr(false, ["PREPAYMENT_NOT_SATISFIED"], "PARTIALLY_PAID") }))).toEqual({
      label: "Chưa đủ trả trước",
      tone: "warning",
      hint: "Cần đủ trả trước để xác nhận.",
    });
    expect(prepaymentState(aBoardItem({ status: "CONFIRMED", payment: qr(false, ["PREPAYMENT_NOT_SATISFIED"]) }))?.hint).toBe(
      "Cần thu đủ trước khi pha.",
    );
    expect(prepaymentState(aBoardItem({ payment: qr(true, [], "PAID") }))).toEqual({ label: "Đủ trả trước", tone: "success", hint: null });
    // Paid at the counter, or past start-preparing: the plain payment badge says enough.
    expect(prepaymentState(aBoardItem())).toBeNull();
    expect(prepaymentState(aBoardItem({ status: "PREPARING", payment: qr(true, [], "PAID") }))).toBeNull();
  });

  it("a partly paid transfer reads 'Trả một phần'", () => {
    expect(paymentLabel("MANUAL_QR_TRANSFER", "PARTIALLY_PAID").label).toBe("Trả một phần");
  });

  it("explains the refusals of S7 by code", () => {
    expect(failureReason("PREPAYMENT_NOT_SATISFIED")).toBe("chưa đủ tiền trả trước");
    expect(failureReason("ORDER_CANCEL_REFUND_REQUIRED")).toBe("đơn đã có tiền được xác minh, cần hoàn tiền trước khi huỷ (chưa làm được trên hệ thống)");
  });

  it("tells a masked phone from a full one", () => {
    expect(isMaskedPhone("090****567")).toBe(true);
    expect(isMaskedPhone("0901234567")).toBe(false);
  });
});
