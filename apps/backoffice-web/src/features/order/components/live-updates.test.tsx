import { act, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../../../lib/scope";
import { json } from "../../../test/fake-api";
import { aBranch, renderAdmin } from "../../branch/test/render-admin";
import { aBoardItem } from "../test/orders";

/** EventSource the test drives: open, fail, emit. */
class FakeSource {
  static last: FakeSource | undefined;
  readyState = 0;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private listeners = new Map<string, ((e: MessageEvent) => void)[]>();
  constructor(readonly url: string) {
    FakeSource.last = this;
  }
  addEventListener(type: string, fn: (e: MessageEvent) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  close() {
    this.readyState = 2;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  fail() {
    this.readyState = 0;
    this.onerror?.();
  }
  emit(type: string, id: string, data: unknown) {
    for (const fn of this.listeners.get(type) ?? []) fn(new MessageEvent(type, { data: JSON.stringify(data), lastEventId: id }));
  }
}

const staff: Me = {
  userId: "u-s",
  email: "minh@hayi.vn",
  displayName: "Trần Minh",
  mfaEnrolled: true,
  storeRoles: [],
  storePermissions: [],
  branches: [{ branchId: "b-q1", roles: ["STAFF"], permissions: ["BRANCH_VIEW", "ORDER_VIEW"] }],
};

beforeEach(() => {
  vi.stubGlobal("EventSource", FakeSource);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Live board (API 15 §4, FE #107)", () => {
  it("reloads the board when another counter changes an Order, and shows it is live", async () => {
    let status: "PENDING" | "CONFIRMED" = "PENDING";
    renderAdmin(
      "/branches/b-q1/orders",
      {
        "GET /branches": () => json({ items: [aBranch({ branchId: "b-q1", name: "Quận 1 · Lê Lợi" })] }),
        "GET /branches/b-q1/orders": () => json({ items: [aBoardItem({ status })], page: { number: 0, size: 50, totalItems: 1, totalPages: 1 } }),
      },
      staff,
    );
    const row = await screen.findByRole("row", { name: /HY261204K7Q2M/ });
    expect(within(row).getByText("Chờ xác nhận")).toBeInTheDocument();
    expect(FakeSource.last!.url).toBe("/api/backoffice/v1/branches/b-q1/events");

    act(() => FakeSource.last!.open());
    expect(screen.getByText("Trực tiếp")).toBeInTheDocument();

    status = "CONFIRMED";
    act(() => FakeSource.last!.emit("order.changed", "01J1", { orderId: "o-1", status: "CONFIRMED", version: 2 }));
    expect(await within(await screen.findByRole("row", { name: /HY261204K7Q2M/ })).findByText("Đã xác nhận")).toBeInTheDocument();
  });

  it("reloads the board when a payment changes (payment.changed, FE #125)", async () => {
    let payment = { method: "MANUAL_QR_TRANSFER" as const, settlementStatus: "UNPAID" as const, workflowState: "PENDING_VERIFICATION", eligibleForConfirmation: false, ineligibleReasons: ["PAYMENT_PENDING_VERIFICATION"] };
    renderAdmin(
      "/branches/b-q1/orders",
      {
        "GET /branches": () => json({ items: [aBranch({ branchId: "b-q1", name: "Quận 1 · Lê Lợi" })] }),
        "GET /branches/b-q1/orders": () => json({ items: [aBoardItem({ payment })], page: { number: 0, size: 50, totalItems: 1, totalPages: 1 } }),
      },
      staff,
    );
    const row = await screen.findByRole("row", { name: /HY261204K7Q2M/ });
    expect(within(row).getByText("Chờ kiểm tra chuyển khoản")).toBeInTheDocument();

    act(() => FakeSource.last!.open());
    payment = { ...payment, settlementStatus: "PAID" as never, eligibleForConfirmation: true, ineligibleReasons: [] };
    act(() =>
      FakeSource.last!.emit("payment.changed", "01J2", { orderId: "o-1", paymentId: "p-1", settlementStatus: "PAID", workflowState: "NONE", version: 4 }),
    );
    expect(await within(await screen.findByRole("row", { name: /HY261204K7Q2M/ })).findByText("Đủ trả trước")).toBeInTheDocument();
  });

  it("says it falls back to polling while the stream is down", async () => {
    renderAdmin(
      "/branches/b-q1/orders",
      {
        "GET /branches": () => json({ items: [aBranch({ branchId: "b-q1", name: "Quận 1 · Lê Lợi" })] }),
        "GET /branches/b-q1/orders": () => json({ items: [aBoardItem()], page: { number: 0, size: 50, totalItems: 1, totalPages: 1 } }),
      },
      staff,
    );
    await screen.findByRole("row", { name: /HY261204K7Q2M/ });
    act(() => FakeSource.last!.fail());
    expect(screen.getByText("Tự tải lại mỗi 20 giây")).toBeInTheDocument();
    act(() => FakeSource.last!.open());
    expect(screen.getByText("Trực tiếp")).toBeInTheDocument();
  });
});
