import { ApiError } from "@hayi/api-client";
import { describe, expect, it } from "vitest";
import { type OrderDetail, type OrderSummary, historyLine, isActive, orderSteps, placeError, shortStatus, statusText } from "./order-view";

const problem = (status: number, code: string, extra: Record<string, unknown> = {}) => new ApiError({ status, code, ...extra });

describe("Create Order errors (D3h screen 5b, API 03 §3)", () => {
  it("maps each refusal to what the customer can do", () => {
    expect(placeError(problem(422, "SLOT_FULL"))).toEqual({ kind: "SLOT_FULL" });
    expect(placeError(problem(409, "CART_CHANGED"))).toEqual({ kind: "CART_CHANGED" });
    expect(placeError(problem(422, "CHECKOUT_BLOCKED", { issues: [{ code: "SLOT_FULL", severity: "BLOCKING" }] }))).toEqual({
      kind: "CHECKOUT_BLOCKED",
      issues: [{ code: "SLOT_FULL", severity: "BLOCKING" }],
      pricing: null,
    });
    const pricing = { pricingResult: "REQUIRES_ACKNOWLEDGMENT", fingerprint: "f-2" };
    expect(placeError(problem(422, "PRICING_ACK_REQUIRED", { pricing }))).toEqual({ kind: "PRICING_ACK_REQUIRED", pricing });
  });

  it("treats an unavailable service, an in-progress twin or a lost connection as 'try again with the same key'", () => {
    expect(placeError(problem(503, "SERVICE_UNAVAILABLE"))).toEqual({ kind: "RETRY" });
    expect(placeError(problem(409, "IDEMPOTENCY_IN_PROGRESS"))).toEqual({ kind: "RETRY" });
    expect(placeError(new TypeError("Failed to fetch"))).toEqual({ kind: "RETRY" });
  });

  it("keeps anything else as a plain error with its code", () => {
    expect(placeError(problem(429, "RATE_LIMITED"))).toEqual({ kind: "OTHER", code: "RATE_LIMITED" });
  });
});

describe("order status and progress (D3h screen 7b)", () => {
  it("names each status", () => {
    expect(statusText("PENDING")).toEqual({ label: "Chờ tiệm xác nhận", tone: "warning" });
    expect(statusText("CONFIRMED")).toEqual({ label: "Đã xác nhận", tone: "info" });
    expect(statusText("CANCELLED")).toEqual({ label: "Đã huỷ", tone: "danger" });
  });

  it("marks done, current and upcoming steps from the timeline, with Branch times", () => {
    const timeline: OrderDetail["timeline"] = [
      { status: "PENDING", at: "2026-12-02T05:01:00Z" },
      { status: "CONFIRMED", at: "2026-12-02T05:04:00Z" },
    ];
    expect(orderSteps("CONFIRMED", timeline)).toEqual([
      { label: "Đã đặt đơn", state: "done", at: "12:01" },
      { label: "Tiệm đã xác nhận", state: "done", at: "12:04" },
      { label: "Đang pha", state: "now", at: null },
      { label: "Sẵn sàng lấy", state: "todo", at: null },
      { label: "Đã nhận nước", state: "todo", at: null },
    ]);
    expect(orderSteps("PENDING", timeline.slice(0, 1)).map((s) => s.state)).toEqual(["done", "now", "todo", "todo", "todo"]);
    expect(orderSteps("COMPLETED", timeline).map((s) => s.state)).toEqual(["done", "done", "done", "done", "done"]);
  });
});

describe("order history lines (D3h screen 9b, FE #94)", () => {
  const now = new Date("2026-12-02T03:00:00Z");
  const summary = (overrides: Partial<OrderSummary> = {}): OrderSummary => ({
    orderId: "o-1",
    orderCode: "HY261202K7Q2M",
    branchName: "Quận 1 · Lê Lợi",
    status: "PENDING",
    requestedDate: "2026-12-02",
    slotStart: "15:00",
    grandTotal: 115000,
    itemCount: 2,
    paymentSettlementStatus: "UNPAID",
    ...overrides,
  });

  it("sorts orders into active and past", () => {
    expect(isActive("PENDING")).toBe(true);
    expect(isActive("READY")).toBe(true);
    expect(isActive("COMPLETED")).toBe(false);
    expect(isActive("CANCELLED")).toBe(false);
  });

  it("says when to pick up an active order, and when a past one was for", () => {
    expect(historyLine(summary(), now)).toBe("Lấy 15:00 hôm nay · Quận 1 · Lê Lợi · 2 món");
    expect(historyLine(summary({ requestedDate: "2026-12-03", slotStart: "09:00", itemCount: 1 }), now)).toBe("Lấy 09:00 mai 03/12 · Quận 1 · Lê Lợi · 1 món");
    expect(historyLine(summary({ status: "COMPLETED", requestedDate: "2026-11-28" }), now)).toBe("28/11 · Quận 1 · Lê Lợi · 2 món");
  });

  it("has short badge words for the list", () => {
    expect(shortStatus("PENDING")).toBe("Chờ xác nhận");
    expect(shortStatus("COMPLETED")).toBe("Đã nhận");
  });
});
