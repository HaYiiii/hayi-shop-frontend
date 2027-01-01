import { type Page, expect, test } from "@playwright/test";

/**
 * Khuyến mãi (D3o screens 60–62; FE #208) happy path against a mocked API (no backend): the Owner creates a
 * DRAFT, schedules it, then pauses a running one; a used Promotion keeps its money rules read-only.
 * Set SHOTS_DIR to save the screenshots used in the PR.
 */

const me = {
  userId: "u-o",
  email: "owner@hayi.vn",
  displayName: "Ngọc Hà",
  mfaEnrolled: true,
  storeRoles: ["OWNER"],
  storePermissions: ["BRANCH_VIEW", "PROMOTION_VIEW", "PROMOTION_MANAGE"],
  branches: [],
};

const branchList = [
  { branchId: "q1", branchCode: "Q1-LELOI", name: "Quận 1 · Lê Lợi", status: "ACTIVE", timezone: "Asia/Ho_Chi_Minh" },
  { branchId: "q3", branchCode: "Q3-VVT", name: "Quận 3 · Võ Văn Tần", status: "ACTIVE", timezone: "Asia/Ho_Chi_Minh" },
];

function promotion(overrides: Record<string, unknown>) {
  return {
    promotionId: "pr-1",
    code: "FIRST10",
    name: "Giảm 10% đơn đầu",
    description: null,
    activationType: "COUPON",
    status: "ACTIVE",
    priority: 0,
    startsAt: "2026-12-14T17:00:00Z",
    endsAt: "2027-01-31T16:59:00Z",
    benefit: { type: "PERCENTAGE", value: 1000, maxDiscountAmount: 30000 },
    scope: { type: "ORDER", targets: [] },
    stacking: { mode: "STACKABLE_WITH_SELECTED_GROUPS", group: "ORDER_DISCOUNT", compatibleGroups: ["PRODUCT_DISCOUNT"] },
    eligibility: { branchIds: [], weekdays: [], timeWindows: [], minEligibleSubtotal: 50000, firstOrderOnly: true },
    limits: { total: 1000, perCustomer: 1, daily: 100, perBranch: null },
    cancellationUsagePolicy: "RESTORE_USAGE",
    riskPolicy: "NONE",
    usage: { usedCount: 128, lockedByUsage: true },
    createdAt: "2026-12-10T03:00:00Z",
    updatedAt: "2026-12-10T03:00:00Z",
    version: 2,
    ...overrides,
  };
}

type Promo = ReturnType<typeof promotion>;
let items: Promo[];
let sent: { key: string; ifMatch?: string; body?: unknown }[];

const next: Record<string, string> = { schedule: "SCHEDULED", pause: "PAUSED", resume: "ACTIVE", archive: "ARCHIVED" };

async function mockApi(page: Page) {
  items = [
    promotion({}),
    promotion({
      promotionId: "pr-2",
      code: "MORNING15",
      name: "Trà sữa sáng −15%",
      activationType: "AUTOMATIC",
      benefit: { type: "PERCENTAGE", value: 1500, maxDiscountAmount: null },
      stacking: { mode: "EXCLUSIVE", group: "ORDER_DISCOUNT", compatibleGroups: [] },
      eligibility: { branchIds: [], weekdays: [1, 2, 3, 4, 5], timeWindows: [{ start: "07:00", end: "11:00" }], minEligibleSubtotal: null, firstOrderOnly: false },
      limits: { total: null, perCustomer: null, daily: null, perBranch: null },
      usage: { usedCount: 342, lockedByUsage: true },
    }),
    promotion({
      promotionId: "pr-3",
      code: "TET20K",
      name: "Giảm 20.000 ₫ đơn từ 150.000 ₫",
      status: "SCHEDULED",
      startsAt: "2027-01-19T17:00:00Z",
      endsAt: "2027-02-05T16:59:00Z",
      benefit: { type: "FIXED_AMOUNT", value: 20000, maxDiscountAmount: null },
      limits: { total: 500, perCustomer: 1, daily: null, perBranch: null },
      usage: { usedCount: 0, lockedByUsage: false },
    }),
    promotion({
      promotionId: "pr-4",
      code: "XMAS8",
      name: "Noel giảm 8%",
      activationType: "AUTOMATIC",
      status: "EXPIRED",
      startsAt: "2026-12-19T17:00:00Z",
      endsAt: "2026-12-26T16:59:00Z",
      benefit: { type: "PERCENTAGE", value: 800, maxDiscountAmount: 25000 },
      limits: { total: null, perCustomer: null, daily: null, perBranch: null },
      usage: { usedCount: 410, lockedByUsage: true },
    }),
  ];
  sent = [];
  await page.route("**/api/backoffice/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/.*\/api\/backoffice\/v1/, "");
    const key = `${request.method()} ${path}`;
    if (key === "GET /auth/me") return route.fulfill({ json: me });
    if (key === "GET /branches") return route.fulfill({ json: { items: branchList } });
    if (key === "GET /promotions") {
      const status = url.searchParams.get("status");
      const shown = status ? items.filter((p) => p.status === status) : items;
      return route.fulfill({ json: { items: shown, page: { number: 0, size: 20, totalItems: shown.length, totalPages: 1 } } });
    }
    const etag = (p: Promo) => ({ ETag: `"v${p.version}"` });
    if (key === "POST /promotions") {
      const body = request.postDataJSON() as Record<string, unknown>;
      sent.push({ key, body });
      const saved = promotion({ ...body, promotionId: "pr-new", status: "DRAFT", usage: { usedCount: 0, lockedByUsage: false }, version: 0 });
      items = [saved, ...items];
      return route.fulfill({ status: 201, json: saved, headers: etag(saved) });
    }
    const one = /^(GET|PATCH|POST) \/promotions\/([^/]+)(?:\/(schedule|pause|resume|archive))?$/.exec(key);
    const found = items.find((p) => p.promotionId === one?.[2]);
    if (one && found) {
      if (one[1] === "GET") return route.fulfill({ json: found, headers: etag(found) });
      const body = one[1] === "PATCH" ? (request.postDataJSON() as Record<string, unknown>) : undefined;
      sent.push({ key, ifMatch: request.headers()["if-match"], body });
      const saved = { ...found, ...body, ...(one[3] ? { status: next[one[3]] } : {}), version: found.version + 1 };
      items = items.map((p) => (p.promotionId === found.promotionId ? saved : p));
      return route.fulfill({ json: saved, headers: etag(saved) });
    }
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
  await mockApi(page);
});

test("Owner creates a DRAFT, schedules it, and pauses a running one (FE #208)", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Khuyến mãi" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Khuyến mãi" })).toBeVisible();
  await expect(page.getByRole("table")).toContainText("Trà sữa sáng −15%");
  await shot(page, "208-list");

  await page.getByRole("button", { name: "Đã lên lịch" }).click();
  await expect(page).toHaveURL(/status=SCHEDULED/);
  await expect(page.getByRole("table")).not.toContainText("Trà sữa sáng −15%");
  await page.getByRole("button", { name: "Tất cả" }).click();

  await page.getByRole("link", { name: "Tạo khuyến mãi" }).click();
  await page.getByRole("button", { name: "Lưu nháp" }).click();
  await expect(page.getByText("Nhập mã nội bộ, ví dụ FIRST10.")).toBeVisible();
  await shot(page, "208-editor-errors");

  await page.getByLabel("Tên hiển thị cho khách").fill("Sinh nhật chi nhánh Quận 3");
  await page.getByLabel("Mã nội bộ").fill("Q3BDAY");
  await page.getByLabel("Mức giảm (%)").fill("12");
  await page.getByLabel("Chi nhánh", { exact: true }).selectOption("SELECTED");
  await page.getByRole("checkbox", { name: "Quận 3 · Võ Văn Tần" }).check();
  await page.getByLabel("Tổng (tuỳ chọn)").fill("300");
  await expect(page.getByRole("complementary", { name: "Khách sẽ được" })).toContainText("Quận 3 · Võ Văn Tần");
  await shot(page, "208-editor");
  await page.getByRole("button", { name: "Lưu nháp" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Sinh nhật chi nhánh Quận 3" })).toBeVisible();
  expect(sent[0]?.body).toMatchObject({
    code: "Q3BDAY",
    benefit: { type: "PERCENTAGE", value: 1200 },
    eligibility: { branchIds: ["q3"] },
    limits: { total: 300 },
  });
  await page.getByRole("button", { name: "Lên lịch chạy" }).click();
  await expect(page.getByText("Đã lên lịch. Khuyến mãi tự chạy khi tới giờ bắt đầu.")).toBeVisible();
  expect(sent.at(-1)).toMatchObject({ key: "POST /promotions/pr-new/schedule", ifMatch: '"v0"' });
  await shot(page, "208-detail-scheduled");

  await page.getByRole("link", { name: "← Khuyến mãi" }).click();
  await page.getByRole("link", { name: "Giảm 10% đơn đầu" }).click();
  await page.getByRole("button", { name: "Tạm dừng…" }).click();
  await shot(page, "208-pause-dialog");
  await page.getByRole("dialog").getByRole("button", { name: "Tạm dừng" }).click();
  await expect(page.getByText("Đã tạm dừng. Giỏ hàng mới không còn được giảm.")).toBeVisible();

  // Used already: only the name, the description and a later end may change (API 11 §1).
  await page.getByRole("link", { name: "Sửa" }).click();
  await expect(page.getByText(/Khuyến mãi đã có 128 lượt dùng/)).toBeVisible();
  await expect(page.getByLabel("Mức giảm (%)")).toBeDisabled();
  await page.getByLabel("Kết thúc (tuỳ chọn)").fill("2027-02-28T23:59");
  await shot(page, "208-editor-locked");
  await page.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Giảm 10% đơn đầu" })).toBeVisible();
  expect(sent.at(-1)).toMatchObject({
    key: "PATCH /promotions/pr-1",
    ifMatch: '"v3"',
    body: { name: "Giảm 10% đơn đầu", description: null, endsAt: "2027-02-28T16:59:00.000Z" },
  });
});
