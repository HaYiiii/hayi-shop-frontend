import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";
import { type Page, expect, test } from "@playwright/test";
import { anOrder } from "../src/features/order/test/order";

/**
 * FE #210 (D3o 4c, 5d, 5e, 7f; API 03 §1–§3; Decisions BT1–BT3, BU8): a signed-in Customer holds a coupon on the
 * cart, sees it applied at checkout, and, when it runs out while ordering, orders without it; the order keeps its
 * discounts. A mock of the Customer and public API runs on :8092.
 *
 * Run alone with that origin (stop any dev server on :3000 first):
 * `HAYI_API_ORIGIN=http://localhost:8092 pnpm --filter @hayi/customer-web e2e coupon-checkout`
 */

const MOCK_PORT = 8092;
test.skip(process.env.HAYI_API_ORIGIN !== `http://localhost:${MOCK_PORT}`, `needs HAYI_API_ORIGIN=http://localhost:${MOCK_PORT}`);

/** Set E2E_SCREENSHOTS=<dir> to keep one screenshot per screen (design comparison in the PR). */
async function snap(page: Page, name: string, fullPage = true) {
  const dir = process.env.E2E_SCREENSHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage });
}

const tomorrow = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(Date.now() + 86_400_000));

const branch = {
  branchId: "b-q1",
  branchCode: "Q1-LELOI",
  name: "Quận 1 · Lê Lợi",
  address: { line: "1 Lê Lợi", ward: null, district: "Quận 1", province: "TP.HCM" },
  location: null,
  phone: "02812345678",
  timezone: "Asia/Ho_Chi_Minh",
  openNow: true,
  todayHours: [{ open: "07:00", close: "22:00" }],
  fulfillmentTypes: ["PICKUP"],
  earliestPickupAt: null,
};

const items = [
  { cartItemId: "ci-1", productId: "p-1", productName: "Matcha latte đá", variantId: "v-m", variantName: "M", options: [], note: null, quantity: 2, unitPrice: 55000, lineTotal: 110000, issues: [] },
  { cartItemId: "ci-2", productId: "p-2", productName: "Bánh mochi trà xanh", variantId: "v-1", variantName: null, options: [], note: null, quantity: 1, unitPrice: 20000, lineTotal: 20000, issues: [] },
];

type Reason = "COUPON_INVALID" | "COUPON_NOT_ELIGIBLE" | "COUPON_USAGE_EXHAUSTED";

/** What the mock does with the coupon: apply it, refuse it with a reason, or let it run out at Create Order. */
const state = {
  code: null as string | null,
  refuse: null as Reason | null,
  /** Create Order answers PROMOTION_USAGE_EXHAUSTED once; afterwards the preview says it ran out. */
  runOut: false,
  ranOut: false,
  orders: [] as Record<string, unknown>[],
};

const cart = () => ({
  cartId: "cart-1",
  branchId: "b-q1",
  version: 3,
  items,
  couponCode: state.code,
  provisionalSubtotal: 130000,
  hasBlockingIssues: false,
  updatedAt: new Date().toISOString(),
});

const store = { method: "PAY_AT_STORE", prepaymentRequirement: "NOT_REQUIRED", requiredPrepaymentAmount: 0, paymentDueInMinutes: null };

function preview(body: { couponAppliedBefore?: boolean; fulfillment: { requestedDate: string; slotStart: string } }) {
  const reason: Reason | null = state.ranOut ? "COUPON_USAGE_EXHAUSTED" : state.refuse;
  const coupon = state.code ? { code: state.code, status: reason ? "NOT_APPLIED" : "APPLIED", reason } : null;
  const applied = coupon?.status === "APPLIED";
  // BT2: a coupon lost after it applied needs agreement; otherwise it is information.
  const severity = reason && body.couponAppliedBefore ? "ACK_REQUIRED" : "INFO";
  return {
    pricingResult: severity === "ACK_REQUIRED" ? "REQUIRES_ACKNOWLEDGMENT" : "VALID",
    fingerprint: `f-${state.code ?? "none"}-${reason ?? "ok"}`,
    cartVersion: 3,
    lines: [
      { cartItemId: "ci-1", quantity: 2, unitPrice: 55000, previousUnitPrice: 55000, priceChange: "UNCHANGED", grossLineTotal: 110000, productDiscountAmount: 10000, orderDiscountAllocated: applied ? 10000 : 0, netLineTotal: applied ? 90000 : 100000, issues: [] },
      { cartItemId: "ci-2", quantity: 1, unitPrice: 20000, previousUnitPrice: 20000, priceChange: "UNCHANGED", grossLineTotal: 20000, productDiscountAmount: 0, orderDiscountAllocated: applied ? 2000 : 0, netLineTotal: applied ? 18000 : 20000, issues: [] },
    ],
    appliedPromotions: [
      { promotionId: "pr-auto", name: "Matcha latte giảm 5.000 ₫", scope: "PRODUCT", amount: 10000, viaCoupon: false },
      ...(applied ? [{ promotionId: "pr-code", name: "Giảm 10% đơn đầu tiên", scope: "ORDER", amount: 12000, viaCoupon: true }] : []),
    ],
    coupon,
    totals: { grossProductSubtotal: 130000, productDiscountTotal: 10000, orderDiscountTotal: applied ? 12000 : 0, deliveryFee: 0, deliveryDiscountTotal: 0, grandTotal: applied ? 108000 : 120000 },
    fulfillment: { status: "OK", requestedDate: body.fulfillment.requestedDate, slotStart: body.fulfillment.slotStart, slotEnd: null },
    recipient: { name: "Ngọc Hà", phone: "0901234567" },
    payment: store,
    availablePaymentMethods: [store],
    issues: reason ? [{ code: reason, severity, cartItemId: null }] : [],
  };
}

const placedOrder = anOrder({
  fulfillment: { type: "PICKUP", timing: "SCHEDULED", requestedDate: tomorrow, slotStart: "09:00", slotEnd: "09:30" },
  items: [
    { ...anOrder().items[0]!, productDiscountAmount: 10000, orderDiscountAllocated: 0, netLineTotal: 100000 },
    { ...anOrder().items[0]!, orderItemId: "oi-2", lineNo: 2, productName: "Bánh mochi trà xanh", variantName: null, options: [], quantity: 1, unitPrice: 20000, grossLineTotal: 20000, netLineTotal: 20000 },
  ],
  discounts: [{ promotionName: "Matcha latte giảm 5.000 ₫", scope: "PRODUCT", amount: 10000 }],
  totals: { grossProductSubtotal: 130000, productDiscountTotal: 10000, orderDiscountTotal: 0, deliveryFee: 0, deliveryDiscountTotal: 0, grandTotal: 120000 },
  payment: { paymentId: "p-1", method: "PAY_AT_STORE", settlementStatus: "UNPAID", workflowState: "NONE", payableAmount: 120000, paidAmount: 0, refundedAmount: 0, outstandingAmount: 120000 },
});

let server: Server;

async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://mock");
  const json = (status: number, body: unknown, type = "application/json") => {
    res.writeHead(status, { "Content-Type": type });
    res.end(JSON.stringify(body));
  };
  const read = async <T>(): Promise<T> => {
    let text = "";
    for await (const chunk of req) text += String(chunk);
    return JSON.parse(text || "{}") as T;
  };
  const path = url.pathname;
  if (path === "/api/public/v1/branches") return json(200, { items: [branch] });
  if (path === "/api/public/v1/branches/b-q1") return json(200, { ...branch, weeklyHours: [], overrides: [] });
  if (path === "/api/public/v1/branches/b-q1/fulfillment/slots") {
    return json(200, {
      branchId: "b-q1",
      fulfillmentType: "PICKUP",
      timezone: "Asia/Ho_Chi_Minh",
      asapAvailable: false,
      days: [{ date: tomorrow, isOpen: true, slots: [{ slotStart: "09:00", slotEnd: "09:30", status: "AVAILABLE" }, { slotStart: "09:30", slotEnd: "10:00", status: "AVAILABLE" }] }],
    });
  }
  const api = path.replace("/api/customer/v1", "");
  if (api === "/auth/me") return json(200, { userId: "u", customerId: "c", displayName: "Ngọc Hà", phoneMasked: "+8490*****567" });
  if (api === "/carts") return json(200, { items: [{ cartId: "cart-1", branchId: "b-q1", itemCount: 3, updatedAt: new Date().toISOString() }] });
  if (api === "/branches/b-q1/cart") return json(200, cart());
  if (api === "/branches/b-q1/cart/coupon") {
    if (req.method === "DELETE") state.code = null;
    else {
      const { couponCode } = await read<{ couponCode: string }>();
      if (!/^[A-Za-z0-9_-]{3,64}$/.test(couponCode)) return json(400, { status: 400, code: "VALIDATION_FAILED" }, "application/problem+json");
      state.code = couponCode.toUpperCase();
    }
    return json(200, cart());
  }
  if (api === "/branches/b-q1/checkout/preview") return json(200, preview(await read()));
  if (api === "/orders" && req.method === "POST") {
    const body = await read<Record<string, unknown>>();
    state.orders.push(body);
    if (state.runOut && state.code && !state.ranOut) {
      state.ranOut = true;
      return json(422, { status: 422, code: "PROMOTION_USAGE_EXHAUSTED" }, "application/problem+json");
    }
    return json(201, {
      orderId: placedOrder.orderId,
      orderCode: placedOrder.orderCode,
      status: "PENDING",
      grandTotal: 120000,
      payment: { paymentId: "p-1", method: "PAY_AT_STORE", settlementStatus: "UNPAID", requiredPrepaymentAmount: 0, paymentDueAt: null, nextAction: null },
    });
  }
  if (api === `/orders/${placedOrder.orderId}`) return json(200, placedOrder);
  if (api === `/orders/${placedOrder.orderId}/payment`) return json(404, { status: 404, code: "NOT_FOUND" }, "application/problem+json");
  json(404, { status: 404, code: "NOT_FOUND" });
}

test.beforeAll(async () => {
  server = createServer((req, res) => void handle(req, res));
  await new Promise<void>((resolve) => server.listen(MOCK_PORT, resolve));
});

test.afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test.beforeEach(() => Object.assign(state, { code: null, refuse: null, runOut: false, ranOut: false, orders: [] }));

test("Customer: holds a coupon on the cart, sees it applied, and orders without it once it ran out", async ({ page }) => {
  await page.goto(`/b/${branch.branchCode}/cart`);
  const cartCoupon = page.getByRole("region", { name: "Mã giảm giá" });
  await cartCoupon.getByRole("textbox", { name: "Mã giảm giá" }).fill("a!");
  await cartCoupon.getByRole("button", { name: "Áp dụng" }).click();
  await expect(cartCoupon).toContainText("Mã chỉ gồm chữ, số, dấu - hoặc _, dài 3 đến 64 ký tự.");
  await cartCoupon.getByRole("textbox", { name: "Mã giảm giá" }).fill("hayi10");
  await cartCoupon.getByRole("button", { name: "Áp dụng" }).click();
  await expect(cartCoupon).toContainText("HAYI10");
  await expect(cartCoupon).toContainText("đã gắn vào giỏ");
  await snap(page, "4c-cart-coupon");

  state.runOut = true;
  await page.getByRole("link", { name: "Tiếp tục đặt đơn" }).click();
  const coupon = page.getByRole("region", { name: "Mã giảm giá" });
  await expect(coupon).toContainText("đã áp");
  const money = page.getByRole("region", { name: "Tiền đơn" });
  await expect(money).toContainText("· mã HAYI10");
  await expect(money).toContainText("· tự động");
  await expect(page.getByText(/Bạn tiết kiệm 22\.000\s₫/)).toBeVisible();
  await snap(page, "5d-checkout-coupon");

  await page.getByRole("button", { name: "Đặt đơn" }).click();
  const sheet = page.getByRole("dialog", { name: "Mã vừa hết lượt dùng" });
  const again = sheet.getByRole("button", { name: /Đặt không dùng mã · 120\.000\s₫/ });
  await expect(again).toBeVisible();
  await expect(sheet).toContainText(/thay vì 108\.000\s₫/);
  await snap(page, "5e-used-up-sheet", false);
  await again.click();

  await expect(page).toHaveURL(new RegExp(`/orders/${placedOrder.orderId}\\?placed=1$`));
  expect(state.orders).toEqual([expect.objectContaining({ expectedGrandTotal: 108000 }), expect.objectContaining({ expectedGrandTotal: 120000 })]);
  expect(state.code).toBeNull();
  const orderMoney = page.getByRole("region", { name: "Tiền đơn" });
  await expect(orderMoney).toContainText("Matcha latte giảm 5.000 ₫");
  await expect(orderMoney).toContainText("Mức giảm được giữ đúng như lúc đặt");
  await expect(page.getByRole("region", { name: "Món" })).toContainText(/Giảm theo món −10\.000\s₫/);
  await snap(page, "7f-order-discounts");
});

test("Customer: a coupon that does not apply is information; one lost after it applied needs agreement", async ({ page }) => {
  state.code = "HAYI10";
  state.refuse = "COUPON_NOT_ELIGIBLE";
  await page.goto(`/b/${branch.branchCode}/checkout`);
  const coupon = page.getByRole("region", { name: "Mã giảm giá" });
  await expect(coupon).toContainText("chưa áp được");
  await expect(coupon.getByRole("status")).toHaveText("Mã HAYI10 chưa áp được cho đơn này. Bạn vẫn đặt đơn được, không giảm theo mã.");
  await expect(page.getByRole("button", { name: "Đặt đơn" })).toBeEnabled();
  await snap(page, "5d-checkout-coupon-not-eligible");

  // Applies now; then runs out before the next preview (another pickup time): the new total needs agreement.
  state.refuse = null;
  await page.getByRole("button", { name: "09:30" }).click();
  await expect(coupon).toContainText("đã áp");
  state.ranOut = true;
  await page.getByRole("button", { name: "09:00" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "không còn áp được" })).toContainText(/tăng từ 108\.000\s₫ lên 120\.000\s₫/);
  await expect(page.getByRole("button", { name: "Đặt đơn" })).toBeDisabled();
  await snap(page, "5e-checkout-coupon-lost");
  await page.getByRole("checkbox", { name: "Tôi đồng ý đặt với tổng mới" }).check();
  await page.getByRole("button", { name: "Đặt đơn" }).click();
  await expect(page).toHaveURL(new RegExp(`/orders/${placedOrder.orderId}`));
  expect(state.orders).toEqual([expect.objectContaining({ acknowledgedFingerprint: "f-HAYI10-COUPON_USAGE_EXHAUSTED", expectedGrandTotal: 120000 })]);
});
