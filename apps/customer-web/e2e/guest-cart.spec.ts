import { type Server, createServer } from "node:http";
import { type Page, expect, test } from "@playwright/test";
import { aMenu } from "../src/features/menu/test/menu";
import { aProductDetail } from "../src/features/product/test/product";

/**
 * FE #82 (D3a screens 2, 3, 4): a guest adds a product to the cart and sees it priced, against a mocked public API.
 * Menu and product pages are Server Components, so the Next.js server must call the mock too: run with
 * `HAYI_API_ORIGIN=http://localhost:8090` (see e2e/README.md). Set E2E_SCREENSHOTS=<dir> to keep screenshots.
 */

const MOCK_PORT = 8090;
test.skip(process.env.HAYI_API_ORIGIN !== `http://localhost:${MOCK_PORT}`, `needs HAYI_API_ORIGIN=http://localhost:${MOCK_PORT}`);

const branch = {
  branchId: "b-q1",
  branchCode: "Q1-LELOI",
  name: "Quận 1 · Lê Lợi",
  address: { line: "12 Lê Lợi", ward: "Bến Nghé", district: "Quận 1" },
  openNow: true,
  earliestPickupAt: null,
};

type ResolveBody = { lines: { ref: string; variantId: string; optionItemIds: string[]; quantity: number }[] };

/** Prices like the server: size + extras, × quantity. */
function resolve(body: ResolveBody) {
  const product = aProductDetail();
  const items = product.optionGroups.flatMap((g) => g.items);
  return {
    fingerprint: "e2e",
    lines: body.lines.map((line) => {
      const unit =
        (product.variants.find((v) => v.variantId === line.variantId)?.price ?? 0) +
        items.filter((i) => line.optionItemIds.includes(i.optionItemId)).reduce((sum, i) => sum + i.extraPrice, 0);
      return { ref: line.ref, valid: true, normalizedOptionItemIds: line.optionItemIds, unitPrice: unit, lineTotal: unit * line.quantity, issues: [] };
    }),
  };
}

/** Today and tomorrow in Branch time, with a few pickup slots. */
function pickupSlots() {
  const day = (offset: number) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + offset * 86_400_000));
  return {
    branchId: "b-q1",
    fulfillmentType: "PICKUP",
    timezone: "Asia/Ho_Chi_Minh",
    asapAvailable: false,
    days: [
      { date: day(0), isOpen: true, slots: [{ slotStart: "23:30", slotEnd: "23:59", status: "FULL" }] },
      { date: day(1), isOpen: true, slots: [{ slotStart: "09:00", slotEnd: "09:30", status: "AVAILABLE" }, { slotStart: "09:30", slotEnd: "10:00", status: "NEARLY_FULL" }] },
    ],
  };
}

let server: Server;
const resolved: ResolveBody[] = [];
/** The `at` of each menu request (FE #85). */
const menuAts: (string | null)[] = [];

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://mock").pathname.replace("/api/public/v1", "");
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.method === "POST" && path === "/branches/b-q1/catalog/resolve") {
      let raw = "";
      req.on("data", (chunk) => (raw += chunk));
      req.on("end", () => {
        const body = JSON.parse(raw) as ResolveBody;
        resolved.push(body);
        send(200, resolve(body));
      });
      return;
    }
    if (path === "/branches") return send(200, { items: [branch] });
    if (path === "/branches/b-q1/menu") {
      menuAts.push(new URL(req.url ?? "/", "http://mock").searchParams.get("at"));
      return send(200, aMenu());
    }
    if (path === "/branches/b-q1/products/matcha-latte-nong") return send(200, aProductDetail());
    if (path === "/branches/b-q1/fulfillment/slots") return send(200, pickupSlots());
    send(404, { status: 404, code: "NOT_FOUND" });
  });
  await new Promise<void>((done) => server.listen(MOCK_PORT, done));
});

test.afterAll(async () => {
  await new Promise((done) => server.close(done));
});

async function snap(page: Page, name: string) {
  const dir = process.env.E2E_SCREENSHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}

test("Guest: adds a product to the cart and sees it priced by the server", async ({ page }) => {
  // Fixture images live on a host that does not exist.
  await page.route("https://cdn.hayi.test/**", (route) => route.fulfill({ status: 204 }));
  await page.goto("/b/Q1-LELOI/menu");
  await expect(page.getByRole("link", { name: /^Giỏ hàng/ })).toHaveCount(0);

  await page.getByRole("link", { name: /^Matcha latte nóng/ }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Matcha latte nóng" })).toBeVisible();
  await page.getByRole("group", { name: "Thêm" }).getByRole("checkbox", { name: /Thêm 1 shot matcha/ }).check();
  await page.getByRole("button", { name: "Tăng số lượng" }).click();
  const add = page.getByRole("button", { name: /^Thêm vào giỏ 130\.000\s₫$/ });
  await expect(add).toBeVisible();
  await snap(page, "3-product-add");
  await add.click();

  await expect(page).toHaveURL(/\/b\/Q1-LELOI\/cart$/);
  await expect(page.getByRole("heading", { level: 1, name: "Giỏ hàng" })).toBeVisible();
  const item = page.getByRole("article", { name: "Matcha latte nóng" });
  await expect(item.getByText("M · Sữa tươi · Thêm 1 shot matcha")).toBeVisible();
  await expect(item.getByText(/^130\.000\s₫$/)).toBeVisible();
  await expect(page.getByText("Tạm tính (2 món)")).toBeVisible();
  await snap(page, "4-cart");

  await item.getByRole("button", { name: "Thêm 1 Matcha latte nóng" }).click();
  await expect(item.getByText(/^195\.000\s₫$/)).toBeVisible();
  expect(resolved.at(-1)?.lines.map((l) => l.quantity)).toEqual([3]);
  await expect(page.getByRole("link", { name: "Tiếp tục đặt đơn" })).toHaveAttribute("href", "/login?next=%2Fb%2FQ1-LELOI%2Fcart");

  // Back on the menu, the cart follows the customer (kept on this device for the Branch).
  await page.getByRole("link", { name: "Quay lại menu" }).click();
  await expect(page.getByRole("link", { name: /^Giỏ hàng · 3 món 195\.000\s₫$/ })).toBeVisible();
  await snap(page, "2-menu-cart-button");
});

test("Guest: adds a product, signs in, and the cart joins the account's cart (FE #83)", async ({ page }) => {
  await page.route("https://cdn.hayi.test/**", (route) => route.fulfill({ status: 204 }));
  let signedIn = false;
  let merged: unknown = null;
  const serverItem = {
    cartItemId: "ci-1",
    productId: "p-hot",
    productName: "Matcha latte nóng",
    variantId: "v-m",
    variantName: "M",
    options: [{ optionItemId: "i-fresh", optionGroupName: "Loại sữa", optionItemName: "Sữa tươi", extraPrice: 0 }],
    note: null,
    quantity: 1,
    unitPrice: 55000,
    lineTotal: 55000,
    issues: [],
  };
  const cart = () => ({
    cartId: merged ? "cart-1" : null,
    branchId: "b-q1",
    version: merged ? 1 : 0,
    items: merged ? [serverItem] : [],
    couponCode: null,
    provisionalSubtotal: merged ? 55000 : 0,
    hasBlockingIssues: false,
    updatedAt: merged ? "2026-12-01T02:00:00Z" : null,
  });
  await page.route("**/api/customer/v1/**", async (route) => {
    const request = route.request();
    const key = `${request.method()} ${new URL(request.url()).pathname.replace("/api/customer/v1", "")}`;
    const problem = (status: number, code: string) =>
      route.fulfill({ status, contentType: "application/problem+json", body: JSON.stringify({ status, code }) });
    if (key === "GET /auth/me") {
      return signedIn ? route.fulfill({ json: { userId: "u", customerId: "c", displayName: "Lan", phoneMasked: "+8490*****567" } }) : problem(401, "AUTH_REQUIRED");
    }
    if (key === "POST /auth/refresh") return problem(401, "AUTH_REQUIRED");
    if (key === "POST /auth/login") {
      signedIn = true;
      return route.fulfill({ json: { verificationRequired: false, challengeId: null }, headers: { "Set-Cookie": "hy_c_csrf=e2e-token; Path=/; SameSite=Lax" } });
    }
    if (key === "POST /branches/b-q1/cart/merge") {
      merged = request.postDataJSON();
      const ref = (merged as { lines: { ref: string }[] }).lines[0]?.ref ?? "";
      return route.fulfill({ json: { cart: cart(), mergeResults: [{ ref, result: "ADDED", cartItemId: "ci-1" }] } });
    }
    if (key === "GET /branches/b-q1/cart") return route.fulfill({ json: cart() });
    if (key === "GET /carts") return route.fulfill({ json: { items: merged ? [{ cartId: "cart-1", branchId: "b-q1", itemCount: 1, updatedAt: "2026-12-01T02:00:00Z" }] : [] } });
    return problem(404, "NOT_FOUND");
  });

  await page.goto("/b/Q1-LELOI/p/matcha-latte-nong");
  await page.getByRole("button", { name: /^Thêm vào giỏ 55\.000\s₫$/ }).click();
  await expect(page).toHaveURL(/\/b\/Q1-LELOI\/cart$/);
  await expect(page.getByRole("article", { name: "Matcha latte nóng" })).toBeVisible();

  await page.getByRole("link", { name: "Tiếp tục đặt đơn" }).click();
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.getByLabel("Số điện thoại").fill("0901 234 567");
  await page.getByLabel("Mật khẩu").fill("mat khau dung");
  await page.getByRole("button", { name: "Đăng nhập" }).click();

  // Back on the cart, now the account's: this device's cart was merged once and cleared.
  await expect(page).toHaveURL(/\/b\/Q1-LELOI\/cart$/);
  const item = page.getByRole("article", { name: "Matcha latte nóng" });
  await expect(item.getByText(/^55\.000\s₫$/)).toBeVisible();
  await snap(page, "4-cart-signed-in");
  expect(merged).toEqual({
    lines: [{ ref: expect.stringMatching(/^l-/), productId: "p-hot", variantId: "v-m", optionItemIds: ["i-fresh"], quantity: 1, note: null }],
  });
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("hayi.cart.")))).toEqual([]);
});

test("Signed in: from the cart to checkout, previews the first open slot and agrees to a price increase (FE #84)", async ({ page }) => {
  const previews: { fulfillment: { requestedDate: string; slotStart: string } }[] = [];
  const cart = {
    cartId: "cart-1",
    branchId: "b-q1",
    version: 2,
    items: [
      { cartItemId: "ci-1", productId: "p-hot", productName: "Matcha latte nóng", variantId: "v-m", variantName: "M", options: [], note: null, quantity: 2, unitPrice: 70000, lineTotal: 140000, issues: [] },
    ],
    couponCode: null,
    provisionalSubtotal: 140000,
    hasBlockingIssues: false,
    updatedAt: "2026-12-01T02:00:00Z",
  };
  await page.route("**/api/customer/v1/**", async (route) => {
    const request = route.request();
    const key = `${request.method()} ${new URL(request.url()).pathname.replace("/api/customer/v1", "")}`;
    if (key === "GET /auth/me") return route.fulfill({ json: { userId: "u", customerId: "c", displayName: "Ngọc Hà", phoneMasked: "+8490*****567" } });
    if (key === "GET /branches/b-q1/cart") return route.fulfill({ json: cart });
    if (key === "GET /carts") return route.fulfill({ json: { items: [{ cartId: "cart-1", branchId: "b-q1", itemCount: 2, updatedAt: cart.updatedAt }] } });
    if (key === "POST /branches/b-q1/checkout/preview") {
      const body = request.postDataJSON() as (typeof previews)[number];
      previews.push(body);
      const f = body.fulfillment;
      return route.fulfill({
        json: {
          pricingResult: "REQUIRES_ACKNOWLEDGMENT",
          fingerprint: `fp-${f.requestedDate}-${f.slotStart}`,
          cartVersion: 2,
          lines: [{ cartItemId: "ci-1", quantity: 2, unitPrice: 70000, previousUnitPrice: 65000, priceChange: "INCREASED", grossLineTotal: 140000, productDiscountAmount: 0, orderDiscountAllocated: 0, netLineTotal: 140000, issues: [{ code: "PRICE_INCREASED", severity: "ACK_REQUIRED", cartItemId: "ci-1" }] }],
          appliedPromotions: [],
          coupon: null,
          totals: { grossProductSubtotal: 140000, productDiscountTotal: 0, orderDiscountTotal: 0, deliveryFee: 0, deliveryDiscountTotal: 0, grandTotal: 140000 },
          fulfillment: { status: "OK", requestedDate: f.requestedDate, slotStart: f.slotStart, slotEnd: "09:30" },
          recipient: { name: "Ngọc Hà", phone: "0901234567" },
          payment: { method: "PAY_AT_STORE", prepaymentRequirement: "NOT_REQUIRED", requiredPrepaymentAmount: 0 },
          availablePaymentMethods: [{ method: "PAY_AT_STORE", prepaymentRequirement: "NOT_REQUIRED", requiredPrepaymentAmount: 0 }],
          issues: [{ code: "PRICE_INCREASED", severity: "ACK_REQUIRED", cartItemId: "ci-1" }],
        },
      });
    }
    return route.fulfill({ status: 404, contentType: "application/problem+json", body: JSON.stringify({ status: 404, code: "NOT_FOUND" }) });
  });

  await page.goto("/b/Q1-LELOI/cart");
  await page.getByRole("link", { name: "Tiếp tục đặt đơn" }).click();
  await expect(page).toHaveURL(/\/b\/Q1-LELOI\/checkout$/);
  await expect(page.getByRole("heading", { level: 1, name: "Đặt đơn · lấy tại quầy" })).toBeVisible();

  // Today has no open slot: the first open one is tomorrow 09:00.
  await expect(page.getByRole("button", { name: "09:00" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/^140\.000\s₫$/)).toBeVisible();
  await expect(page.getByText("Ngọc Hà · 0901234567")).toBeVisible();
  const agree = page.getByRole("checkbox", { name: "Tôi đồng ý với giá mới" });
  await agree.check();
  await snap(page, "5-checkout");
  expect(previews[0]?.fulfillment.slotStart).toBe("09:00");

  await page.getByRole("button", { name: "09:30" }).click();
  await expect.poll(() => previews.at(-1)?.fulfillment.slotStart).toBe("09:30");
  // A new preview needs agreeing again.
  await expect(agree).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Đặt đơn" })).toBeDisabled();
});

test("Guest: picks a pickup time from the menu chip; the menu is evaluated then (FE #85)", async ({ page }) => {
  await page.route("https://cdn.hayi.test/**", (route) => route.fulfill({ status: 204 }));
  await page.goto("/b/Q1-LELOI/menu");
  await page.getByRole("button", { name: /^Lấy sớm nhất|^Hôm nay hết nhận đơn/ }).click();

  const sheet = page.getByRole("dialog", { name: "Giờ lấy" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: /^Mai / }).click();
  await sheet.getByRole("button", { name: "09:30 · sắp đầy" }).click();
  await snap(page, "2c-pickup-sheet");
  const before = menuAts.length;
  await sheet.getByRole("button", { name: /^Lấy lúc 09:30 · Mai / }).click();

  // The page renders again with the chosen time on the chip and in the menu request.
  await expect(page.getByRole("button", { name: /^Lấy 09:30 · Mai / })).toBeVisible();
  await expect.poll(() => menuAts.length).toBeGreaterThan(before);
  expect(menuAts.at(-1)).toMatch(/T02:30:00\.000Z$/);
});

test("Signed in: places the order (one order even after a 503 and a retry) and lands on the order screen (FE #93)", async ({ page }) => {
  const orderKeys: (string | null)[] = [];
  const cart = {
    cartId: "cart-1",
    branchId: "b-q1",
    version: 2,
    items: [
      { cartItemId: "ci-1", productId: "p-hot", productName: "Matcha latte nóng", variantId: "v-m", variantName: "M", options: [], note: null, quantity: 2, unitPrice: 55000, lineTotal: 110000, issues: [] },
    ],
    couponCode: null,
    provisionalSubtotal: 110000,
    hasBlockingIssues: false,
    updatedAt: "2026-12-01T02:00:00Z",
  };
  const order = {
    orderId: "o-1",
    orderCode: "HY261202K7Q2M",
    orderType: "INDIVIDUAL",
    source: "CUSTOMER_WEB",
    branch: { branchId: "b-q1", name: "Quận 1 · Lê Lợi", timezone: "Asia/Ho_Chi_Minh" },
    status: "PENDING",
    fulfillment: { type: "PICKUP", timing: "SCHEDULED", requestedDate: "2026-12-02", slotStart: "09:00", slotEnd: "09:30" },
    recipient: { name: "Ngọc Hà", phone: "0901234567" },
    customerNote: null,
    items: [{ orderItemId: "oi-1", lineNo: 1, productName: "Matcha latte nóng", variantName: "M", options: [], note: null, quantity: 2, unitPrice: 55000, grossLineTotal: 110000, productDiscountAmount: 0, orderDiscountAllocated: 0, netLineTotal: 110000, participant: null }],
    discounts: [],
    totals: { grossProductSubtotal: 110000, productDiscountTotal: 0, orderDiscountTotal: 0, deliveryFee: 0, deliveryDiscountTotal: 0, grandTotal: 110000 },
    payment: { paymentId: "p-1", method: "PAY_AT_STORE", settlementStatus: "UNPAID", workflowState: "NONE", payableAmount: 110000, paidAmount: 0, refundedAmount: 0, outstandingAmount: 110000 },
    timeline: [{ status: "PENDING", at: new Date().toISOString() }],
    pendingRevision: null,
    allowedActions: ["CANCEL"],
    selfCancelDeadline: null,
    version: 1,
  };
  await page.route("**/api/customer/v1/**", async (route) => {
    const request = route.request();
    const key = `${request.method()} ${new URL(request.url()).pathname.replace("/api/customer/v1", "")}`;
    if (key === "GET /auth/me") return route.fulfill({ json: { userId: "u", customerId: "c", displayName: "Ngọc Hà", phoneMasked: "+8490*****567" } });
    if (key === "GET /branches/b-q1/cart") return route.fulfill({ json: cart });
    if (key === "GET /carts") return route.fulfill({ json: { items: [] } });
    if (key === "POST /branches/b-q1/checkout/preview") {
      const f = (request.postDataJSON() as { fulfillment: { requestedDate: string; slotStart: string } }).fulfillment;
      return route.fulfill({
        json: {
          pricingResult: "VALID",
          fingerprint: "fp",
          cartVersion: 2,
          lines: [{ cartItemId: "ci-1", quantity: 2, unitPrice: 55000, previousUnitPrice: 55000, priceChange: "UNCHANGED", grossLineTotal: 110000, productDiscountAmount: 0, orderDiscountAllocated: 0, netLineTotal: 110000, issues: [] }],
          appliedPromotions: [],
          coupon: null,
          totals: { grossProductSubtotal: 110000, productDiscountTotal: 0, orderDiscountTotal: 0, deliveryFee: 0, deliveryDiscountTotal: 0, grandTotal: 110000 },
          fulfillment: { status: "OK", requestedDate: f.requestedDate, slotStart: f.slotStart, slotEnd: "09:30" },
          recipient: { name: "Ngọc Hà", phone: "0901234567" },
          payment: { method: "PAY_AT_STORE", prepaymentRequirement: "NOT_REQUIRED", requiredPrepaymentAmount: 0 },
          availablePaymentMethods: [{ method: "PAY_AT_STORE", prepaymentRequirement: "NOT_REQUIRED", requiredPrepaymentAmount: 0 }],
          issues: [],
        },
      });
    }
    if (key === "POST /orders") {
      orderKeys.push(await request.headerValue("Idempotency-Key"));
      if (orderKeys.length === 1) return route.fulfill({ status: 503, contentType: "application/problem+json", body: JSON.stringify({ status: 503, code: "SERVICE_UNAVAILABLE" }) });
      return route.fulfill({
        status: 201,
        headers: { "Idempotent-Replayed": "false" },
        json: { orderId: "o-1", orderCode: order.orderCode, status: "PENDING", grandTotal: 110000, payment: { paymentId: "p-1", method: "PAY_AT_STORE", settlementStatus: "UNPAID", requiredPrepaymentAmount: 0, paymentDueAt: null, nextAction: null } },
      });
    }
    if (key === "GET /orders/o-1") return route.fulfill({ json: order });
    return route.fulfill({ status: 404, contentType: "application/problem+json", body: JSON.stringify({ status: 404, code: "NOT_FOUND" }) });
  });

  await page.goto("/b/Q1-LELOI/checkout");
  await expect(page.getByText(/^110\.000\s₫$/)).toBeVisible();
  await page.getByRole("button", { name: "Đặt đơn" }).click();
  await expect(page.getByText("Chưa kết nối được tới tiệm")).toBeVisible();
  await snap(page, "5b-retry");
  await page.getByRole("button", { name: "Thử lại" }).click();

  await expect(page).toHaveURL(/\/orders\/o-1\?placed=1$/);
  await expect(page.getByRole("heading", { level: 1, name: "Đơn HY261202K7Q2M" })).toBeVisible();
  await expect(page.getByText("Đã đặt đơn. Tiệm sẽ xác nhận trong ít phút.")).toBeVisible();
  await snap(page, "7b-order");
  expect(orderKeys).toHaveLength(2);
  expect(orderKeys[1]).toBe(orderKeys[0]);
});

test("Signed in: Đơn của tôi from the tab bar, more pages, then one order (FE #94)", async ({ page }) => {
  const summary = (id: string, status: string, requestedDate: string) => ({
    orderId: id,
    orderCode: `HY2612${id.toUpperCase()}`,
    branchName: "Quận 1 · Lê Lợi",
    status,
    requestedDate,
    slotStart: "15:00",
    grandTotal: 110000,
    itemCount: 2,
    paymentSettlementStatus: "UNPAID",
  });
  await page.route("**/api/customer/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const key = `${request.method()} ${url.pathname.replace("/api/customer/v1", "")}`;
    if (key === "GET /auth/me") return route.fulfill({ json: { userId: "u", customerId: "c", displayName: "Ngọc Hà", phoneMasked: "+8490*****567" } });
    if (key === "GET /me/profile") return route.fulfill({ json: { customerId: "c", displayName: "Ngọc Hà", phoneMasked: "+8490*****567", loyalty: null }, headers: { ETag: '"1"' } });
    if (key === "GET /auth/sessions") return route.fulfill({ json: { items: [] } });
    if (key === "GET /orders") {
      const cursor = url.searchParams.get("cursor");
      return route.fulfill({
        json: cursor
          ? { items: [summary("p1", "COMPLETED", "2026-11-28")], page: { nextCursor: null, limit: 20 } }
          : { items: [summary("a1", "PENDING", "2099-12-02")], page: { nextCursor: "c-2", limit: 20 } },
      });
    }
    if (key === "GET /orders/a1") {
      return route.fulfill({
        json: {
          orderId: "a1", orderCode: "HY2612A1", orderType: "INDIVIDUAL", source: "CUSTOMER_WEB",
          branch: { branchId: "b-q1", name: "Quận 1 · Lê Lợi", timezone: "Asia/Ho_Chi_Minh" },
          status: "PENDING",
          fulfillment: { type: "PICKUP", timing: "SCHEDULED", requestedDate: "2099-12-02", slotStart: "15:00", slotEnd: "15:30" },
          recipient: { name: "Ngọc Hà", phone: "0901234567" }, customerNote: null,
          items: [{ orderItemId: "oi-1", lineNo: 1, productName: "Matcha latte nóng", variantName: "M", options: [], note: null, quantity: 2, unitPrice: 55000, grossLineTotal: 110000, productDiscountAmount: 0, orderDiscountAllocated: 0, netLineTotal: 110000, participant: null }],
          discounts: [],
          totals: { grossProductSubtotal: 110000, productDiscountTotal: 0, orderDiscountTotal: 0, deliveryFee: 0, deliveryDiscountTotal: 0, grandTotal: 110000 },
          payment: { paymentId: "p-1", method: "PAY_AT_STORE", settlementStatus: "UNPAID", workflowState: "NONE", payableAmount: 110000, paidAmount: 0, refundedAmount: 0, outstandingAmount: 110000 },
          timeline: [{ status: "PENDING", at: "2026-12-01T05:01:00Z" }], pendingRevision: null, allowedActions: ["CANCEL"], selfCancelDeadline: null, version: 1,
        },
      });
    }
    return route.fulfill({ status: 404, contentType: "application/problem+json", body: JSON.stringify({ status: 404, code: "NOT_FOUND" }) });
  });

  await page.goto("/account");
  await page.getByRole("navigation", { name: "Điều hướng" }).getByRole("link", { name: "Đơn của tôi" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Đơn của tôi" })).toBeVisible();
  await expect(page.getByRole("link", { name: /HY2612A1/ })).toBeVisible();
  await page.getByRole("button", { name: "Xem thêm đơn" }).click();
  await expect(page.getByRole("region", { name: "Trước đây" }).getByRole("link", { name: /HY2612P1/ })).toBeVisible();
  await snap(page, "9b-orders");

  await page.getByRole("link", { name: /HY2612A1/ }).click();
  await expect(page).toHaveURL(/\/orders\/a1$/);
  await expect(page.getByRole("heading", { level: 1, name: "Đơn HY2612A1" })).toBeVisible();
  await page.getByRole("link", { name: "Về danh sách đơn" }).click();
  await expect(page).toHaveURL(/\/orders$/);
});

test("Signed in: cancels an order from the order screen with the real dialog (FE #95)", async ({ page }) => {
  let status = "PENDING";
  let cancelBody: unknown = null;
  const order = () => ({
    orderId: "a1", orderCode: "HY2612A1", orderType: "INDIVIDUAL", source: "CUSTOMER_WEB",
    branch: { branchId: "b-q1", name: "Quận 1 · Lê Lợi", timezone: "Asia/Ho_Chi_Minh" },
    status,
    fulfillment: { type: "PICKUP", timing: "SCHEDULED", requestedDate: "2099-12-02", slotStart: "15:00", slotEnd: "15:30" },
    recipient: { name: "Ngọc Hà", phone: "0901234567" }, customerNote: null,
    items: [{ orderItemId: "oi-1", lineNo: 1, productName: "Matcha latte nóng", variantName: "M", options: [], note: null, quantity: 2, unitPrice: 55000, grossLineTotal: 110000, productDiscountAmount: 0, orderDiscountAllocated: 0, netLineTotal: 110000, participant: null }],
    discounts: [],
    totals: { grossProductSubtotal: 110000, productDiscountTotal: 0, orderDiscountTotal: 0, deliveryFee: 0, deliveryDiscountTotal: 0, grandTotal: 110000 },
    payment: { paymentId: "p-1", method: "PAY_AT_STORE", settlementStatus: status === "CANCELLED" ? "CANCELLED" : "UNPAID", workflowState: "NONE", payableAmount: 110000, paidAmount: 0, refundedAmount: 0, outstandingAmount: status === "CANCELLED" ? 0 : 110000 },
    timeline: [{ status: "PENDING", at: "2026-12-01T05:01:00Z" }, ...(status === "CANCELLED" ? [{ status: "CANCELLED", at: "2026-12-01T05:03:00Z" }] : [])],
    pendingRevision: null,
    allowedActions: status === "CANCELLED" ? [] : ["CANCEL"],
    selfCancelDeadline: "2099-12-02T07:00:00Z",
    version: status === "CANCELLED" ? 2 : 1,
  });
  await page.route("**/api/customer/v1/**", async (route) => {
    const request = route.request();
    const key = `${request.method()} ${new URL(request.url()).pathname.replace("/api/customer/v1", "")}`;
    if (key === "GET /auth/me") return route.fulfill({ json: { userId: "u", customerId: "c", displayName: "Ngọc Hà", phoneMasked: "+8490*****567" } });
    if (key === "GET /orders/a1") return route.fulfill({ json: order() });
    if (key === "POST /orders/a1/cancel") {
      cancelBody = request.postDataJSON();
      status = "CANCELLED";
      return route.fulfill({ json: order(), headers: { ETag: '"v2"' } });
    }
    return route.fulfill({ status: 404, contentType: "application/problem+json", body: JSON.stringify({ status: 404, code: "NOT_FOUND" }) });
  });

  await page.goto("/orders/a1");
  await page.getByRole("button", { name: "Huỷ đơn" }).click();
  const dialog = page.getByRole("dialog", { name: /Huỷ đơn HY2612A1\?/ });
  await expect(dialog).toBeVisible();
  await snap(page, "7c-cancel");
  await dialog.getByRole("button", { name: "Huỷ đơn" }).click();

  await expect(page.getByRole("heading", { name: "Đã huỷ đơn HY2612A1" })).toBeVisible();
  expect(cancelBody).toEqual({ reasonCode: "CHANGED_MIND", reasonText: null });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("region", { name: "Lấy lúc" }).getByText("Đã huỷ")).toBeVisible();
  await expect(page.getByRole("button", { name: "Huỷ đơn" })).toHaveCount(0);
});
