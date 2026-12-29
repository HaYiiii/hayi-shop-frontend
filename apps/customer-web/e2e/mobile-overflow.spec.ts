import { type Server, createServer } from "node:http";
import { type Page, expect, test } from "@playwright/test";
import { aMenu } from "../src/features/menu/test/menu";
import { aProductDetail, group, item } from "../src/features/product/test/product";

/**
 * Nothing on the customer screens is wider than a phone (user report 2026-12-30: on "Bạc xỉu" the Size rule and
 * the "Thêm vào giỏ 50.000 ₫" button ran past the right edge). Product detail (D3a screen 3), cart (screen 4) and
 * checkout (screen 5) at 320–430 px, against a mocked public API: run with `HAYI_API_ORIGIN=http://localhost:8091`
 * (see e2e/README.md). Set E2E_SCREENSHOTS=<dir> to keep screenshots.
 */

const MOCK_PORT = 8091;
test.skip(process.env.HAYI_API_ORIGIN !== `http://localhost:${MOCK_PORT}`, `needs HAYI_API_ORIGIN=http://localhost:${MOCK_PORT}`);

const WIDTHS = [320, 360, 390, 430];

const branch = {
  branchId: "b-q1",
  branchCode: "Q1-LELOI",
  name: "Quận 1 · Lê Lợi",
  address: { line: "12 Lê Lợi", ward: "Bến Nghé", district: "Quận 1" },
  openNow: true,
  earliestPickupAt: null,
};

const bacXiu = aProductDetail({
  productId: "p-bx",
  slug: "bac-xiu",
  name: "Bạc xỉu",
  description: null,
  images: [],
  variants: [
    { variantId: "v-360", name: "360ml", price: 25000, isDefault: true, availability: "AVAILABLE" },
    { variantId: "v-500", name: "500ml", price: 30000, isDefault: false, availability: "AVAILABLE" },
  ],
  optionGroups: [
    group("g-sweet", "Độ ngọt", { minSelect: 0, items: [item("i-100", "100%"), item("i-70", "70%"), item("i-0", "Không đường")] }),
  ],
});

type ResolveBody = { lines: { ref: string; variantId: string; optionItemIds: string[]; quantity: number }[] };

let server: Server;

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://mock").pathname.replace(/\/api\/(public|customer)\/v1/, "");
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.method === "POST" && path === "/branches/b-q1/catalog/resolve") {
      let raw = "";
      req.on("data", (chunk) => (raw += chunk));
      req.on("end", () => {
        const body = JSON.parse(raw) as ResolveBody;
        const price = (id: string) => (id === "v-500" ? 30000 : 25000);
        send(200, {
          fingerprint: "e2e-overflow",
          lines: body.lines.map((l) => ({
            ref: l.ref,
            valid: true,
            normalizedOptionItemIds: l.optionItemIds,
            unitPrice: price(l.variantId),
            lineTotal: price(l.variantId) * l.quantity,
            issues: [],
          })),
        });
      });
      return;
    }
    if (path === "/branches") return send(200, { items: [branch] });
    if (path === "/branches/b-q1/menu") return send(200, aMenu());
    if (path === "/branches/b-q1/products/bac-xiu") return send(200, bacXiu);
    send(path.startsWith("/auth") || path.startsWith("/me") ? 401 : 404, { status: 404, code: "NOT_FOUND" });
  });
  await new Promise<void>((done) => server.listen(MOCK_PORT, done));
});

test.afterAll(async () => {
  await new Promise((done) => server.close(done));
});

/**
 * The page is wider than the phone. On a mobile browser the layout viewport grows to fit content that is too wide
 * (`innerWidth` then reads 397 on a 360 px phone and the page is zoomed out), so the check is against the device
 * width, not `innerWidth`.
 */
async function expectNoOverflow(page: Page, name: string, width: number) {
  const { scroll, widest } = await page.evaluate((device) => {
    // The element that sticks out furthest, to say what overflows.
    let widest = "";
    let right = device;
    for (const el of Array.from(document.body.querySelectorAll<HTMLElement>("*"))) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.right > right + 0.5) {
        right = r.right;
        widest = `${el.tagName.toLowerCase()}.${el.className.toString().slice(0, 100)} → ${Math.round(r.right)}`;
      }
    }
    return { scroll: Math.max(document.documentElement.scrollWidth, window.innerWidth), widest };
  }, width);
  const dir = process.env.E2E_SCREENSHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}-${width}.png`, fullPage: true });
  expect(scroll, `${name} at ${width}px: ${widest}`).toBeLessThanOrEqual(width);
}

for (const width of WIDTHS) {
  test(`no horizontal overflow at ${width}px: product detail, cart, checkout`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });

    await page.goto("/b/Q1-LELOI/p/bac-xiu");
    await expect(page.getByRole("heading", { level: 1, name: "Bạc xỉu" })).toBeVisible();
    await page.getByRole("button", { name: "Tăng số lượng" }).click();
    const add = page.getByRole("button", { name: /^Thêm vào giỏ 50\.000\s₫$/ });
    await expect(add).toBeVisible();
    await expectNoOverflow(page, "product", width);

    await add.click();
    await expect(page).toHaveURL(/\/b\/Q1-LELOI\/cart$/);
    await expect(page.getByRole("article", { name: "Bạc xỉu" })).toBeVisible();
    await expectNoOverflow(page, "cart", width);

    await page.goto("/b/Q1-LELOI/checkout");
    await expect(page.locator("main")).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expectNoOverflow(page, "checkout", width);
  });
}
