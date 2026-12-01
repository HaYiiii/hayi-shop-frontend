import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShopProviders } from "../../../lib/public-query";
import { me, signedOutAnswer } from "../../../test/customer-session";
import type { CheckoutPreview } from "../checkout-view";
import { CheckoutScreen } from "./checkout-screen";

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

/** A signed-in Customer with a one-item cart; `preview` answers each checkout preview. */
function serve(preview: (body: PreviewBody) => CheckoutPreview = basePreview) {
  const previews: PreviewBody[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      const url = new URL(input.url);
      const path = url.pathname;
      if (path === "/api/customer/v1/auth/me") return Response.json(me);
      if (path === "/api/customer/v1/branches/b-q1/cart") return Response.json(cart);
      if (path === "/api/customer/v1/branches/b-q1/checkout/preview") {
        const body = (await input.json()) as PreviewBody;
        previews.push(body);
        return Response.json(preview(body));
      }
      if (path === "/api/public/v1/branches/b-q1/fulfillment/slots") {
        expect(url.searchParams.get("itemCount")).toBe("2");
        return Response.json(slots);
      }
      return Response.json({ status: 404, code: "NOT_FOUND" }, { status: 404 });
    }),
  );
  return previews;
}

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
    expect(previews[0]).toEqual({ fulfillment: { type: "PICKUP", timing: "SCHEDULED", requestedDate: "2026-12-01", slotStart: "15:00" }, paymentMethod: "PAY_AT_STORE" });

    const time = within(screen.getByRole("group", { name: /Giờ lấy/ }));
    expect(time.getByRole("button", { name: "Hôm nay" })).toHaveAttribute("aria-pressed", "true");
    expect(time.getByRole("button", { name: "Mai 02/12" })).toHaveAttribute("aria-pressed", "false");
    const times = within(time.getByRole("group", { name: "Khung giờ" }));
    expect(times.getByRole("button", { name: "15:00" })).toHaveAttribute("aria-pressed", "true");
    expect(times.getByRole("button", { name: "15:30 · đầy" })).toHaveAttribute("aria-disabled", "true");
    expect(times.getByRole("button", { name: "08:00 · đã qua giờ nhận" })).toHaveAttribute("aria-disabled", "true");

    expect(screen.getByText("Ngọc Hà · 0901234567")).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Thanh toán" })).getAllByRole("radio").map((r) => r.closest("label")?.textContent)).toEqual([
      "Trả tại quầyTiền mặt hoặc thẻ khi lấy nước.",
    ]);
    expect(screen.queryByText("Khuyến mãi")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Đặt đơn" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Đặt đơn" })).toHaveAccessibleDescription("Nút Đặt đơn sẽ mở trong bản cập nhật tới.");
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
