import { type Page, expect, test } from "@playwright/test";

/**
 * Sold-out workspace (D3l screens 44, 47, FE #165) against a mocked API (no backend): a Barista opens it, sees the
 * three levels and the Products off sale indirectly, filters by level; an empty Branch says so.
 * Set SHOTS_DIR to save the screenshots used in the PR.
 */

const me = {
  userId: "u-lan",
  email: "lan@hayi.vn",
  displayName: "Barista Lan",
  mfaEnrolled: true,
  storeRoles: [],
  storePermissions: [],
  branches: [{ branchId: "q1", roles: ["BARISTA"], permissions: ["BRANCH_VIEW", "ORDER_VIEW", "ORDER_PREPARE", "SOLD_OUT_MANAGE"] }],
};

const branch = { branchId: "q1", branchCode: "Q1-LELOI", name: "Quận 1 · Lê Lợi", status: "ACTIVE", timezone: "Asia/Ho_Chi_Minh" };

const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const by = (changedBy: string, minutesAgo: number) => ({ changedBy, changedByUserId: `u-${minutesAgo}`, changedAt: at(-minutesAgo) });

const workspace = {
  products: [
    { productId: "p-hou", name: "Houjicha latte nóng", state: "PAUSED", soldOutUntil: null, reason: "máy rang đang bảo trì", stockShortage: false, ...by("Nguyễn Hà", 60 * 18) },
  ],
  variants: [
    { productId: "p-mat", productName: "Matcha latte đá", variantId: "v-l", variantName: "L", state: "SOLD_OUT", soldOutUntil: null, reason: null, stockShortage: false, ...by("Trần Minh", 300) },
  ],
  optionItems: [
    { optionItemId: "oi-cheese", name: "Kem cheese", optionGroupId: "og-top", optionGroupName: "Topping", state: "SOLD_OUT", soldOutUntil: null, reason: null, stockShortage: true, affectedProductCount: 3, ...by("Trần Minh", 140) },
    { optionItemId: "oi-oat", name: "Sữa yến mạch", optionGroupId: "og-milk", optionGroupName: "Loại sữa", state: "SOLD_OUT", soldOutUntil: at(150), reason: "hết hàng giao", stockShortage: false, affectedProductCount: 6, ...by("Barista Lan", 2) },
  ],
  derivedUnavailableProducts: [
    { productId: "p-oat", name: "Oat matcha latte", cause: "REQUIRED_OPTION_GROUP_UNSATISFIABLE" },
    { productId: "p-hts", name: "Trà sữa houjicha", cause: "ALL_VARIANTS_UNAVAILABLE" },
  ],
  inventoryWarnings: [],
};

const empty = { products: [], variants: [], optionItems: [], derivedUnavailableProducts: [], inventoryWarnings: [] };

async function mockApi(page: Page, body: object) {
  await page.route("**/api/backoffice/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const key = `${route.request().method()} ${url.pathname.replace(/.*\/api\/backoffice\/v1/, "")}`;
    if (key === "GET /auth/me") return route.fulfill({ json: me });
    if (key === "GET /branches") return route.fulfill({ json: { items: [branch] } });
    if (key === "GET /branches/q1/events") return route.fulfill({ status: 204 });
    if (key === "GET /branches/q1/sold-out") return route.fulfill({ json: body });
    return route.fulfill({ status: 404, json: { status: 404, code: "NOT_FOUND" } });
  });
}

async function shot(page: Page, name: string) {
  if (!process.env.SHOTS_DIR) return;
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: true });
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
});

test("Barista opens the sold-out workspace: three levels, indirect Products, filter by level", async ({ page }) => {
  await mockApi(page, workspace);
  await page.goto("/branches/q1/sold-out");

  const table = page.getByRole("table", { name: "Đang hết hoặc tạm ngưng" });
  await expect(table.getByRole("row")).toHaveCount(5);
  await expect(table.getByRole("row").nth(1)).toContainText("Sữa yến mạch");
  await expect(table.getByRole("row").nth(1)).toContainText("Nhóm Loại sữa · 6 món dùng tuỳ chọn này");
  await expect(table.getByText("Kho báo thiếu")).toBeVisible();
  await expect(page.getByRole("region", { name: "Món không bán được gián tiếp · 2" })).toContainText("Oat matcha latte");
  await expect(page.getByText(/Barista Lan vừa báo hết Sữa yến mạch/)).toBeVisible();
  await shot(page, "sold-out-workspace");

  await page.getByRole("group", { name: "Lọc theo cấp" }).getByRole("button", { name: "Tuỳ chọn · 2" }).click();
  await expect(page).toHaveURL(/level=OPTION_ITEM/);
  await expect(table.getByRole("row")).toHaveCount(3);
  await shot(page, "sold-out-filter-option");
});

test("A Branch with nothing off sale says so", async ({ page }) => {
  await mockApi(page, empty);
  await page.goto("/branches/q1/sold-out");
  await expect(page.getByRole("heading", { level: 2, name: "Món nào cũng đang bán" })).toBeVisible();
  await shot(page, "sold-out-empty");
});
