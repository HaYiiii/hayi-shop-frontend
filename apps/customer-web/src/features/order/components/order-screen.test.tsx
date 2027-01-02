import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CustomerProviders } from "../../../lib/customer-api";
import { PublicApiProvider } from "../../../lib/public-query";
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
      <PublicApiProvider>
        <OrderScreen orderId="o-1" placed={placed} />
      </PublicApiProvider>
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
    expect(within(screen.getByRole("region", { name: "Giờ lấy (đã huỷ)" })).getByText("Đã huỷ")).toBeInTheDocument();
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

describe("Order screen, refunds (D3k screen 7e, FE #148, API 05 §1)", () => {
  const paidQr = (overrides: Partial<CustomerPayment> = {}): CustomerPayment =>
    aPayment({
      paidAmount: 115000,
      verifiedNetPaidAmount: 115000,
      outstandingAmount: 0,
      payableAmount: 115000,
      requiredPrepaymentAmount: 115000,
      settlementStatus: "PAID",
      transactions: [{ transactionId: "t-1", transactionCode: "HYPAY1", method: "MANUAL_QR_TRANSFER", amount: 115000, status: "SUCCEEDED", customerReportedAt: null, verifiedAt: "2026-12-02T05:09:00Z", expiresAt: null }],
      ...overrides,
    });
  const aRefund = (overrides: Partial<CustomerPayment["refunds"][number]> = {}): CustomerPayment["refunds"][number] => ({
    refundId: "r-1",
    refundCode: "HYRF7M2Q4K",
    amount: 115000,
    status: "REQUESTED",
    method: "MANUAL_BANK_TRANSFER",
    createdAt: "2026-12-02T05:30:00Z",
    completedAt: null,
    ...overrides,
  });
  const cancelledQrOrder = anOrder({
    status: "CANCELLED",
    timeline: [
      { status: "PENDING", at: "2026-12-02T05:01:00Z" },
      { status: "CANCELLED", at: "2026-12-02T05:30:00Z" },
    ],
    payment: { paymentId: "p-1", method: "MANUAL_QR_TRANSFER", settlementStatus: "CANCELLED", workflowState: "NONE", payableAmount: 115000, paidAmount: 115000, refundedAmount: 0, outstandingAmount: 0 },
  });
  function serveBoth(order: () => OrderDetail, payment: () => CustomerPayment) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: Request) => {
        const path = new URL(input.url).pathname;
        if (path === "/api/customer/v1/auth/me") return Response.json(me);
        if (path === "/api/customer/v1/orders/o-1") return Response.json(order());
        if (path === "/api/customer/v1/orders/o-1/payment") return Response.json(payment());
        if (path === "/api/public/v1/branches/b-q1") return Response.json({ branchId: "b-q1", name: "Quận 1 · Lê Lợi", phone: "02838220000" });
        return Response.json({ status: 404, code: "NOT_FOUND" }, { status: 404 });
      }),
    );
  }

  it("a cancelled paid order: the pickup time is struck, what was paid, and the refund the shop is looking at", async () => {
    serveBoth(() => cancelledQrOrder, () => paidQr({ settlementStatus: "CANCELLED", refunds: [aRefund()] }));
    renderOrder();
    const pickup = within(await screen.findByRole("region", { name: "Giờ lấy (đã huỷ)" }));
    expect(pickup.getByText("Đã huỷ")).toBeInTheDocument();
    const pay = within(await screen.findByRole("region", { name: "Thanh toán" }));
    expect(pay.getByText("Đã nhận đủ")).toBeInTheDocument();
    expect(pay.getByText("Bạn đã trả (QR)").nextElementSibling).toHaveTextContent(/^115\.000\s₫$/);
    expect(pay.getByText("Đã hoàn lại").nextElementSibling).toHaveTextContent(/^0\s₫$/);
    expect(await pay.findByText("Đơn đã huỷ. Tiệm đang hoàn lại tiền, xem mục Hoàn tiền.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /Chuyển khoản QR/ })).not.toBeInTheDocument();

    const refund = within(screen.getByRole("region", { name: "Hoàn tiền" }));
    expect(refund.getByText("Chờ tiệm xem")).toBeInTheDocument();
    expect(refund.getByText("Số tiền hoàn").nextElementSibling).toHaveTextContent(/^115\.000\s₫$/);
    expect(refund.getByText("Cách hoàn").nextElementSibling).toHaveTextContent("Chuyển khoản lại");
    expect(
      refund.getByText("Đơn đã huỷ lúc 12:30 hôm nay. Tiệm đang xem yêu cầu hoàn tiền; số tiền có thể thay đổi theo chính sách hoàn tiền của tiệm."),
    ).toBeInTheDocument();
  });

  it.each([
    ["APPROVED", "Đang hoàn tiền", "Tiệm đã duyệt và đang chuyển tiền lại cho bạn."],
    ["PROCESSING", "Đang hoàn tiền", "Tiệm đã duyệt và đang chuyển tiền lại cho bạn."],
  ] as const)("%s: %s", async (status, label, note) => {
    serveBoth(() => cancelledQrOrder, () => paidQr({ settlementStatus: "CANCELLED", refunds: [aRefund({ status })] }));
    renderOrder();
    const refund = within(await screen.findByRole("region", { name: "Hoàn tiền" }));
    expect(refund.getByText(label)).toBeInTheDocument();
    expect(refund.getByText(note)).toBeInTheDocument();
  });

  it("completed: when the money went back, and the payment shows the refunded amount", async () => {
    serveBoth(
      () => ({ ...cancelledQrOrder, payment: { ...cancelledQrOrder.payment, refundedAmount: 115000, settlementStatus: "REFUNDED" } }),
      () => paidQr({ settlementStatus: "REFUNDED", refundedAmount: 115000, verifiedNetPaidAmount: 0, refunds: [aRefund({ status: "COMPLETED", completedAt: "2026-12-02T06:05:00Z" })] }),
    );
    renderOrder();
    const refund = within(await screen.findByRole("region", { name: "Hoàn tiền" }));
    expect(refund.getByText("Đã hoàn tiền")).toBeInTheDocument();
    expect(refund.getByText("Tiệm đã hoàn tiền lúc 13:05 hôm nay. Tiền về tài khoản tuỳ ngân hàng của bạn.")).toBeInTheDocument();
    const pay = within(screen.getByRole("region", { name: "Thanh toán" }));
    expect(await pay.findByText("Đơn đã huỷ. Tiệm đã hoàn lại toàn bộ tiền bạn đã trả.")).toBeInTheDocument();
    expect(pay.getByText("Đã hoàn lại").nextElementSibling).toHaveTextContent(/^115\.000\s₫$/);
  });

  it("failed: the shop will call, and the customer can call the shop", async () => {
    serveBoth(() => cancelledQrOrder, () => paidQr({ settlementStatus: "CANCELLED", refunds: [aRefund({ status: "FAILED" })] }));
    renderOrder();
    const refund = within(await screen.findByRole("region", { name: "Hoàn tiền" }));
    expect(refund.getByText("Tiệm chưa hoàn được")).toBeInTheDocument();
    expect(refund.getByText("Tiệm chưa chuyển được tiền và sẽ liên hệ bạn. Bạn cũng có thể gọi tiệm.")).toBeInTheDocument();
    expect(await refund.findByRole("link", { name: "Gọi tiệm Quận 1 · Lê Lợi" })).toHaveAttribute("href", "tel:02838220000");
  });

  it("a cancelled request says the shop will not refund it", async () => {
    serveBoth(() => cancelledQrOrder, () => paidQr({ settlementStatus: "CANCELLED", refunds: [aRefund({ status: "CANCELLED" })] }));
    renderOrder();
    const refund = within(await screen.findByRole("region", { name: "Hoàn tiền" }));
    expect(refund.getByText("Không hoàn")).toBeInTheDocument();
    expect(refund.getByText("Tiệm đã huỷ yêu cầu hoàn tiền này. Gọi tiệm nếu bạn cần hỏi thêm.")).toBeInTheDocument();
  });

  it("a part refunded in cash on an order that goes on, paid at the counter", async () => {
    const order = anOrder({
      status: "CONFIRMED",
      payment: { paymentId: "p-1", method: "PAY_AT_STORE", settlementStatus: "PARTIALLY_REFUNDED", workflowState: "NONE", payableAmount: 110000, paidAmount: 110000, refundedAmount: 20000, outstandingAmount: 0 },
    });
    serveBoth(
      () => order,
      () =>
        aPayment({
          method: "PAY_AT_STORE",
          prepaymentRequirement: "NOT_REQUIRED",
          requiredPrepaymentAmount: 0,
          paymentDueAt: null,
          paidAmount: 110000,
          refundedAmount: 20000,
          verifiedNetPaidAmount: 90000,
          outstandingAmount: 0,
          settlementStatus: "PARTIALLY_REFUNDED",
          refunds: [aRefund({ amount: 20000, method: "CASH", status: "COMPLETED", completedAt: "2026-12-02T06:05:00Z" })],
        }),
    );
    renderOrder();
    const refund = within(await screen.findByRole("region", { name: "Hoàn tiền" }));
    expect(refund.getByText("Số tiền hoàn").nextElementSibling).toHaveTextContent(/^20\.000\s₫$/);
    expect(refund.getByText("Cách hoàn").nextElementSibling).toHaveTextContent("Tiền mặt tại quầy");
    expect(refund.getByText("Tiệm đã hoàn tiền mặt lúc 13:05 hôm nay.")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Lấy lúc" })).getByText("Đã xác nhận")).toBeInTheDocument();
    const pay = within(screen.getByRole("region", { name: "Thanh toán" }));
    expect(pay.getByText("Bạn đã trả").nextElementSibling).toHaveTextContent(/^110\.000\s₫$/);
    expect(pay.getByText("Đã hoàn lại").nextElementSibling).toHaveTextContent(/^20\.000\s₫$/);
    // Decision BL1: the refund does not make the customer owe again; the API says 0.
    expect(pay.getByText("Tiệm đã hoàn lại cho bạn một phần. Không cần trả thêm khi lấy nước.")).toBeInTheDocument();
    expect(screen.queryByText("Cần trả khi lấy")).not.toBeInTheDocument();
  });

  it("follows the refund live on payment.changed", async () => {
    vi.stubGlobal("EventSource", FakeEventSource);
    let refunds = [aRefund()];
    serveBoth(() => cancelledQrOrder, () => paidQr({ settlementStatus: "CANCELLED", refunds }));
    renderOrder();
    expect(await within(await screen.findByRole("region", { name: "Hoàn tiền" })).findByText("Chờ tiệm xem")).toBeInTheDocument();

    act(() => FakeEventSource.last!.open());
    refunds = [aRefund({ status: "PROCESSING" })];
    act(() => FakeEventSource.last!.emit("payment.changed", "01J2", { orderId: "o-1", paymentId: "p-1", settlementStatus: "CANCELLED", workflowState: "NONE", version: 5 }));
    expect(await within(screen.getByRole("region", { name: "Hoàn tiền" })).findByText("Đang hoàn tiền")).toBeInTheDocument();
  });

  describe("review round 1 (#169): the payment card never states an amount still to pay after a refund", () => {
    it("a QR order refunded in full that goes on is not shown as cancelled", async () => {
      const order = anOrder({
        status: "CONFIRMED",
        payment: { paymentId: "p-1", method: "MANUAL_QR_TRANSFER", settlementStatus: "REFUNDED", workflowState: "NONE", payableAmount: 115000, paidAmount: 115000, refundedAmount: 115000, outstandingAmount: 0 },
      });
      serveBoth(() => order, () => paidQr({ settlementStatus: "REFUNDED", refundedAmount: 115000, verifiedNetPaidAmount: 0, refunds: [aRefund({ status: "COMPLETED", completedAt: "2026-12-02T05:40:00Z" })] }));
      renderOrder();
      const pay = within(await screen.findByRole("region", { name: "Thanh toán" }));
      expect(pay.getByText("Đã hoàn lại").nextElementSibling).toHaveTextContent(/^115\.000\s₫$/);
      expect(pay.queryByText(/Đơn đã huỷ/)).not.toBeInTheDocument();
      expect(pay.getByText("Tiệm đã hoàn lại toàn bộ tiền bạn đã trả. Không cần trả thêm khi lấy nước.")).toBeInTheDocument();
      expect(screen.queryByText("Đã huỷ")).not.toBeInTheDocument();
      expect(within(screen.getByRole("region", { name: "Lấy lúc" })).getByText("Đã xác nhận")).toBeInTheDocument();
    });

    it("a deposit order with part of the deposit refunded does not say nothing is left to pay", async () => {
      const order = anOrder({
        status: "CONFIRMED",
        payment: { paymentId: "p-1", method: "MANUAL_QR_TRANSFER", settlementStatus: "PARTIALLY_REFUNDED", workflowState: "NONE", payableAmount: 115000, paidAmount: 55000, refundedAmount: 20000, outstandingAmount: 60000 },
      });
      serveBoth(
        () => order,
        () =>
          paidQr({
            prepaymentRequirement: "PARTIAL_PREPAYMENT_REQUIRED",
            requiredPrepaymentAmount: 55000,
            paidAmount: 55000,
            refundedAmount: 20000,
            verifiedNetPaidAmount: 35000,
            outstandingAmount: 60000,
            settlementStatus: "PARTIALLY_REFUNDED",
            refunds: [aRefund({ amount: 20000, status: "COMPLETED", completedAt: "2026-12-02T05:40:00Z" })],
          }),
      );
      renderOrder();
      const pay = within(await screen.findByRole("region", { name: "Thanh toán" }));
      expect(pay.getByText("Đã nhận tiền cọc")).toBeInTheDocument();
      expect(pay.getByText("Bạn đã trả (QR)").nextElementSibling).toHaveTextContent(/^55\.000\s₫$/);
      expect(pay.getByText("Còn phải trả khi lấy").nextElementSibling).toHaveTextContent(/^60\.000\s₫$/);
      expect(pay.getByText("Tiệm đã hoàn lại cho bạn một phần.")).toBeInTheDocument();
      expect(screen.queryByText(/Không cần trả thêm/)).not.toBeInTheDocument();
      expect(screen.queryByText(/tiệm báo tại quầy/)).not.toBeInTheDocument();
    });

    it("a cancelled order whose refund the shop cancelled does not promise the money back", async () => {
      serveBoth(() => cancelledQrOrder, () => paidQr({ settlementStatus: "CANCELLED", refunds: [aRefund({ status: "CANCELLED" })] }));
      renderOrder();
      const pay = within(await screen.findByRole("region", { name: "Thanh toán" }));
      expect(await pay.findByText("Đơn đã huỷ. Gọi tiệm nếu bạn cần hỏi về số tiền chưa hoàn.")).toBeInTheDocument();
    });

    it("names the day of a refund done on another day", async () => {
      serveBoth(
        () => ({ ...cancelledQrOrder, payment: { ...cancelledQrOrder.payment, refundedAmount: 115000, settlementStatus: "REFUNDED" } }),
        () => paidQr({ settlementStatus: "REFUNDED", refundedAmount: 115000, verifiedNetPaidAmount: 0, refunds: [aRefund({ status: "COMPLETED", completedAt: "2026-12-01T06:05:00Z" })] }),
      );
      renderOrder();
      const refund = within(await screen.findByRole("region", { name: "Hoàn tiền" }));
      expect(refund.getByText("Tiệm đã hoàn tiền lúc 13:05 ngày 01/12. Tiền về tài khoản tuỳ ngân hàng của bạn.")).toBeInTheDocument();
    });

    it("a completed order with a refund says nothing about paying at pickup", async () => {
      const order = anOrder({
        status: "COMPLETED",
        payment: { paymentId: "p-1", method: "MANUAL_QR_TRANSFER", settlementStatus: "PARTIALLY_REFUNDED", workflowState: "NONE", payableAmount: 115000, paidAmount: 115000, refundedAmount: 15000, outstandingAmount: 0 },
      });
      serveBoth(() => order, () => paidQr({ settlementStatus: "PARTIALLY_REFUNDED", refundedAmount: 15000, verifiedNetPaidAmount: 100000, refunds: [aRefund({ amount: 15000, status: "COMPLETED", completedAt: "2026-12-02T05:40:00Z" })] }));
      renderOrder();
      const pay = within(await screen.findByRole("region", { name: "Thanh toán" }));
      expect(pay.getByText("Tiệm đã hoàn lại cho bạn một phần.")).toBeInTheDocument();
      expect(pay.queryByText(/khi lấy/)).not.toBeInTheDocument();
    });

    it("a cancelled paid order says nothing about its refund until the Payment has loaded", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: Request) => {
          const path = new URL(input.url).pathname;
          if (path === "/api/customer/v1/auth/me") return Response.json(me);
          if (path === "/api/customer/v1/orders/o-1") return Response.json(cancelledQrOrder);
          return Response.json({ status: 503, code: "SERVICE_UNAVAILABLE" }, { status: 503 });
        }),
      );
      renderOrder();
      const pay = within(await screen.findByRole("region", { name: "Thanh toán" }));
      expect(pay.getByText("Bạn đã trả (QR)").nextElementSibling).toHaveTextContent(/^115\.000\s₫$/);
      expect(pay.queryByText(/Gọi tiệm|Đơn đã huỷ\./)).not.toBeInTheDocument();
    });

    it("a cancelled paid order whose Payment has no refund yet (loaded before the cancel) says nothing about it", async () => {
      serveBoth(() => cancelledQrOrder, () => paidQr({ settlementStatus: "PAID", refunds: [] }));
      renderOrder();
      const pay = within(await screen.findByRole("region", { name: "Thanh toán" }));
      const paymentLoaded = () =>
        vi.mocked(fetch).mock.calls.some(([input]) => new URL((input as Request).url).pathname === "/api/customer/v1/orders/o-1/payment");
      await waitFor(() => expect(paymentLoaded()).toBe(true));
      await act(async () => {});
      expect(pay.getByText("Bạn đã trả (QR)")).toBeInTheDocument();
      expect(pay.queryByText(/Gọi tiệm|Đơn đã huỷ\./)).not.toBeInTheDocument();
    });

    it("the cancel dialog names what was paid, not paid less refunded, and never says nothing was paid when it was", async () => {
      const partRefunded = anOrder({
        allowedActions: ["CANCEL"],
        payment: { paymentId: "p-1", method: "MANUAL_QR_TRANSFER", settlementStatus: "PARTIALLY_REFUNDED", workflowState: "NONE", payableAmount: 115000, paidAmount: 115000, refundedAmount: 20000, outstandingAmount: 0 },
      });
      serveBoth(() => partRefunded, () => paidQr({ settlementStatus: "PARTIALLY_REFUNDED", refundedAmount: 20000, verifiedNetPaidAmount: 95000 }));
      const user = userEvent.setup();
      const { unmount } = renderOrder();
      await user.click(await screen.findByRole("button", { name: "Huỷ đơn" }));
      expect(within(screen.getByRole("dialog")).getByText(/Bạn đã trả 115\.000\s₫:/)).toBeInTheDocument();
      unmount();

      const refundedAtStore = anOrder({
        allowedActions: ["CANCEL"],
        payment: { paymentId: "p-1", method: "PAY_AT_STORE", settlementStatus: "REFUNDED", workflowState: "NONE", payableAmount: 110000, paidAmount: 110000, refundedAmount: 110000, outstandingAmount: 0 },
      });
      serveBoth(() => refundedAtStore, () => paidQr({ method: "PAY_AT_STORE", settlementStatus: "REFUNDED", paidAmount: 110000, refundedAmount: 110000, verifiedNetPaidAmount: 0 }));
      renderOrder();
      await user.click(await screen.findByRole("button", { name: "Huỷ đơn" }));
      const dialog = within(screen.getByRole("dialog"));
      expect(dialog.queryByText(/bạn chưa trả gì/)).not.toBeInTheDocument();
      expect(dialog.queryByText(/hoàn lại tiền/)).not.toBeInTheDocument();
    });

    it("after a self-cancel with the stream down, the Payment reloads and its refund shows", async () => {
      let order = anOrder({
        allowedActions: ["CANCEL"],
        payment: { paymentId: "p-1", method: "MANUAL_QR_TRANSFER", settlementStatus: "PAID", workflowState: "NONE", payableAmount: 115000, paidAmount: 115000, refundedAmount: 0, outstandingAmount: 0 },
      });
      let payment = paidQr();
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: Request) => {
          const path = new URL(input.url).pathname;
          if (path === "/api/customer/v1/auth/me") return Response.json(me);
          if (path === "/api/customer/v1/orders/o-1/cancel") {
            order = { ...cancelledQrOrder, allowedActions: [] };
            payment = paidQr({ settlementStatus: "CANCELLED", refunds: [aRefund()] });
            return Response.json(order);
          }
          if (path === "/api/customer/v1/orders/o-1") return Response.json(order);
          if (path === "/api/customer/v1/orders/o-1/payment") return Response.json(payment);
          return Response.json({ status: 404, code: "NOT_FOUND" }, { status: 404 });
        }),
      );
      const user = userEvent.setup();
      renderOrder();
      await user.click(await screen.findByRole("button", { name: "Huỷ đơn" }));
      const dialog = within(screen.getByRole("dialog"));
      // G6: cancelling a paid order creates a refund of what was paid (FE #147).
      expect(dialog.getByText(/^Khung giờ .* sẽ được nhả cho người khác\. Bạn đã trả 115\.000\s₫: huỷ đơn thì tiệm sẽ xem và hoàn lại tiền cho bạn, theo chính sách hoàn tiền của tiệm\.$/)).toBeInTheDocument();
      await user.click(dialog.getByRole("radio", { name: "Lý do khác" }));
      await user.click(dialog.getByRole("button", { name: "Huỷ đơn" }));
      expect(await within(screen.getByRole("dialog")).findByText("Tiệm sẽ xem và hoàn lại tiền cho bạn. Theo dõi ở mục Hoàn tiền của đơn.")).toBeInTheDocument();

      expect(await within(await screen.findByRole("region", { name: "Hoàn tiền" })).findByText("Chờ tiệm xem")).toBeInTheDocument();
    });
  });
});

describe("Order screen, discounts (D3o 7f, FE #210)", () => {
  it("shows each discount kept on the order, per item and in total, as the server stored them", async () => {
    serve(() =>
      Response.json(
        anOrder({
          items: [
            {
              ...anOrder().items[0]!,
              productDiscountAmount: 10000,
              orderDiscountAllocated: 10000,
              netLineTotal: 90000,
            },
          ],
          discounts: [
            { promotionName: "Matcha giảm 5.000 ₫", scope: "PRODUCT", amount: 10000 },
            { promotionName: "Giảm 10% đơn đầu", scope: "ORDER", amount: 10000 },
          ],
          totals: { grossProductSubtotal: 110000, productDiscountTotal: 10000, orderDiscountTotal: 10000, deliveryFee: 0, deliveryDiscountTotal: 0, grandTotal: 90000 },
        }),
      ),
    );
    renderOrder();

    const items = within(await screen.findByRole("region", { name: "Món" }));
    expect(items.getByText(/^Giảm theo món −10\.000\s₫ · phần giảm đơn −10\.000\s₫$/)).toBeInTheDocument();
    expect(items.getByText(/^90\.000\s₫$/)).toBeInTheDocument();
    const money = within(screen.getByRole("region", { name: "Tiền đơn" }));
    expect(money.getByText("Tiền món (2 món)")).toBeInTheDocument();
    expect(money.getByText("Giảm 10% đơn đầu")).toBeInTheDocument();
    expect(money.getAllByText(/^−10\.000\s₫$/)).toHaveLength(2);
    expect(money.getByText(/^90\.000\s₫$/)).toBeInTheDocument();
    expect(money.getByText("Mức giảm được giữ đúng như lúc đặt, kể cả khi khuyến mãi đổi hoặc kết thúc sau đó.")).toBeInTheDocument();
  });

  it("adds nothing to an order without discounts", async () => {
    serve(() => Response.json(anOrder()));
    renderOrder();
    await screen.findByRole("region", { name: "Món" });
    expect(screen.queryByRole("region", { name: "Tiền đơn" })).not.toBeInTheDocument();
  });
});
