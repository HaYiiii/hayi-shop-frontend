import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CustomerProviders } from "../../../lib/customer-api";
import { PublicApiProvider } from "../../../lib/public-query";
import { me } from "../../../test/customer-session";
import { FakeEventSource } from "../../../test/fake-event-source";
import { anOrder } from "../../order/test/order";
import type { CustomerPayment, QrTransaction } from "../payment-view";
import { aPayment, aQr } from "../test/payment";
import { PayQrScreen } from "./pay-qr-screen";

const problem = (status: number, code: string) => Response.json({ status, code }, { status, headers: { "Content-Type": "application/problem+json" } });

const qrOrder = anOrder({
  payment: { paymentId: "p-1", method: "MANUAL_QR_TRANSFER", settlementStatus: "UNPAID", workflowState: "NONE", payableAmount: 110000, paidAmount: 0, refundedAmount: 0, outstandingAmount: 110000 },
});

const branch = { branchId: "b-q1", branchCode: "Q1-LELOI", name: "Quận 1 · Lê Lợi", phone: "02812345678" };

/** A signed-in Customer's QR order; `create` answers each `POST …/qr-transactions` (n counts from 1). */
function serve(payment: CustomerPayment = aPayment(), create: (n: number) => Response = () => Response.json(aQr(), { status: 201 })) {
  const keys: (string | null)[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      const path = new URL(input.url).pathname;
      if (path === "/api/customer/v1/auth/me") return Response.json(me);
      if (path === "/api/customer/v1/orders/o-1") return Response.json(qrOrder);
      if (path === "/api/customer/v1/orders/o-1/payment") return Response.json(payment);
      if (path === "/api/customer/v1/orders/o-1/payment/qr-transactions" && input.method === "POST") {
        keys.push(input.headers.get("Idempotency-Key"));
        return create(keys.length);
      }
      if (path === "/api/public/v1/branches/b-q1") return Response.json(branch);
      return Response.json({ status: 404, code: "NOT_FOUND" }, { status: 404 });
    }),
  );
  return keys;
}

const renderPay = () =>
  render(
    <CustomerProviders>
      <PublicApiProvider>
        <PayQrScreen orderId="o-1" />
      </PublicApiProvider>
    </CustomerProviders>,
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-02T05:05:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("QR screen (D3j screen 6b, FE #122, API 05 §2)", () => {
  it("opens the QR with an Idempotency-Key and shows it with the amount, receiver, content and both deadlines", async () => {
    const keys = serve();
    const user = userEvent.setup();
    renderPay();

    expect(await screen.findByRole("heading", { level: 1, name: "Thanh toán đơn HY261202K7Q2M" })).toBeInTheDocument();
    const image = await screen.findByRole("img", { name: /^Mã QR VietQR cho 110\.000\s₫, nội dung HYPAY7K2M9AB$/ });
    // Same-origin path: the Customer's cookies go with it (Decision AU1).
    expect(image).toHaveAttribute("src", "/api/customer/v1/orders/o-1/payment/qr-transactions/t-1/qr.png");
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);

    const timer = screen.getByRole("timer");
    expect(timer).toHaveTextContent("Chuyển trước 12:20 để giữ khung 15:00. Còn 15:00.");
    expect(timer).toHaveTextContent("Mã QR này dùng được đến 12:15.");

    const info = within(screen.getByRole("region", { name: "Thông tin chuyển khoản" }));
    const value = (term: string) => info.getByText(term).nextElementSibling;
    expect(value("Số tiền")).toHaveTextContent(/^110\.000\s₫$/);
    expect(value("Nội dung")).toHaveTextContent("HYPAY7K2M9AB");
    expect(value("Ngân hàng")).toHaveTextContent("Vietcombank");
    expect(value("Số tài khoản")).toHaveTextContent("0123456789");
    expect(value("Chủ tài khoản")).toHaveTextContent("CONG TY HAYI");

    await user.click(info.getByRole("button", { name: "Sao chép nội dung chuyển khoản" }));
    expect(await navigator.clipboard.readText()).toBe("HYPAY7K2M9AB");
    expect(screen.getByRole("status")).toHaveTextContent("Đã sao chép nội dung chuyển khoản.");
    await user.click(info.getByRole("button", { name: "Sao chép số tài khoản" }));
    expect(await navigator.clipboard.readText()).toBe("0123456789");
    expect(screen.getByRole("link", { name: "Về đơn" })).toHaveAttribute("href", "/orders/o-1");
  });

  it("says when the QR runs out and makes a new one with a new key", async () => {
    const fresh: QrTransaction = aQr({ transactionId: "t-2", transactionCode: "HYPAYNEW2", transferContent: "HYPAYNEW2", expiresAt: "2026-12-02T05:30:00Z" });
    const keys = serve(aPayment(), (n) => Response.json(n === 1 ? aQr() : fresh, { status: 201 }));
    const user = userEvent.setup();
    renderPay();
    expect(await screen.findByRole("img", { name: /nội dung HYPAY7K2M9AB$/ })).toBeInTheDocument();

    // 12:15: the QR's own time is up (the screen's clock ticks every second).
    vi.setSystemTime(new Date("2026-12-02T05:15:00Z"));
    const alert = await screen.findByRole("alert", {}, { timeout: 3000 });
    expect(within(alert).getByRole("heading", { name: "Mã QR đã hết hạn" })).toBeInTheDocument();
    expect(alert).toHaveTextContent("Mã HYPAY7K2M9AB hết hạn lúc 12:15 mà bạn chưa báo đã chuyển. Tạo mã mới và chuyển trước 12:20 để giữ khung giờ.");
    const mine = within(screen.getByRole("region", { name: "Đơn của bạn" }));
    expect(mine.getByText("Chuyển trước").nextElementSibling).toHaveTextContent("12:20 · còn 5 phút");
    expect(screen.getByText(/Đã chuyển bằng mã cũ\?/)).toHaveTextContent("Đã chuyển bằng mã cũ? Đừng chuyển lại. Gọi tiệm 02812345678 và đọc mã đơn để được kiểm tra.");

    await user.click(screen.getByRole("button", { name: "Tạo mã QR mới" }));
    expect(await screen.findByRole("img", { name: /nội dung HYPAYNEW2$/ })).toBeInTheDocument();
    expect(keys).toHaveLength(2);
    expect(keys[1]).not.toBe(keys[0]);
  });

  it("past the deadline (409 PAYMENT_TRANSACTION_INVALID_STATE): no new QR, only a call to the shop", async () => {
    serve(aPayment(), () => problem(409, "PAYMENT_TRANSACTION_INVALID_STATE"));
    renderPay();

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByRole("heading", { name: "Đã quá hạn trả trước" })).toBeInTheDocument();
    expect(alert).toHaveTextContent("Tiệm chưa nhận đủ tiền trước 12:20. Tiệm đang xem lại đơn và có thể huỷ nếu không nhận được tiền.");
    const mine = within(screen.getByRole("region", { name: "Đơn của bạn" }));
    expect(mine.getByText("Giờ lấy").nextElementSibling).toHaveTextContent("15:00 – 15:30 hôm nay");
    expect(mine.getByText("Cần trả trước").nextElementSibling).toHaveTextContent(/^110\.000\s₫$/);
    expect(mine.getByText("Tiệm đã nhận").nextElementSibling).toHaveTextContent(/^0\s₫$/);
    expect(await screen.findByRole("link", { name: "Gọi tiệm" })).toHaveAttribute("href", "tel:02812345678");
    expect(screen.queryByRole("button", { name: "Tạo mã QR mới" })).not.toBeInTheDocument();
  });

  it("a transfer the shop did not find: says so, and makes a new QR only when asked", async () => {
    const failed = { transactionId: "t-0", transactionCode: "HYPAYOLD1", method: "MANUAL_QR_TRANSFER" as const, amount: 110000, status: "FAILED" as const, customerReportedAt: "2026-12-02T05:02:00Z", verifiedAt: null, expiresAt: "2026-12-02T05:10:00Z" };
    const keys = serve(aPayment({ transactions: [failed] }));
    const user = userEvent.setup();
    renderPay();

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByRole("heading", { name: "Tiệm chưa thấy khoản chuyển" })).toBeInTheDocument();
    expect(alert).toHaveTextContent("Tiệm không tìm thấy khoản chuyển với nội dung HYPAYOLD1. Kiểm tra lại app ngân hàng, rồi tạo mã mới và chuyển lại.");
    expect(keys).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Tạo mã QR mới" }));
    expect(await screen.findByRole("img", { name: /nội dung HYPAY7K2M9AB$/ })).toBeInTheDocument();
    expect(keys).toHaveLength(1);
  });

  it("nothing left to prepay (409 PAYMENT_ALREADY_SETTLED), or the Branch no longer takes QR (422)", async () => {
    serve(aPayment(), () => problem(409, "PAYMENT_ALREADY_SETTLED"));
    const { unmount } = renderPay();
    expect(await screen.findByRole("heading", { name: "Đơn đã trả trước đủ" })).toBeInTheDocument();
    unmount();

    serve(aPayment(), () => problem(422, "PAYMENT_METHOD_NOT_AVAILABLE"));
    renderPay();
    expect(await screen.findByRole("heading", { name: "Chưa trả được bằng QR" })).toBeInTheDocument();
    expect(screen.getByText("Chi nhánh chưa nhận chuyển khoản qua app. Gọi tiệm hoặc trả tại quầy khi lấy nước.")).toBeInTheDocument();
  });

  it("asks for no QR once a transfer is reported", async () => {
    const reported = { transactionId: "t-1", transactionCode: "HYPAY7K2M9AB", method: "MANUAL_QR_TRANSFER" as const, amount: 110000, status: "CUSTOMER_REPORTED" as const, customerReportedAt: "2026-12-02T05:04:00Z", verifiedAt: null, expiresAt: "2026-12-02T05:15:00Z" };
    const keys = serve(aPayment({ transactions: [reported], workflowState: "PENDING_VERIFICATION" }));
    renderPay();
    expect(await screen.findByRole("heading", { name: "Tiệm đang kiểm tra khoản chuyển" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("link", { name: "Xem đơn" })).toBeInTheDocument());
    expect(keys).toHaveLength(0);
  });

  it("follows the Payment while the QR is shown: once the shop has the money, the QR gives way", async () => {
    vi.stubGlobal("EventSource", FakeEventSource);
    let payment = aPayment();
    const keys: (string | null)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: Request) => {
        const path = new URL(input.url).pathname;
        if (path === "/api/customer/v1/auth/me") return Response.json(me);
        if (path === "/api/customer/v1/orders/o-1") return Response.json(qrOrder);
        if (path === "/api/customer/v1/orders/o-1/payment") return Response.json(payment);
        if (path === "/api/customer/v1/orders/o-1/payment/qr-transactions") {
          keys.push(input.headers.get("Idempotency-Key"));
          return Response.json(aQr(), { status: 201 });
        }
        return Response.json({ status: 404, code: "NOT_FOUND" }, { status: 404 });
      }),
    );
    renderPay();
    expect(await screen.findByRole("img", { name: /nội dung HYPAY7K2M9AB$/ })).toBeInTheDocument();

    payment = aPayment({ settlementStatus: "PAID", paidAmount: 110000, verifiedNetPaidAmount: 110000, outstandingAmount: 0 });
    act(() => FakeEventSource.last!.open());
    act(() => FakeEventSource.last!.emit("order.changed", "01J2", { orderId: "o-1", status: "PENDING", version: 2 }));
    expect(await screen.findByRole("heading", { name: "Đơn đã trả trước đủ" })).toBeInTheDocument();
    // Past the deadline it stays paid, not "quá hạn".
    vi.setSystemTime(new Date("2026-12-02T05:25:00Z"));
    await new Promise((r) => setTimeout(r, 1100));
    expect(screen.getByRole("heading", { name: "Đơn đã trả trước đủ" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /Mã QR/ })).not.toBeInTheDocument();
    expect(keys).toHaveLength(1);
  });

  it("tries again after a failed connection", async () => {
    const keys = serve(aPayment(), (n) => (n === 1 ? problem(503, "SERVICE_UNAVAILABLE") : Response.json(aQr(), { status: 201 })));
    const user = userEvent.setup();
    renderPay();
    expect(await screen.findByText("Chưa tạo được mã QR. Kiểm tra kết nối rồi thử lại.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByRole("img", { name: /nội dung HYPAY7K2M9AB$/ })).toBeInTheDocument();
    expect(keys).toHaveLength(2);
  });
});
