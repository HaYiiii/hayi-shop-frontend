import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShopProviders } from "../../../lib/public-query";
import { me, signedOutAnswer } from "../../../test/customer-session";
import type { CheckoutPreview } from "../checkout-view";
import { CheckoutScreen } from "./checkout-screen";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }) }));

const cart = {
  cartId: "cart-1",
  branchId: "b-q1",
  version: 3,
  items: [
    {
      cartItemId: "ci-1",
      productId: "p-hot",
      productName: "Matcha latte nóng",
      variantId: "v-m",
      variantName: "M",
      options: [],
      note: null,
      quantity: 2,
      unitPrice: 70000,
      lineTotal: 140000,
      issues: [],
    },
  ],
  couponCode: null,
  provisionalSubtotal: 140000,
  hasBlockingIssues: false,
  updatedAt: "2026-12-01T02:00:00Z",
};

const slots = {
  branchId: "b-q1",
  fulfillmentType: "PICKUP",
  timezone: "Asia/Ho_Chi_Minh",
  asapAvailable: false,
  days: [
    {
      date: "2026-12-01",
      isOpen: true,
      slots: [
        { slotStart: "08:00", slotEnd: "08:30", status: "CUTOFF_PASSED" },
        { slotStart: "15:00", slotEnd: "15:30", status: "AVAILABLE" },
        { slotStart: "15:30", slotEnd: "16:00", status: "FULL" },
        { slotStart: "16:00", slotEnd: "16:30", status: "NEARLY_FULL" },
      ],
    },
    { date: "2026-12-02", isOpen: true, slots: [{ slotStart: "09:00", slotEnd: "09:30", status: "AVAILABLE" }] },
  ],
};

type PreviewBody = { fulfillment: { requestedDate: string; slotStart: string }; paymentMethod: string; recipient?: { name: string; phone: string } };

const basePreview = (body: PreviewBody): CheckoutPreview => ({
  pricingResult: "VALID",
  fingerprint: `f-${body.fulfillment.requestedDate}-${body.fulfillment.slotStart}`,
  cartVersion: 3,
  lines: [
    {
      cartItemId: "ci-1",
      quantity: 2,
      unitPrice: 70000,
      previousUnitPrice: 70000,
      priceChange: "UNCHANGED",
      grossLineTotal: 140000,
      productDiscountAmount: 0,
      orderDiscountAllocated: 0,
      netLineTotal: 140000,
      issues: [],
    },
  ],
  appliedPromotions: [],
  coupon: null,
  totals: { grossProductSubtotal: 140000, productDiscountTotal: 0, orderDiscountTotal: 0, deliveryFee: 0, deliveryDiscountTotal: 0, grandTotal: 140000 },
  fulfillment: { status: "OK", requestedDate: body.fulfillment.requestedDate, slotStart: body.fulfillment.slotStart, slotEnd: null },
  recipient: body.recipient ?? { name: "Ngọc Hà", phone: "0901234567" },
  payment: { method: "PAY_AT_STORE", prepaymentRequirement: "NOT_REQUIRED", requiredPrepaymentAmount: 0 },
  availablePaymentMethods: [{ method: "PAY_AT_STORE", prepaymentRequirement: "NOT_REQUIRED", requiredPrepaymentAmount: 0 }],
  issues: [],
});

interface OrderCall {
  body: Record<string, unknown>;
  key: string | null;
}

/** A signed-in Customer with a one-item cart; `preview` answers each checkout preview, `order` each `POST /orders`. */
function serve(
  preview: (body: PreviewBody) => CheckoutPreview = basePreview,
  order: (call: OrderCall, n: number) => Response | Promise<Response> = () => Response.json(placed, { status: 201 }),
  slotsNow: () => typeof slots = () => slots,
) {
  const previews: PreviewBody[] = [];
  const orders: OrderCall[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      const url = new URL(input.url);
      const path = url.pathname;
      if (path === "/api/customer/v1/orders" && input.method === "POST") {
        const call = { body: (await input.json()) as Record<string, unknown>, key: input.headers.get("Idempotency-Key") };
        orders.push(call);
        return order(call, orders.length);
      }
      if (path === "/api/customer/v1/auth/me") return Response.json(me);
      if (path === "/api/customer/v1/branches/b-q1/cart") return Response.json(cart);
      if (path === "/api/customer/v1/branches/b-q1/checkout/preview") {
        const body = (await input.json()) as PreviewBody;
        previews.push(body);
        return Response.json(preview(body));
      }
      if (path === "/api/public/v1/branches/b-q1/fulfillment/slots") {
        expect(url.searchParams.get("itemCount")).toBe("2");
        return Response.json(slotsNow());
      }
      return Response.json({ status: 404, code: "NOT_FOUND" }, { status: 404 });
    }),
  );
  return Object.assign(previews, { orders });
}

const placed = {
  orderId: "o-1",
  orderCode: "HY261201K7Q2M",
  status: "PENDING",
  grandTotal: 140000,
  payment: { paymentId: "pay-1", method: "PAY_AT_STORE", settlementStatus: "UNPAID", requiredPrepaymentAmount: 0, paymentDueAt: null, nextAction: null },
};

const problem = (status: number, code: string, extra: Record<string, unknown> = {}) =>
  Response.json({ status, code, ...extra }, { status, headers: { "Content-Type": "application/problem+json" } });

const renderCheckout = () =>
  render(
    <ShopProviders>
      <CheckoutScreen branchId="b-q1" branchCode="Q1-LELOI" branchName="Quận 1 · Lê Lợi" />
    </ShopProviders>,
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T03:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.cookie = "hy_pickup=; Path=/; Max-Age=0";
  push.mockReset();
});

describe("Checkout screen — the shared pickup time (FE #85)", () => {
  it("opens with the time chosen on the menu, and a time picked here is the one the menu uses", async () => {
    document.cookie = `hy_pickup=${encodeURIComponent("b-q1|2026-12-01|16:00")}; Path=/`;
    const previews = serve();
    const user = userEvent.setup();
    renderCheckout();

    await screen.findByText(/^140\.000\s₫$/);
    expect(previews[0]?.fulfillment.slotStart).toBe("16:00");
    expect(screen.getByRole("button", { name: "16:00" })).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: "Mai 02/12" }));
    await waitFor(() => expect(previews.at(-1)?.fulfillment).toMatchObject({ requestedDate: "2026-12-02", slotStart: "09:00" }));
    expect(document.cookie).toContain(`hy_pickup=${encodeURIComponent("b-q1|2026-12-02|09:00")}`);
  });

  it("falls back to the first open slot when the chosen one is no longer open", async () => {
    document.cookie = `hy_pickup=${encodeURIComponent("b-q1|2026-12-01|15:30")}; Path=/`; // FULL now
    const previews = serve();
    renderCheckout();
    await screen.findByText(/^140\.000\s₫$/);
    expect(previews[0]?.fulfillment.slotStart).toBe("15:00");
    // Said, not switched silently.
    expect(screen.getByText("Giờ lấy 15:30 hôm nay không còn nhận đơn, đã chuyển sang 15:00 hôm nay.")).toHaveAttribute("role", "status");
  });
});

describe("Checkout screen (D3a screen 5, API 03 §2)", () => {
  it("previews the first open slot with the server's total, recipient and payment methods", async () => {
    const previews = serve();
    renderCheckout();

    expect(await screen.findByText(/^140\.000\s₫$/)).toBeInTheDocument();
    expect(previews[0]).toEqual({
      fulfillment: { type: "PICKUP", timing: "SCHEDULED", requestedDate: "2026-12-01", slotStart: "15:00" },
      paymentMethod: "PAY_AT_STORE",
      couponAppliedBefore: false,
    });

    const time = within(screen.getByRole("group", { name: /Giờ lấy/ }));
    expect(time.getByRole("button", { name: "Hôm nay" })).toHaveAttribute("aria-pressed", "true");
    expect(time.getByRole("button", { name: "Mai 02/12" })).toHaveAttribute("aria-pressed", "false");
    const times = within(time.getByRole("group", { name: "Khung giờ" }));
    expect(times.getByRole("button", { name: "15:00" })).toHaveAttribute("aria-pressed", "true");
    expect(times.getByRole("button", { name: "15:30 · đầy" })).toHaveAttribute("aria-disabled", "true");
    expect(times.getByRole("button", { name: "08:00 · đã qua giờ nhận" })).toHaveAttribute("aria-disabled", "true");

    expect(screen.getByText("Ngọc Hà · 0901234567")).toBeInTheDocument();
    // Pay at store only (D3j screen 5c, store-only): no choice to make.
    const pay = within(screen.getByRole("group", { name: "Thanh toán" }));
    expect(pay.queryByRole("radio")).not.toBeInTheDocument();
    expect(pay.getByText("Trả tại quầy")).toBeInTheDocument();
    expect(pay.getByText("Tiền mặt hoặc thẻ khi lấy nước. Chi nhánh này chưa nhận chuyển khoản qua app.")).toBeInTheDocument();
    expect(screen.queryByText("Khuyến mãi")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Đặt đơn" })).toBeEnabled();
  });

  it("asks for a new preview whenever the pickup time or the recipient changes", async () => {
    const previews = serve();
    const user = userEvent.setup();
    renderCheckout();
    await screen.findByText(/^140\.000\s₫$/);

    await user.click(screen.getByRole("button", { name: "16:00" }));
    await waitFor(() => expect(previews.at(-1)?.fulfillment.slotStart).toBe("16:00"));

    await user.click(screen.getByRole("button", { name: "Mai 02/12" }));
    await waitFor(() => expect(previews.at(-1)?.fulfillment).toMatchObject({ requestedDate: "2026-12-02", slotStart: "09:00" }));

    await user.click(screen.getByRole("button", { name: "Đổi" }));
    await user.clear(screen.getByLabelText("Tên người nhận"));
    await user.type(screen.getByLabelText("Tên người nhận"), "Lan");
    await user.clear(screen.getByLabelText("Số điện thoại"));
    await user.type(screen.getByLabelText("Số điện thoại"), "0912345678");
    await user.click(screen.getByRole("button", { name: "Lưu" }));

    await waitFor(() => expect(previews.at(-1)?.recipient).toEqual({ name: "Lan", phone: "0912345678" }));
    expect(await screen.findByText("Lan · 0912345678")).toBeInTheDocument();
  });

  it("keeps a recipient the server refused in the form, says which field, and can go back to the account's details", async () => {
    const previews: PreviewBody[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: Request) => {
        const path = new URL(input.url).pathname;
        if (path === "/api/customer/v1/auth/me") return Response.json(me);
        if (path === "/api/customer/v1/branches/b-q1/cart") return Response.json(cart);
        if (path.endsWith("/fulfillment/slots")) return Response.json(slots);
        if (path.endsWith("/checkout/preview")) {
          const body = (await input.json()) as PreviewBody;
          previews.push(body);
          if (body.recipient?.phone === "123") {
            return Response.json(
              { status: 400, code: "VALIDATION_FAILED", errors: [{ field: "recipient.phone", code: "INVALID" }] },
              { status: 400, headers: { "Content-Type": "application/problem+json" } },
            );
          }
          return Response.json(basePreview(body));
        }
        return Response.json({ status: 404, code: "NOT_FOUND" }, { status: 404 });
      }),
    );
    const user = userEvent.setup();
    renderCheckout();
    await screen.findByText("Ngọc Hà · 0901234567");

    await user.click(screen.getByRole("button", { name: "Đổi" }));
    await user.clear(screen.getByLabelText("Tên người nhận"));
    await user.type(screen.getByLabelText("Tên người nhận"), "Lan");
    await user.clear(screen.getByLabelText("Số điện thoại"));
    await user.type(screen.getByLabelText("Số điện thoại"), "123");
    await user.click(screen.getByRole("button", { name: "Lưu" }));

    // The form opens again with what was typed and the field the server named.
    expect(await screen.findByText("Số điện thoại chưa đúng. Ví dụ: 0901 234 567.")).toBeInTheDocument();
    expect(screen.getByLabelText("Tên người nhận")).toHaveValue("Lan");
    expect(screen.getByLabelText("Số điện thoại")).toHaveValue("123");
    expect(screen.getByLabelText("Số điện thoại")).toHaveAttribute("aria-invalid", "true");

    await user.click(screen.getByRole("button", { name: "Dùng thông tin tài khoản" }));
    expect(await screen.findByText("Ngọc Hà · 0901234567")).toBeInTheDocument();
    expect(previews.at(-1)?.recipient).toBeUndefined();
  });

  it("REQUIRES_ACKNOWLEDGMENT: shows the price increase and records agreement for that preview only", async () => {
    let fingerprint = "f-1";
    serve((body) => ({
      ...basePreview(body),
      pricingResult: "REQUIRES_ACKNOWLEDGMENT",
      fingerprint,
      lines: [{ ...basePreview(body).lines[0]!, previousUnitPrice: 65000, priceChange: "INCREASED" }],
      issues: [{ code: "PRICE_INCREASED", severity: "ACK_REQUIRED", cartItemId: "ci-1" }],
    }));
    const user = userEvent.setup();
    renderCheckout();

    const alert = await screen.findByRole("alert");
    expect(alert.textContent?.replace(/\u00a0/g, " ")).toContain("Giá Matcha latte nóng tăng từ 65.000 ₫ lên 70.000 ₫ kể từ lúc bạn thêm vào giỏ.");
    const agree = within(alert).getByRole("checkbox", { name: "Tôi đồng ý với giá mới" });
    await user.click(agree);
    expect(agree).toBeChecked();

    // A new preview (another slot, new fingerprint) asks again.
    fingerprint = "f-2";
    await user.click(screen.getByRole("button", { name: "16:00" }));
    await waitFor(() => expect(within(screen.getByRole("alert")).getByRole("checkbox", { name: "Tôi đồng ý với giá mới" })).not.toBeChecked());
  });

  it("BLOCKED: says why by code, with a way back to the cart for item issues", async () => {
    serve((body) => ({
      ...basePreview(body),
      pricingResult: "BLOCKED",
      issues: [
        { code: "OPTION_SELECTION_INVALID", severity: "BLOCKING", cartItemId: "ci-1" },
        { code: "SLOT_CUTOFF_PASSED", severity: "BLOCKING" },
      ],
    }));
    renderCheckout();

    const alert = within(await screen.findByRole("alert"));
    expect(alert.getByText("Matcha latte nóng: Lựa chọn của món đã thay đổi.")).toBeInTheDocument();
    expect(alert.getByText("Đã quá giờ nhận đơn cho khung giờ này. Bạn chọn giờ khác nhé.")).toBeInTheDocument();
    expect(alert.getByRole("link", { name: "Sửa trong giỏ hàng" })).toHaveAttribute("href", "/b/Q1-LELOI/cart");
  });

  it("asks a guest to sign in first", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: Request) => signedOutAnswer(new URL(input.url)) ?? Response.json({})));
    renderCheckout();
    expect(await screen.findByRole("link", { name: "Đăng nhập" })).toHaveAttribute("href", "/login?next=%2Fb%2FQ1-LELOI%2Fcheckout");
  });
});

describe("Checkout — placing the order (FE #93, API 03 §3, D3h 5b)", () => {
  const order = async (user: ReturnType<typeof userEvent.setup>) => {
    await screen.findByText(/^140\.000\s₫$/);
    await user.click(screen.getByRole("button", { name: "Đặt đơn" }));
  };

  it("creates the order from the previewed cart with an Idempotency-Key, then opens the order", async () => {
    const calls = serve();
    const user = userEvent.setup();
    renderCheckout();
    await order(user);

    await waitFor(() => expect(push).toHaveBeenCalledWith("/orders/o-1?placed=1"));
    expect(calls.orders).toHaveLength(1);
    expect(calls.orders[0]?.body).toEqual({
      branchId: "b-q1",
      cartVersion: 3,
      fulfillment: { type: "PICKUP", timing: "SCHEDULED", requestedDate: "2026-12-01", slotStart: "15:00" },
      paymentMethod: "PAY_AT_STORE",
    });
    expect(calls.orders[0]?.key).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("sends the agreed fingerprint when a price increase was agreed to", async () => {
    const calls = serve((body) => ({
      ...basePreview(body),
      pricingResult: "REQUIRES_ACKNOWLEDGMENT",
      fingerprint: "f-agreed",
      issues: [{ code: "PRICE_INCREASED", severity: "ACK_REQUIRED", cartItemId: "ci-1" }],
    }));
    const user = userEvent.setup();
    renderCheckout();
    await screen.findByText(/^140\.000\s₫$/);
    expect(screen.getByRole("button", { name: "Đặt đơn" })).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: "Tôi đồng ý với giá mới" }));
    await user.click(screen.getByRole("button", { name: "Đặt đơn" }));
    await waitFor(() => expect(calls.orders[0]?.body.acknowledgedFingerprint).toBe("f-agreed"));
  });

  it("retries with the same key after 503, so there is only ever one order", async () => {
    const calls = serve(basePreview, (_, n) => (n === 1 ? problem(503, "SERVICE_UNAVAILABLE") : Response.json(placed, { status: 201, headers: { "Idempotent-Replayed": "true" } })));
    const user = userEvent.setup();
    renderCheckout();
    await order(user);

    expect(await screen.findByText("Chưa kết nối được tới tiệm")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Thử lại" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/orders/o-1?placed=1"));
    expect(calls.orders.map((o) => o.key)).toEqual([calls.orders[0]?.key, calls.orders[0]?.key]);
  });

  it("sends one request for a double tap", async () => {
    let release: (r: Response) => void = () => {};
    const calls = serve(basePreview, () => new Promise<Response>((done) => (release = done)));
    const user = userEvent.setup();
    renderCheckout();
    await order(user);
    await user.click(screen.getByRole("button", { name: "Đang đặt đơn…" }));
    release(Response.json(placed, { status: 201 }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(calls.orders).toHaveLength(1);
  });

  it("SLOT_FULL: keeps the chosen slot (now 'đầy') and the message, with no order button, until another time is picked", async () => {
    let full = false;
    const calls = serve(
      basePreview,
      () => {
        full = true;
        return problem(422, "SLOT_FULL");
      },
      // Read again after the refusal: 15:00 is now full.
      () => (full ? { ...slots, days: slots.days.map((d) => ({ ...d, slots: d.slots.map((s) => (s.slotStart === "15:00" ? { ...s, status: "FULL" } : s)) })) } : slots),
    );
    const user = userEvent.setup();
    renderCheckout();
    await order(user);

    expect(await screen.findByRole("button", { name: "15:00 · đầy" })).toHaveAttribute("aria-disabled", "true");
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Khung giờ vừa đầy");
    expect(alert).toHaveTextContent("Đơn chưa được tạo, giỏ hàng vẫn giữ nguyên.");
    // Not switched for another slot behind the customer's back.
    expect(screen.queryByText(/đã chuyển sang/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Chọn giờ khác" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "16:00" }));
    await waitFor(() => expect(calls.at(-1)?.fulfillment.slotStart).toBe("16:00"));
    expect(screen.queryByText("Khung giờ vừa đầy")).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Đặt đơn" })).toBeEnabled();
  });

  it("CART_CHANGED: asks to look at the order again, which previews again", async () => {
    const calls = serve(basePreview, () => problem(409, "CART_CHANGED"));
    const user = userEvent.setup();
    renderCheckout();
    await order(user);
    const alert = within(await screen.findByRole("alert"));
    expect(alert.getByText("Giỏ hàng vừa thay đổi")).toBeInTheDocument();
    const before = calls.length;
    await user.click(alert.getByRole("button", { name: "Xem lại đơn" }));
    await waitFor(() => expect(calls.length).toBeGreaterThan(before));
    expect(screen.queryByText("Giỏ hàng vừa thay đổi")).not.toBeInTheDocument();
  });

  it("PRICING_ACK_REQUIRED: shows the new prices from the refusal and asks to agree again", async () => {
    serve(basePreview, () =>
      problem(422, "PRICING_ACK_REQUIRED", {
        pricing: {
          ...basePreview({ fulfillment: { requestedDate: "2026-12-01", slotStart: "15:00" }, paymentMethod: "PAY_AT_STORE" }),
          pricingResult: "REQUIRES_ACKNOWLEDGMENT",
          fingerprint: "f-new",
          lines: [{ ...basePreview({ fulfillment: { requestedDate: "2026-12-01", slotStart: "15:00" }, paymentMethod: "PAY_AT_STORE" }).lines[0]!, previousUnitPrice: 65000, priceChange: "INCREASED" }],
          issues: [{ code: "PRICE_INCREASED", severity: "ACK_REQUIRED", cartItemId: "ci-1" }],
        },
      }),
    );
    const user = userEvent.setup();
    renderCheckout();
    await order(user);
    expect(await screen.findByText("Giá vừa thay đổi")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Tôi đồng ý với giá mới" })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Đặt đơn" })).toBeDisabled();
  });

  it("CHECKOUT_BLOCKED: shows the issues the server found", async () => {
    serve(basePreview, () =>
      problem(422, "CHECKOUT_BLOCKED", {
        issues: [{ code: "SLOT_CUTOFF_PASSED", severity: "BLOCKING" }],
        pricing: {
          ...basePreview({ fulfillment: { requestedDate: "2026-12-01", slotStart: "15:00" }, paymentMethod: "PAY_AT_STORE" }),
          pricingResult: "BLOCKED",
          issues: [{ code: "SLOT_CUTOFF_PASSED", severity: "BLOCKING" }],
        },
      }),
    );
    const user = userEvent.setup();
    renderCheckout();
    await order(user);
    expect(await screen.findByText("Chưa đặt được đơn")).toBeInTheDocument();
    expect(screen.getByText("Đã quá giờ nhận đơn cho khung giờ này. Bạn chọn giờ khác nhé.")).toBeInTheDocument();
  });
});

describe("Checkout screen — QR transfer (D3j screen 5c, FE #122)", () => {
  type Rule = "FULL_PREPAYMENT_REQUIRED" | "PARTIAL_PREPAYMENT_REQUIRED";
  const qr = (rule: Rule, required: number) => ({
    method: "MANUAL_QR_TRANSFER" as const,
    prepaymentRequirement: rule,
    requiredPrepaymentAmount: required,
    paymentDueInMinutes: 15,
  });
  /** Both methods offered; the preview's `payment` follows the method asked for. */
  const withQr = (rule: Rule = "FULL_PREPAYMENT_REQUIRED", required = 140000) => (body: PreviewBody): CheckoutPreview => {
    const store = { method: "PAY_AT_STORE" as const, prepaymentRequirement: "NOT_REQUIRED" as const, requiredPrepaymentAmount: 0, paymentDueInMinutes: null };
    return {
      ...basePreview(body),
      payment: body.paymentMethod === "MANUAL_QR_TRANSFER" ? qr(rule, required) : store,
      availablePaymentMethods: [qr(rule, required), store],
    };
  };
  const qrPlaced = {
    ...placed,
    payment: { ...placed.payment, method: "MANUAL_QR_TRANSFER", requiredPrepaymentAmount: 140000, paymentDueAt: "2026-12-01T03:15:00Z", nextAction: "PAY_BY_QR" },
  };

  it("offers QR with its prepayment, and asks for the transfer amount once it is chosen", async () => {
    const previews = serve(withQr());
    const user = userEvent.setup();
    renderCheckout();

    const pay = within(await screen.findByRole("group", { name: "Thanh toán" }));
    const choice = await pay.findByRole("radio", { name: /Chuyển khoản QR/ });
    expect(choice.closest("label")).toHaveTextContent("Chuyển khoản QRTrả trước toàn bộ qua QR.");
    expect(pay.getByRole("radio", { name: /Trả tại quầy/ })).toBeChecked();
    expect(screen.queryByRole("region", { name: "Trả trước" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Đặt đơn" })).toBeInTheDocument();

    await user.click(choice);
    await waitFor(() => expect(previews.at(-1)?.paymentMethod).toBe("MANUAL_QR_TRANSFER"));
    const pre = within(await screen.findByRole("region", { name: "Trả trước" }));
    expect(pre.getByText("Tổng đơn").nextSibling).toHaveTextContent(/^140\.000\s₫$/);
    expect(pre.getByText("Cần trả trước").nextSibling).toHaveTextContent(/^140\.000\s₫$/);
    expect(pre.queryByText("Trả tại quầy khi lấy")).not.toBeInTheDocument();
    expect(pre.getByText(/phút sau khi đặt/)).toHaveTextContent("Chuyển trong 15 phút sau khi đặt để giữ khung giờ. Tiệm kiểm tra tiền rồi mới xác nhận đơn.");
    expect(screen.getByText("Chuyển ngay")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Đặt đơn và lấy mã QR" })).toBeEnabled();
  });

  it("shows the part paid at the counter when only a deposit is prepaid", async () => {
    serve(withQr("PARTIAL_PREPAYMENT_REQUIRED", 70000));
    const user = userEvent.setup();
    renderCheckout();
    const choice = await screen.findByRole("radio", { name: /Chuyển khoản QR/ });
    expect(choice.closest("label")).toHaveTextContent(/Trả trước 70\.000\s₫ qua QR, phần còn lại trả tại quầy\./);
    await user.click(choice);
    const pre = within(await screen.findByRole("region", { name: "Trả trước" }));
    expect(pre.getByText("Cần trả trước").nextSibling).toHaveTextContent(/^70\.000\s₫$/);
    expect(pre.getByText("Trả tại quầy khi lấy").nextSibling).toHaveTextContent(/^70\.000\s₫$/);
    expect(screen.getByText("Chuyển ngay").nextSibling).toHaveTextContent(/^70\.000\s₫$/);
  });

  it("places a QR order and opens its QR (nextAction PAY_BY_QR)", async () => {
    const calls = serve(withQr(), () => Response.json(qrPlaced, { status: 201 }));
    const user = userEvent.setup();
    renderCheckout();
    await user.click(await screen.findByRole("radio", { name: /Chuyển khoản QR/ }));
    await user.click(await screen.findByRole("button", { name: "Đặt đơn và lấy mã QR" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/orders/o-1/pay"));
    expect(calls.orders[0]?.body).toMatchObject({ paymentMethod: "MANUAL_QR_TRANSFER" });
  });
});
