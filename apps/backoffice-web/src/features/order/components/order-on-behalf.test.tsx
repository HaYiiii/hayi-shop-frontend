import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Me } from "../../../lib/scope";
import { json, problem } from "../../../test/fake-api";
import { aBranch, renderAdmin } from "../../branch/test/render-admin";
import type { CustomerLookup, PricingResult, ProductDetail } from "../api/on-behalf";
import { anOrderDetail } from "../test/orders";

const staff = (extra: string[] = ["ORDER_CREATE_ON_BEHALF"]): Me => ({
  userId: "u-s",
  email: "lan@hayi.vn",
  displayName: "Lan",
  mfaEnrolled: true,
  storeRoles: [],
  storePermissions: [],
  branches: [{ branchId: "b-q1", roles: ["CASHIER"], permissions: ["BRANCH_VIEW", "ORDER_VIEW", ...extra] }],
});

const minh: CustomerLookup = { customerId: "c-1", displayName: "Minh Trần", phoneMasked: "090****567", phone: "0901234567" };

const matcha: ProductDetail = {
  productId: "p-1",
  slug: "matcha-latte",
  name: "Matcha latte",
  description: null,
  images: [],
  availability: "AVAILABLE",
  variants: [
    { variantId: "v-m", name: "M", price: 45_000, isDefault: true, availability: "AVAILABLE" },
    { variantId: "v-l", name: "L", price: 55_000, isDefault: false, availability: "AVAILABLE" },
  ],
  optionGroups: [
    {
      optionGroupId: "g-ice",
      name: "Đá",
      selectionType: "SINGLE",
      minSelect: 1,
      maxSelect: 1,
      items: [
        { optionItemId: "o-normal", name: "Đá thường", extraPrice: 0, isDefaultSelected: true, availability: "AVAILABLE" },
        { optionItemId: "o-less", name: "Ít đá", extraPrice: 0, isDefaultSelected: false, availability: "AVAILABLE" },
      ],
    },
  ],
  sellingSchedule: null,
};

const pricing = (over: Partial<PricingResult> = {}): PricingResult => ({
  pricingResult: "VALID",
  fingerprint: "fp-1",
  cartVersion: 0,
  lines: [
    {
      cartItemId: "l-1",
      quantity: 1,
      unitPrice: 45_000,
      previousUnitPrice: null,
      priceChange: "UNCHANGED",
      grossLineTotal: 45_000,
      productDiscountAmount: 0,
      orderDiscountAllocated: 0,
      netLineTotal: 45_000,
      issues: [],
    },
  ],
  appliedPromotions: [],
  coupon: null,
  totals: { grossProductSubtotal: 45_000, productDiscountTotal: 0, orderDiscountTotal: 0, deliveryFee: 0, deliveryDiscountTotal: 0, grandTotal: 45_000 },
  fulfillment: { status: "OK", requestedDate: "2026-12-06", slotStart: "14:30", slotEnd: "14:45" },
  recipient: { name: "Minh Trần", phone: "0901234567" },
  payment: { method: "PAY_AT_STORE", prepaymentRequirement: "NOT_REQUIRED", requiredPrepaymentAmount: 0 },
  availablePaymentMethods: [],
  issues: [],
  ...over,
});

const PUBLIC = "/api/public/v1/branches/b-q1";
const base = (extra: Record<string, (body: unknown, request: Request) => Response | Promise<Response>> = {}) => ({
  "GET /branches": () => json({ items: [aBranch({ branchId: "b-q1", name: "Quận 1 · Lê Lợi" })] }),
  "GET /customers": () => json({ items: [minh] }),
  [`GET ${PUBLIC}/menu`]: () =>
    json({
      branchId: "b-q1",
      evaluatedAt: "2026-12-06T07:00:00Z",
      collections: [],
      categories: [
        {
          categoryId: "k-1",
          name: "Matcha",
          slug: "matcha",
          imageUrl: null,
          children: [],
          products: [{ productId: "p-1", slug: "matcha-latte", name: "Matcha latte", primaryImageUrl: null, fromPrice: 45_000, availability: "AVAILABLE", tags: [] }],
        },
      ],
    }),
  [`GET ${PUBLIC}/products/p-1`]: () => json(matcha),
  [`GET ${PUBLIC}/fulfillment/slots`]: () =>
    json({
      branchId: "b-q1",
      fulfillmentType: "PICKUP",
      timezone: "Asia/Ho_Chi_Minh",
      asapAvailable: false,
      days: [
        {
          date: "2026-12-06",
          isOpen: true,
          slots: [
            { slotStart: "14:15", slotEnd: "14:30", status: "FULL" },
            { slotStart: "14:30", slotEnd: "14:45", status: "AVAILABLE" },
          ],
        },
      ],
    }),
  "POST /branches/b-q1/orders/preview": () => json(pricing()),
  ...extra,
});

const PATH = "/branches/b-q1/orders/new";
const placed = { orderId: "o-9", orderCode: "HY261206ZZ9QX", status: "PENDING", grandTotal: 45_000, payment: { method: "PAY_AT_STORE", settlementStatus: "UNPAID" } };

async function fillOrder(user: ReturnType<typeof renderAdmin>["user"]) {
  await user.type(await screen.findByRole("textbox", { name: "Số điện thoại khách" }), "0901234567");
  await user.click(screen.getByRole("button", { name: "Tìm" }));
  await user.click(await screen.findByRole("button", { name: "Chọn Minh Trần · 090****567" }));
  await user.type(screen.getByRole("searchbox", { name: "Tìm món" }), "matcha");
  await user.click(await screen.findByRole("button", { name: /Matcha latte/ }));
  const picker = within(await screen.findByRole("group", { name: "Chọn Matcha latte" }));
  await user.click(picker.getByRole("radio", { name: "Ít đá" }));
  await user.click(picker.getByRole("button", { name: "Thêm vào đơn" }));
  await user.click(await screen.findByRole("button", { name: "14:30" }));
  await screen.findByText("Tổng cộng", {}, { timeout: 2000 });
}

describe("Create an order on behalf (D3i screen 32, API 04 §3.5)", () => {
  it("says when nobody has the phone", async () => {
    const { user } = renderAdmin(PATH, base({ "GET /customers": () => json({ items: [] }) }), staff());
    await user.type(await screen.findByRole("textbox", { name: "Số điện thoại khách" }), "0909999999");
    await user.click(screen.getByRole("button", { name: "Tìm" }));
    expect(await screen.findByText("Không có khách nào với số này. Khách cần có tài khoản trước khi đặt hộ.")).toBeInTheDocument();
  });

  it("says when the user may not look Customers up", async () => {
    const { user } = renderAdmin(PATH, base({ "GET /customers": () => problem(403, "PERMISSION_DENIED") }), staff());
    await user.type(await screen.findByRole("textbox", { name: "Số điện thoại khách" }), "0901234567");
    await user.click(screen.getByRole("button", { name: "Tìm" }));
    expect(await screen.findByText(/Bạn chưa có quyền tìm khách ở chi nhánh này/)).toBeInTheDocument();
  });

  it("previews, then creates one Order however often the button is pressed, and opens it", async () => {
    let creates = 0;
    const { api, user, router } = renderAdmin(
      PATH,
      base({
        "POST /branches/b-q1/orders": async () => {
          creates += 1;
          await new Promise((r) => setTimeout(r, 30));
          return json(placed, 201);
        },
        "GET /branches/b-q1/orders/o-9": () => json(anOrderDetail({ orderId: "o-9", orderCode: "HY261206ZZ9QX" })),
      }),
      staff(),
    );
    await fillOrder(user);
    expect(screen.getByRole("button", { name: "14:15 · đầy" })).toHaveAttribute("aria-disabled", "true");

    const preview = within(screen.getByRole("region", { name: "Xem trước" }));
    expect(preview.getByText("Tổng cộng").nextSibling).toHaveTextContent("45.000 ₫");
    expect(api.bodyOf("POST /branches/b-q1/orders/preview")).toEqual({
      customerId: "c-1",
      lines: [{ productId: "p-1", variantId: "v-m", optionItemIds: ["o-less"], quantity: 1, note: null }],
      fulfillment: { type: "PICKUP", timing: "SCHEDULED", requestedDate: "2026-12-06", slotStart: "14:30" },
      recipient: { name: "Minh Trần", phone: "0901234567" },
      paymentMethod: "PAY_AT_STORE",
    });

    const cta = preview.getByRole("button", { name: "Tạo đơn" });
    await user.dblClick(cta);
    await waitFor(() => expect(router.state.location.pathname).toBe("/branches/b-q1/orders/o-9"));
    expect(creates).toBe(1);
    const call = api.calls.find((c) => c.route === "POST /branches/b-q1/orders");
    expect(call?.headers.get("Idempotency-Key")).toBeTruthy();
    expect(call?.body).toMatchObject({ customerId: "c-1", acknowledgedFingerprint: "fp-1" });
  });

  it("shows the new price after PRICING_ACK_REQUIRED and retries with its fingerprint", async () => {
    let attempt = 0;
    const repriced = pricing({
      fingerprint: "fp-2",
      pricingResult: "REQUIRES_ACKNOWLEDGMENT",
      lines: [{ ...pricing().lines[0]!, unitPrice: 50_000, previousUnitPrice: 45_000, priceChange: "INCREASED", netLineTotal: 50_000, issues: [{ code: "PRICE_INCREASED", severity: "ACK_REQUIRED", cartItemId: "l-1" }] }],
      totals: { ...pricing().totals, grandTotal: 50_000 },
    });
    const { api, user, router } = renderAdmin(
      PATH,
      base({
        "POST /branches/b-q1/orders": () => {
          attempt += 1;
          if (attempt === 1)
            return new Response(JSON.stringify({ status: 422, code: "PRICING_ACK_REQUIRED", pricing: repriced }), {
              status: 422,
              headers: { "Content-Type": "application/problem+json" },
            });
          return json(placed, 201);
        },
        "GET /branches/b-q1/orders/o-9": () => json(anOrderDetail({ orderId: "o-9" })),
      }),
      staff(),
    );
    await fillOrder(user);
    const preview = within(screen.getByRole("region", { name: "Xem trước" }));
    await user.click(preview.getByRole("button", { name: "Tạo đơn" }));

    expect(await preview.findByText(/Giá vừa thay đổi so với lần xem trước/)).toBeInTheDocument();
    expect(preview.getByText("Giá Matcha latte vừa tăng: 45.000 ₫ → 50.000 ₫.")).toBeInTheDocument();
    await user.click(preview.getByRole("button", { name: "Tạo đơn với giá mới" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/branches/b-q1/orders/o-9"));

    const creates = api.calls.filter((c) => c.route === "POST /branches/b-q1/orders");
    expect(creates.map((c) => (c.body as { acknowledgedFingerprint: string }).acknowledgedFingerprint)).toEqual(["fp-1", "fp-2"]);
  });

  it("explains a blocked order", async () => {
    const { user } = renderAdmin(
      PATH,
      base({ "POST /branches/b-q1/orders": () => problem(503, "SERVICE_UNAVAILABLE") }),
      staff(),
    );
    await fillOrder(user);
    const preview = within(screen.getByRole("region", { name: "Xem trước" }));
    await user.click(preview.getByRole("button", { name: "Tạo đơn" }));
    expect(await preview.findByText(/^Chưa tạo được đơn: /)).toBeInTheDocument();
  });

  it("offers the screen only with ORDER_CREATE_ON_BEHALF", async () => {
    renderAdmin(PATH, base(), staff([]));
    expect(await screen.findByText("Bạn không có quyền xem màn này ở phạm vi đang chọn.")).toBeInTheDocument();
  });
});
