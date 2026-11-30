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

let server: Server;
const resolved: ResolveBody[] = [];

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
    if (path === "/branches/b-q1/menu") return send(200, aMenu());
    if (path === "/branches/b-q1/products/matcha-latte-nong") return send(200, aProductDetail());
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
