import { type Page, expect, test } from "@playwright/test";

/**
 * Sổ chi (D3n screens 51, 53, 57; FE #194) happy path against a mocked API (no backend): the Owner reads the
 * ledger and records an expense.
 * Set SHOTS_DIR to save the screenshots used in the PR.
 */

const me = {
  userId: "u-o",
  email: "owner@hayi.vn",
  displayName: "Ngọc Hà",
  mfaEnrolled: true,
  storeRoles: ["OWNER"],
  storePermissions: ["BRANCH_VIEW", "EXPENSE_VIEW", "EXPENSE_MANAGE"],
  branches: [],
};

const branch = { branchId: "q1", branchCode: "Q1-LELOI", name: "Quận 1 · Lê Lợi", status: "ACTIVE", timezone: "Asia/Ho_Chi_Minh" };

// A 1×1 PNG, enough for the receipt to render.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

function expense(overrides: Record<string, unknown>) {
  return {
    expenseId: "e-1",
    paidOn: "2026-10-01",
    category: "INGREDIENT",
    amount: 1_280_000,
    branchId: "q1",
    vendorName: "Đại lý sữa Minh Phát",
    note: "Sữa tươi 40 hộp",
    receiptObjectId: null,
    source: "MANUAL",
    status: "ACTIVE",
    voidReason: null,
    voidedAt: null,
    createdAt: "2026-10-01T03:00:00Z",
    updatedAt: "2026-10-01T03:00:00Z",
    version: 0,
    ...overrides,
  };
}

let items: ReturnType<typeof expense>[];
let sent: unknown[];

async function mockApi(page: Page) {
  items = [
    expense({}),
    expense({ expenseId: "e-2", category: "SERVICE", amount: 2_145_000, vendorName: "Điện lực", note: "Tiền điện" }),
    expense({ expenseId: "e-3", amount: 185_000, vendorName: "Chợ Bà Chiểu", note: "Chanh, tắc", status: "VOIDED" }),
  ];
  sent = [];
  await page.route("**/api/backoffice/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/.*\/api\/backoffice\/v1/, "");
    const key = `${request.method()} ${path}`;
    if (key === "GET /auth/me") return route.fulfill({ json: me });
    if (key === "GET /branches") return route.fulfill({ json: { items: [branch] } });
    if (key === "GET /expenses") {
      return route.fulfill({ json: { items, page: { number: 0, size: 20, totalItems: items.length, totalPages: 1 } } });
    }
    if (key === "GET /expenses/summary") {
      return route.fulfill({
        json: {
          month: new URL(request.url()).searchParams.get("month"),
          cashCollected: 48_650_000,
          refunded: 150_000,
          income: 48_500_000,
          expenseTotal: 21_375_000,
          byCategory: [
            { category: "INGREDIENT", amount: 7_230_000 },
            { category: "SERVICE", amount: 14_145_000 },
          ],
          net: 27_125_000,
        },
      });
    }
    if (key === "POST /uploads") {
      return route.fulfill({
        status: 201,
        json: { storedObjectId: "o-1", upload: { method: "PUT", url: "https://storage.test/put", headers: {} }, expiresAt: "2099-01-01T00:00:00Z" },
      });
    }
    if (key === "POST /uploads/o-1/finalize") return route.fulfill({ json: { storedObjectId: "o-1", status: "ACTIVE", sizeBytes: 68 } });
    if (key === "GET /expenses/e-new/receipt") {
      return route.fulfill({ json: { url: "https://storage.test/receipt.png", expiresAt: "2099-01-01T00:00:00Z" } });
    }
    if (key === "POST /expenses") {
      const body = request.postDataJSON() as Record<string, unknown>;
      sent.push(body);
      const saved = expense({ ...body, expenseId: "e-new" });
      items = [saved, ...items];
      return route.fulfill({ status: 201, json: saved });
    }
    const one = /^(GET|PATCH|POST) \/expenses\/([^/]+)(\/void)?$/.exec(key);
    const found = items.find((e) => e.expenseId === one?.[2]);
    if (one && found) {
      if (one[1] === "GET") return route.fulfill({ json: found });
      const body = request.postDataJSON() as Record<string, unknown>;
      sent.push({ ifMatch: request.headers()["if-match"], body });
      const saved = one[3]
        ? { ...found, status: "VOIDED", voidReason: body.reason as string, voidedAt: "2026-10-02T02:00:00Z", version: found.version + 1 }
        : { ...found, ...body, version: found.version + 1 };
      items = items.map((e) => (e.expenseId === found.expenseId ? (saved as typeof found) : e));
      return route.fulfill({ json: saved });
    }
    return route.fulfill({ status: 404, json: { status: 404, code: "NOT_FOUND" } });
  });
}

async function shot(page: Page, name: string) {
  if (!process.env.SHOTS_DIR) return;
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png` });
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
});

test("Owner records an expense", async ({ page }) => {
  await page.goto("/expenses");
  await expect(page.getByRole("heading", { level: 1, name: "Sổ chi" })).toBeVisible();
  await expect(page.getByRole("table")).toContainText("Đại lý sữa Minh Phát");
  await shot(page, "expense-list");

  await page.getByRole("button", { name: "Thêm khoản chi" }).click();
  const form = page.getByRole("dialog", { name: "Thêm khoản chi" });
  await form.getByRole("button", { name: "Lưu khoản chi" }).click();
  await expect(form.getByText("Chọn một loại chi.")).toBeVisible();
  await shot(page, "expense-form-errors");

  await form.getByLabel("Số tiền (₫)").fill("450.000");
  await form.getByRole("radio", { name: "Vật dụng" }).check();
  await form.getByLabel("Nơi mua / người nhận (tuỳ chọn)").fill("Cửa hàng bao bì A");
  await shot(page, "expense-form");
  await form.getByRole("button", { name: "Lưu khoản chi" }).click();

  await expect(form).toBeHidden();
  await expect(page.getByRole("table")).toContainText("Cửa hàng bao bì A");
  expect(sent).toEqual([expect.objectContaining({ category: "SUPPLIES", amount: 450_000, branchId: null })]);
});

test("Owner attaches a receipt and sees it on the entry", async ({ page }) => {
  await page.route("https://storage.test/**", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ contentType: "image/png", body: PNG })
      : route.fulfill({
          status: 200,
          headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "PUT", "Access-Control-Allow-Headers": "*" },
        }),
  );
  await page.goto("/expenses");
  await page.getByRole("button", { name: "Thêm khoản chi" }).click();
  const form = page.getByRole("dialog", { name: "Thêm khoản chi" });
  await form.getByLabel("Số tiền (₫)").fill("450.000");
  await form.getByRole("radio", { name: "Vật dụng" }).check();
  await form.getByLabel("Chọn ảnh hoặc PDF").setInputFiles({ name: "hoa-don.png", mimeType: "image/png", buffer: PNG });
  await expect(form.getByText("hoa-don.png")).toBeVisible();
  await shot(page, "expense-receipt-form");
  await form.getByRole("button", { name: "Lưu khoản chi" }).click();
  await expect(form).toBeHidden();

  await page.getByRole("link", { name: /^Xem hoá đơn khoản 450\.000/ }).click();
  await expect(page.getByRole("img", { name: /Ảnh hoá đơn/ })).toBeVisible();
  await shot(page, "expense-receipt-detail");
});

test("Owner edits an expense from its detail, then voids it", async ({ page }) => {
  await page.goto("/expenses");
  await page.getByRole("link", { name: /^Chi tiết khoản 1\.280\.000/ }).click();
  await expect(page.getByRole("heading", { level: 2, name: /1\.280\.000/ })).toBeVisible();
  await shot(page, "expense-detail");

  await page.getByRole("button", { name: "Sửa" }).click();
  const edit = page.getByRole("dialog", { name: "Sửa khoản chi" });
  await edit.getByLabel("Số tiền (₫)").fill("1.300.000");
  await shot(page, "expense-edit");
  await edit.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(page.getByRole("heading", { level: 2, name: /1\.300\.000/ })).toBeVisible();

  await page.getByRole("button", { name: "Huỷ khoản chi" }).click();
  const confirm = page.getByRole("dialog", { name: /^Huỷ khoản chi 1\.300\.000/ });
  await confirm.getByLabel("Lý do huỷ (bắt buộc)").fill("Nhập trùng");
  await shot(page, "expense-void");
  await confirm.getByRole("button", { name: "Huỷ khoản chi" }).click();
  await expect(page.getByText(/Lý do: “Nhập trùng”/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Sửa" })).toHaveCount(0);
  await shot(page, "expense-voided");
  expect(sent).toEqual([
    expect.objectContaining({ ifMatch: '"v0"' }),
    expect.objectContaining({ ifMatch: '"v1"', body: { reason: "Nhập trùng" } }),
  ]);
});

test("Owner reads the month's summary, on a desk and on a phone", async ({ page }) => {
  await page.goto("/expenses");
  await page.getByRole("link", { name: "Tổng hợp tháng" }).click();
  await expect(page.getByRole("region", { name: "Còn lại" })).toContainText("27.125.000");
  await shot(page, "expense-summary");

  await page.getByLabel("Chi nhánh").selectOption({ label: "Quận 1 · Lê Lợi" });
  await expect(page.getByText("khoản chi chung toàn quán không được tính")).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole("region", { name: "Thu" }).scrollIntoViewIfNeeded();
  await shot(page, "expense-summary-mobile");
});

test("a date filter can be typed from the keyboard", async ({ page }) => {
  await page.goto("/expenses");
  await expect(page.getByRole("table")).toContainText("Điện lực");

  // 12/12/2026 reads the same whether the field asks for the day or the month first.
  await page.getByLabel("Từ ngày").focus();
  await page.keyboard.type("12122026", { delay: 80 });

  await expect(page).toHaveURL(/from=2026-12-12/);
  await expect(page.getByLabel("Từ ngày")).toHaveValue("2026-12-12");
});

test("the ledger reads as cards on a phone, with filters folded away", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/expenses");
  await expect(page.getByRole("table")).toContainText("Điện lực");
  await expect(page.getByLabel("Từ ngày")).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot(page, "expense-list-mobile");

  await page.getByRole("button", { name: "Bộ lọc" }).click();
  await expect(page.getByLabel("Từ ngày")).toBeVisible();
});
