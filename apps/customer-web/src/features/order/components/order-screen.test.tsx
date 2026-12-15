import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CustomerProviders } from "../../../lib/customer-api";
import { me, signedOutAnswer } from "../../../test/customer-session";
import { FakeEventSource } from "../../../test/fake-event-source";
import type { CustomerPayment } from "../../payment/payment-view";
import { aPayment } from "../../payment/test/payment";
import { anOrder } from "../test/order";
import type { OrderDetail } from "../order-view";
import { OrderScreen } from "./order-screen";
import { OrdersScreen } from "./orders-screen";

function serve(order: () => Response, signedIn = true) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      const url = new URL(input.url);
      if (!signedIn) return signedOutAnswer(url) ?? Response.json({}, { status: 404 });
      if (url.pathname === "/api/customer/v1/auth/me") return Response.json(me);
      if (url.pathname === "/api/customer/v1/orders/o-1") return order();
      return Response.json({ status: 404, code: "NOT_FOUND" }, { status: 404 });
    }),
  );
}

const renderOrder = (placed = false) =>
  render(
    <CustomerProviders>
      <OrderScreen orderId="o-1" placed={placed} />
    </CustomerProviders>,
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-02T05:02:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Order screen, pay at store (D3h screen 7b, FE #93)", () => {
  it("shows the code, status, pickup time, amount to pay at the counter, progress and items", async () => {
    serve(() => Response.json(anOrder()));
    renderOrder(true);

    expect(await screen.findByRole("heading", { level: 1, name: "Đơn HY261202K7Q2M" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Đã đặt đơn. Tiệm sẽ xác nhận trong ít phút.");
    const pickup = within(screen.getByRole("region", { name: "Lấy lúc" }));
    expect(pickup.getByText("Chờ tiệm xác nhận")).toBeInTheDocument();
    expect(pickup.getByText("15:00 – 15:30")).toBeInTheDocument();
    expect(pickup.getByText("Hôm nay · Quận 1 · Lê Lợi")).toBeInTheDocument();
    const pay = within(screen.getByRole("region", { name: "Trả tại quầy" }));
    expect(pay.getByText(/^110\.000\s₫$/)).toBeInTheDocument();
    const steps = within(screen.getByRole("region", { name: "Tiến độ" })).getAllByRole("listitem");
    expect(steps.map((s) => s.textContent)).toEqual(["Đã đặt đơn (xong)12:01", "Tiệm đã xác nhận (đang tới)", "Đang pha", "Sẵn sàng lấy", "Đã nhận nước"]);
    expect(within(screen.getByRole("region", { name: "Món" })).getByText(/2 × Matcha latte đá/)).toHaveTextContent("2 × Matcha latte đá · M · 70%");
  });

  it("drops the 'just placed' note once the shop has confirmed", async () => {
    serve(() => Response.json(anOrder({ status: "CONFIRMED", timeline: [{ status: "PENDING", at: "2026-12-02T05:01:00Z" }, { status: "CONFIRMED", at: "2026-12-02T05:04:00Z" }] })));
    renderOrder(true);
    expect(await screen.findByText("Đã xác nhận")).toBeInTheDocument();
    expect(screen.queryByText("Đã đặt đơn. Tiệm sẽ xác nhận trong ít phút.")).not.toBeInTheDocument();
  });

  it("says when the order is not the customer's (404) and asks a guest to sign in", async () => {
    serve(() => Response.json({ status: 404, code: "ORDER_NOT_FOUND" }, { status: 404, headers: { "Content-Type": "application/problem+json" } }));
    const { unmount } = renderOrder();
    expect(await screen.findByRole("alert")).toHaveTextContent("Không tìm thấy đơn này trong tài khoản của bạn.");
    unmount();

    serve(() => Response.json({}), false);
    renderOrder();
    expect(await screen.findByRole("link", { name: "Đăng nhập" })).toHaveAttribute("href", "/login?next=%2Forders%2Fo-1");
  });
});

describe("Self-cancel (D3h screen 7c, FE #95, API 04 §2)", () => {
  /** The order and its cancel endpoint; the history answers with the order's current status. */
  function serveCancel(cancel: () => Response) {
    let current = anOrder();
    const bodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: Request) => {
        const url = new URL(input.url);
        if (url.pathname === "/api/customer/v1/auth/me") return Response.json(me);
        if (url.pathname === "/api/customer/v1/orders/o-1/cancel") {
          bodies.push(await input.json());
          const answer = cancel();
          if (answer.ok) current = (await answer.clone().json()) as OrderDetail;
          return answer;
        }
        if (url.pathname === "/api/customer/v1/orders/o-1") return Response.json(current);
        if (url.pathname === "/api/customer/v1/orders") {
          return Response.json({
            items: [{ orderId: "o-1", orderCode: current.orderCode, branchName: "Quận 1", status: current.status, requestedDate: "2026-12-02", slotStart: "15:00", grandTotal: 110000, itemCount: 2, paymentSettlementStatus: "UNPAID" }],
            page: { nextCursor: null, limit: 20 },
          });
        }
        return Response.json({ status: 404, code: "NOT_FOUND" }, { status: 404 });
      }),
    );
    return bodies;
  }

  it("cancels with a reason; the order and the history show CANCELLED without a reload", async () => {
    const bodies = serveCancel(() => Response.json(anOrder({ status: "CANCELLED", allowedActions: [], timeline: [{ status: "PENDING", at: "2026-12-02T05:01:00Z" }, { status: "CANCELLED", at: "2026-12-02T05:03:00Z" }] })));
    const user = userEvent.setup();
    render(
      <CustomerProviders>
        <OrderScreen orderId="o-1" />
        <OrdersScreen filter="all" />
      </CustomerProviders>,
    );
    expect(await screen.findByRole("link", { name: /HY261202K7Q2M/ })).toHaveTextContent("Chờ xác nhận");

    const cancel = await screen.findByRole("button", { name: "Huỷ đơn" });
    expect(cancel).toHaveAccessibleDescription("Tự huỷ được đến 14:00 hôm nay.");
    await user.click(cancel);
    const dialog = within(screen.getByRole("dialog", { name: /Huỷ đơn HY261202K7Q2M\?/ }));
    expect(dialog.getByText("Khung giờ 15:00 hôm nay sẽ được nhả cho người khác. Đơn trả tại quầy nên bạn chưa trả gì.")).toBeInTheDocument();
    await user.click(dialog.getByRole("radio", { name: "Lý do khác" }));
    await user.type(dialog.getByRole("textbox", { name: "Ghi thêm (không bắt buộc)" }), "Đặt nhầm chi nhánh");
    await user.click(dialog.getByRole("button", { name: "Huỷ đơn" }));

    expect(await screen.findByRole("heading", { name: "Đã huỷ đơn HY261202K7Q2M" })).toBeInTheDocument();
    expect(bodies).toEqual([{ reasonCode: "OTHER", reasonText: "Đặt nhầm chi nhánh" }]);
    expect(within(screen.getByRole("region", { name: "Lấy lúc" })).getByText("Đã huỷ")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: /HY261202K7Q2M/ })).toHaveTextContent("Đã huỷ");
    expect(screen.getByRole("link", { name: "Về menu" })).toHaveAttribute("href", "/");
  });

  it("says it is too late on 409 ORDER_SELF_CANCEL_NOT_ALLOWED", async () => {
    serveCancel(() => Response.json({ status: 409, code: "ORDER_SELF_CANCEL_NOT_ALLOWED" }, { status: 409, headers: { "Content-Type": "application/problem+json" } }));
    const user = userEvent.setup();
    renderOrder();
    await user.click(await screen.findByRole("button", { name: "Huỷ đơn" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Huỷ đơn" }));
    expect(await screen.findByRole("heading", { name: "Không tự huỷ được nữa" })).toBeInTheDocument();
  });

  it("shows no Huỷ đơn when the server does not allow it", async () => {
    serve(() => Response.json(anOrder({ status: "PREPARING", allowedActions: [], selfCancelDeadline: null })));
    renderOrder();
    await screen.findByRole("heading", { level: 1, name: "Đơn HY261202K7Q2M" });
    expect(screen.queryByRole("button", { name: "Huỷ đơn" })).not.toBeInTheDocument();
  });
});

describe("Order screen, QR transfer (D3j screen 7d, FE #122)", () => {
  const qrOrder = anOrder({
    payment: { paymentId: "p-1", method: "MANUAL_QR_TRANSFER", settlementStatus: "UNPAID", workflowState: "NONE", payableAmount: 110000, paidAmount: 0, refundedAmount: 0, outstandingAmount: 110000 },
  });
  function servePayment(payment: CustomerPayment) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: Request) => {
        const path = new URL(input.url).pathname;
        if (path === "/api/customer/v1/auth/me") return Response.json(me);
        if (path === "/api/customer/v1/orders/o-1") return Response.json(qrOrder);
        if (path === "/api/customer/v1/orders/o-1/payment") return Response.json(payment);
        return Response.json({ status: 404, code: "NOT_FOUND" }, { status: 404 });
      }),
    );
  }

  it("unpaid: what to prepay, the deadline, a way to the QR, and a payment step in the progress", async () => {
    servePayment(aPayment());
    renderOrder();
    const pay = within(await screen.findByRole("region", { name: /Chuyển khoản QR/ }));
    expect(pay.getByText("Chưa thanh toán")).toBeInTheDocument();
    expect(pay.getByText("Cần trả trước").nextElementSibling).toHaveTextContent(/^110\.000\s₫$/);
    expect(pay.getByText("Tiệm đã nhận").nextElementSibling).toHaveTextContent(/^0\s₫$/);
    expect(pay.getByText("Chuyển trước 12:20 để giữ khung giờ. Quá hạn, tiệm sẽ xem lại đơn.")).toBeInTheDocument();
    expect(pay.getByRole("link", { name: "Thanh toán ngay" })).toHaveAttribute("href", "/orders/o-1/pay");
    expect(screen.queryByRole("region", { name: "Trả tại quầy" })).not.toBeInTheDocument();
    const steps = within(screen.getByRole("region", { name: "Tiến độ" })).getAllByRole("listitem");
    expect(steps.map((s) => s.textContent)).toEqual(["Đã đặt đơn (xong)12:01", "Chờ bạn chuyển khoản (đang tới)", "Tiệm đã xác nhận", "Đang pha", "Sẵn sàng lấy", "Đã nhận nước"]);
  });

  it("deposit received: the rest at the counter, no QR to pay", async () => {
    servePayment(
      aPayment({
        prepaymentRequirement: "PARTIAL_PREPAYMENT_REQUIRED",
        requiredPrepaymentAmount: 55000,
        paidAmount: 55000,
        verifiedNetPaidAmount: 55000,
        outstandingAmount: 55000,
        settlementStatus: "PARTIALLY_PAID",
        transactions: [{ transactionId: "t-1", transactionCode: "HYPAY1", method: "MANUAL_QR_TRANSFER", amount: 55000, status: "SUCCEEDED", customerReportedAt: null, verifiedAt: "2026-12-02T05:09:00Z", expiresAt: null }],
      }),
    );
    renderOrder();
    const pay = within(await screen.findByRole("region", { name: /Chuyển khoản QR/ }));
    expect(await pay.findByText("Đã nhận tiền cọc")).toBeInTheDocument();
    expect(pay.getByText("Tiệm đã nhận").nextElementSibling).toHaveTextContent(/^55\.000\s₫$/);
    expect(pay.getByText("Trả tại quầy khi lấy").nextElementSibling).toHaveTextContent(/^55\.000\s₫$/);
    expect(pay.queryByRole("link", { name: "Thanh toán ngay" })).not.toBeInTheDocument();
    const steps = within(screen.getByRole("region", { name: "Tiến độ" })).getAllByRole("listitem");
    expect(steps[1]).toHaveTextContent("Tiệm đã nhận tiền (xong)12:09");
    expect(steps[2]).toHaveTextContent("Tiệm đã xác nhận (đang tới)");
  });
});

describe("Order screen, live (API 15 §4, FE #107)", () => {
  it("shows the shop's change as soon as the stream says the order changed", async () => {
    vi.stubGlobal("EventSource", FakeEventSource);
    let status: OrderDetail["status"] = "PENDING";
    serve(() => Response.json(anOrder({ status })));
    renderOrder();
    const pickup = within(await screen.findByRole("region", { name: "Lấy lúc" }));
    expect(pickup.getByText("Chờ tiệm xác nhận")).toBeInTheDocument();
    expect(FakeEventSource.last!.url).toBe("/api/customer/v1/events");

    act(() => FakeEventSource.last!.open());
    status = "CONFIRMED";
    act(() => FakeEventSource.last!.emit("order.changed", "01J1", { orderId: "o-1", status: "CONFIRMED", version: 2 }));
    expect(await within(screen.getByRole("region", { name: "Lấy lúc" })).findByText("Đã xác nhận")).toBeInTheDocument();
  });
});
