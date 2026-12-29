import { type Server, createServer } from "node:http";
import { type Page, expect, test } from "@playwright/test";
import { aMenu } from "../src/features/menu/test/menu";
import { aProductDetail } from "../src/features/product/test/product";

/**
 * FE #167 (Decision F, D3a screens 2–4): what a guest sees when a product, a size or an option is sold out, against
 * a mocked public API. Pages are Server Components: run with `HAYI_API_ORIGIN=http://localhost:8091`
 * (see e2e/README.md). Set E2E_SCREENSHOTS=<dir> to keep screenshots.
 */

const MOCK_PORT = 8091;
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

/** What resolve answers for the product: sold out as a whole once the staff mark it (`soldOut`). */
let soldOut: "NONE" | "OPTION" | "PRODUCT" = "NONE";

function resolve(body: ResolveBody) {
  return {
    fingerprint: `e2e-${soldOut}`,
    lines: body.lines.map((line) => {
      const issues =
        soldOut === "PRODUCT" ? [{ code: "PRODUCT_SOLD_OUT" }] : soldOut === "OPTION" ? [{ code: "OPTION_ITEM_SOLD_OUT", optionItemId: "i-fresh" }] : [];
      return { ref: line.ref, valid: issues.length === 0, normalizedOptionItemIds: line.optionItemIds, unitPrice: 55000, lineTotal: 55000 * line.quantity, issues };
    }),
  };
}

let server: Server;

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
      req.on("end", () => send(200, resolve(JSON.parse(raw) as ResolveBody)));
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

test("Guest: sold-out products, sizes and options are shown, never swapped, and block ordering in the cart", async ({ page }) => {
  await page.route("https://cdn.hayi.test/**", (route) => route.fulfill({ status: 204 }));

  // Menu (D3a screen 2): a sold-out and a paused product carry their badge.
  await page.goto("/b/Q1-LELOI/menu");
  await expect(page.getByRole("link", { name: /^Matcha đá xay/ }).first()).toContainText("Hết món");
  await expect(page.getByRole("link", { name: /^Bánh bông lan matcha/ }).first()).toContainText("Tạm ngưng");
  await snap(page, "2-menu-sold-out");

  // Product (D3a screen 3): the sold-out size and option are shown but cannot be picked.
  await page.getByRole("link", { name: /^Matcha latte nóng/ }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Matcha latte nóng" })).toBeVisible();
  const large = page.getByRole("button", { name: /^L · 65\.000\s₫ · tạm hết$/ });
  await expect(large).toHaveAttribute("aria-disabled", "true");
  await expect(large).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("button", { name: /^M · 55\.000\s₫$/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /^Sữa yến mạch .*tạm hết$/ })).toHaveAttribute("aria-disabled", "true");
  await snap(page, "3-product-sold-out-choices");
  await page.getByRole("button", { name: /^Thêm vào giỏ 55\.000\s₫$/ }).click();
  await expect(page).toHaveURL(/\/b\/Q1-LELOI\/cart$/);
  await expect(page.getByRole("link", { name: "Tiếp tục đặt đơn" })).toBeVisible();

  // The option the guest picked runs out: change it or remove the item (D3a screen 4).
  soldOut = "OPTION";
  await page.reload();
  const item = page.getByRole("article", { name: "Matcha latte nóng" });
  await expect(item.getByText("Sữa tươi đang tạm hết. Bạn sửa món hoặc xoá món này.")).toBeVisible();
  await expect(item.getByRole("link", { name: "Sửa món" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Tiếp tục đặt đơn" })).toBeDisabled();
  await snap(page, "4-cart-option-sold-out");

  // The whole product runs out: only removing it helps.
  soldOut = "PRODUCT";
  await page.reload();
  await expect(item.getByText("Món này đang tạm hết. Bạn xoá món này để tiếp tục đặt đơn.")).toBeVisible();
  await expect(item.getByRole("link", { name: "Sửa món" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Tiếp tục đặt đơn" })).toBeDisabled();
  await expect(page.getByText("Xoá 1 món chưa đặt được để tiếp tục.")).toBeVisible();
  await snap(page, "4-cart-product-sold-out");

  await item.getByRole("button", { name: "Xoá Matcha latte nóng" }).click();
  await expect(item).toHaveCount(0);
});
