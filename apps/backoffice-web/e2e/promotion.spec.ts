import { type Page, expect, test } from "@playwright/test";

/**
 * Khuyến mãi (D3o screens 60–65; FE #208–#211) happy paths against a mocked API (no backend): the Owner creates a
 * DRAFT, schedules it, then pauses a running one; a used Promotion keeps its money rules read-only.
 * Set SHOTS_DIR to save the screenshots used in the PR.
 */

const me = {
  userId: "u-o",
  email: "owner@hayi.vn",
  displayName: "Ngọc Hà",
  mfaEnrolled: true,
  storeRoles: ["OWNER"],
  storePermissions: ["BRANCH_VIEW", "CATALOG_VIEW", "PROMOTION_VIEW", "PROMOTION_MANAGE", "PROMOTION_OVERRIDE"],
  branches: [],
};

const branchList = [
  { branchId: "q1", branchCode: "Q1-LELOI", name: "Quận 1 · Lê Lợi", status: "ACTIVE", timezone: "Asia/Ho_Chi_Minh" },
  { branchId: "q3", branchCode: "Q3-VVT", name: "Quận 3 · Võ Văn Tần", status: "ACTIVE", timezone: "Asia/Ho_Chi_Minh" },
];

function product(productId: string, name: string) {
  return {
    productId,
    productCode: productId.toUpperCase(),
    slug: productId,
    name,
    productType: "STANDARD",
    status: "ACTIVE",
    primaryCategoryId: "c-milk-tea",
    fromPrice: 45000,
    variantCount: 1,
    updatedAt: "2026-11-04T03:00:00Z",
    version: 1,
  };
}

const productList = [product("p-pearl", "Trà sữa trân châu"), product("p-latte", "Matcha Latte"), product("p-flan", "Bánh flan")];

function category(categoryId: string, name: string, parentId: string | null = null) {
  return {
    categoryId,
    slug: categoryId,
    name,
    description: null,
    parentId,
    sortOrder: 1,
    status: "ACTIVE",
    version: 1,
    createdAt: "2026-11-01T03:00:00Z",
    updatedAt: "2026-11-01T03:00:00Z",
    imageObjectId: null,
    imageUrl: null,
  };
}

const categoryTree = [
  { ...category("c-tea", "Trà"), children: [category("c-milk-tea", "Trà sữa", "c-tea"), category("c-fruit-tea", "Trà trái cây", "c-tea")] },
  { ...category("c-topping", "Topping"), children: [] },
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

function coupon(code: string, overrides: Record<string, unknown> = {}) {
  return {
    codeId: `cc-${code}`,
    promotionId: "pr-1",
    code,
    status: "ACTIVE",
    assignedCustomerId: null,
    maxRedemptions: null,
    redeemedCount: 0,
    validUntil: null,
    createdAt: "2026-12-15T02:12:00Z",
    updatedAt: "2026-12-15T02:12:00Z",
    ...overrides,
  };
}
type Coupon = ReturnType<typeof coupon>;
let coupons: Coupon[];
const GENERATED = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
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
  coupons = [
    coupon("FIRST10", { redeemedCount: 121 }),
    coupon("HAYI10", { redeemedCount: 7 }),
    coupon("BANMOI", { createdAt: "2026-12-18T07:30:00Z" }),
  ];
  sent = [];
  steppedUp = false;
  usages = [
    usage("u-1", { occurredAt: "2026-12-28T05:10:00Z" }),
    usage("u-2", {
      occurredAt: "2026-12-27T09:02:00Z",
      action: "RESTORE",
      source: "ORDER_CANCEL",
      restorable: false,
      order: { orderId: "o-u-3", orderCode: "HY261227K8P2D" },
      recipientName: "Anh Tuấn",
      recipientPhoneMasked: "091****845",
      branch: { branchId: "q3", name: "Quận 3 · Võ Văn Tần" },
      couponCode: "HAYI10",
    }),
    usage("u-3", {
      occurredAt: "2026-12-27T08:15:00Z",
      restorable: false,
      order: { orderId: "o-u-3", orderCode: "HY261227K8P2D" },
      recipientName: "Anh Tuấn",
      recipientPhoneMasked: "091****845",
      branch: { branchId: "q3", name: "Quận 3 · Võ Văn Tần" },
      couponCode: "HAYI10",
    }),
  ];
  await page.route("**/api/backoffice/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/.*\/api\/backoffice\/v1/, "");
    const key = `${request.method()} ${path}`;
    if (key === "GET /auth/me") return route.fulfill({ json: me });
    if (key === "GET /branches") return route.fulfill({ json: { items: branchList } });
    if (key === "GET /products") return route.fulfill({ json: { items: productList, page: { number: 0, size: 100, totalItems: productList.length, totalPages: 1 } } });
    if (key === "GET /categories") return route.fulfill({ json: { items: categoryTree } });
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
    if (key === "GET /promotions/pr-1/coupon-codes") {
      const status = url.searchParams.get("status");
      const number = Number(url.searchParams.get("page") ?? 0);
      const q = (url.searchParams.get("q") ?? "").toUpperCase();
      const all = coupons.filter((c) => (!status || c.status === status) && c.code.startsWith(q));
      const shown = all.slice(number * 20, number * 20 + 20);
      const page = { number, size: 20, totalItems: all.length, totalPages: Math.ceil(all.length / 20) };
      return route.fulfill({ json: { items: shown, page } });
    }
    if (key === "POST /promotions/pr-1/coupon-codes") {
      const body = request.postDataJSON() as { codes?: string[]; generate?: { count: number; prefix: string; length: number } };
      sent.push({ key, body });
      const index = body.codes?.findIndex((c) => coupons.some((k) => k.code === c)) ?? -1;
      if (index >= 0) {
        return route.fulfill({
          status: 409,
          json: { status: 409, code: "COUPON_CODE_TAKEN", title: "Taken", errors: [{ field: `codes[${index}]`, code: "TAKEN" }] },
        });
      }
      const made = body.codes
        ? body.codes.map((c) => coupon(c, { createdAt: "2027-01-01T03:05:00Z" }))
        : Array.from({ length: body.generate!.count }, (_, i) => {
            const tail = Array.from({ length: body.generate!.length }, (_, j) => GENERATED[(i * 7 + j * 13) % GENERATED.length]).join("");
            return coupon(`${body.generate!.prefix}${tail}`, { codeId: `g-${i}`, createdAt: "2027-01-01T03:05:00Z" });
          });
      coupons = [...coupons, ...made];
      return route.fulfill({ status: 201, json: { items: made } });
    }
    const off = /^POST \/promotions\/pr-1\/coupon-codes\/([^/]+)\/disable$/.exec(key);
    if (off) {
      sent.push({ key });
      coupons = coupons.map((c) => (c.codeId === off[1] ? { ...c, status: "DISABLED" } : c));
      return route.fulfill({ json: coupons.find((c) => c.codeId === off[1]) });
    }
    if (key === "GET /promotions/pr-1/usages") {
      const number = Number(url.searchParams.get("page") ?? 0);
      const shown = usages.slice(number * 20, number * 20 + 20);
      return route.fulfill({ json: { items: shown, page: { number, size: 20, totalItems: usages.length, totalPages: Math.ceil(usages.length / 20) } } });
    }
    const restore = /^POST \/promotions\/pr-1\/usages\/([^/]+)\/restore$/.exec(key);
    if (restore) {
      if (!steppedUp) return route.fulfill({ status: 403, json: { status: 403, code: "STEP_UP_REQUIRED", title: "Step-up" } });
      const body = request.postDataJSON() as { reason: string };
      sent.push({ key, body });
      const used = usages.find((u) => u.order.orderId === restore[1])!;
      const entry = usage(`r-${restore[1]}`, {
        ...used,
        usageId: `r-${restore[1]}`,
        occurredAt: "2027-01-02T08:40:00Z",
        action: "RESTORE",
        source: "MANUAL",
        restoredBy: { userId: "u-o", name: "Ngọc Hà" },
        reason: body.reason,
        restorable: false,
      });
      usages = [entry, ...usages.map((u) => (u.usageId === used.usageId ? { ...u, restorable: false } : u))];
      return route.fulfill({ json: entry });
    }
    if (key === "POST /auth/step-up") {
      steppedUp = true;
      return route.fulfill({ status: 204 });
    }
    if (key === "GET /customers") {
      return route.fulfill({ json: { items: [{ customerId: "c-my", displayName: "Chị My", phoneMasked: "097****302", phone: null }] } });
    }
    if (key === "POST /promotions/simulate") {
      sent.push({ key, body: request.postDataJSON() });
      return route.fulfill({ json: simulation });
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
  // The Branch menu the simulator picks items from (public API).
  await page.route("**/api/public/v1/branches/q1/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/.*\/branches\/q1/, "");
    if (path === "/menu") {
      return route.fulfill({
        json: {
          branchId: "q1",
          evaluatedAt: "2027-01-02T07:00:00Z",
          collections: [],
          categories: [
            {
              categoryId: "c-milk-tea",
              name: "Trà sữa",
              slug: "tra-sua",
              imageUrl: null,
              children: [],
              products: [
                { productId: "p-pearl", slug: "p-pearl", name: "Trà sữa trân châu", primaryImageUrl: null, fromPrice: 55000, availability: "AVAILABLE", tags: [] },
                { productId: "p-latte", slug: "p-latte", name: "Matcha Latte", primaryImageUrl: null, fromPrice: 55000, availability: "AVAILABLE", tags: [] },
              ],
            },
          ],
        },
      });
    }
    const productId = /^\/products\/([^/]+)$/.exec(path)?.[1];
    if (productId) {
      return route.fulfill({
        json: {
          productId,
          slug: productId,
          name: productId === "p-pearl" ? "Trà sữa trân châu" : "Matcha Latte",
          description: null,
          images: [],
          availability: "AVAILABLE",
          variants: [
            { variantId: `${productId}-m`, name: "M", price: 55000, isDefault: true, availability: "AVAILABLE" },
            { variantId: `${productId}-l`, name: "L", price: 65000, isDefault: false, availability: "AVAILABLE" },
          ],
          optionGroups: [],
          sellingSchedule: null,
        },
      });
    }
    return route.fulfill({ status: 404, json: { status: 404, code: "NOT_FOUND" } });
  });
}

function usage(usageId: string, overrides: Record<string, unknown> = {}) {
  return {
    usageId,
    occurredAt: "2026-12-28T05:10:00Z",
    action: "CONSUME",
    source: null,
    discountAmount: 9500,
    couponCode: "FIRST10",
    order: { orderId: `o-${usageId}`, orderCode: "HY261228Q4M7T" },
    recipientName: "Chị My",
    recipientPhoneMasked: "097****302",
    branch: { branchId: "q1", name: "Quận 1 · Lê Lợi" },
    restoredBy: null,
    reason: null,
    restorable: true,
    ...overrides,
  };
}
type Usage = ReturnType<typeof usage>;
let usages: Usage[];
let steppedUp: boolean;

const simulation = {
  lines: [
    { index: 0, productId: "p-pearl", quantity: 2, unitPrice: 65000, grossLineTotal: 130000, productDiscountAmount: 19500, orderDiscountAllocated: 11050, netLineTotal: 99450, issues: [] },
    { index: 1, productId: "p-latte", quantity: 1, unitPrice: 55000, grossLineTotal: 55000, productDiscountAmount: 0, orderDiscountAllocated: 5500, netLineTotal: 49500, issues: [] },
  ],
  appliedPromotions: [
    { promotionId: "pr-2", name: "Trà sữa sáng −15%", scope: "CATEGORY", amount: 19500, viaCoupon: false },
    { promotionId: "pr-1", name: "Giảm 10% đơn đầu", scope: "ORDER", amount: 16550, viaCoupon: true },
  ],
  coupon: { code: "FIRST10", status: "APPLIED", reason: null },
  totals: { grossProductSubtotal: 185000, productDiscountTotal: 19500, orderDiscountTotal: 16550, total: 148950 },
};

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
  await page.getByRole("link", { name: "Khuyến mãi", exact: true }).click();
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

test("Owner adds, generates and disables coupon codes (FE #209)", async ({ page }) => {
  await page.goto("/promotions/pr-1");
  await page.getByRole("link", { name: /Mã coupon/ }).click();
  await expect(page.getByRole("table", { name: "Mã coupon của khuyến mãi, cũ nhất trước" })).toBeVisible();
  await expect(page.getByText("1–3 trong 3 mã")).toBeVisible();
  await shot(page, "209-codes");

  await page.getByRole("button", { name: "Thêm mã…" }).click();
  const add = page.getByRole("dialog", { name: "Thêm mã coupon" });
  await add.getByLabel("Mã, mỗi dòng một mã").fill("banmoi2\nHAYI10");
  await add.getByRole("button", { name: "Thêm mã" }).click();
  await expect(add.getByText("Mã HAYI10 đã có (ở khuyến mãi này hoặc khuyến mãi khác). Bỏ mã đó rồi lưu lại.")).toBeVisible();
  await shot(page, "209-add-taken");
  await add.getByLabel("Mã, mỗi dòng một mã").fill("banmoi2");
  await add.getByRole("button", { name: "Thêm mã" }).click();
  await expect(page.getByText("Đã thêm 1 mã. Mã mới nằm ở cuối danh sách.")).toBeVisible();

  await page.getByRole("button", { name: "Sinh hàng loạt…" }).click();
  const generate = page.getByRole("dialog", { name: "Sinh mã hàng loạt" });
  await generate.getByLabel("Số lượng").fill("500");
  await generate.getByLabel("Tiền tố (tuỳ chọn)").fill("HY");
  await expect(generate.getByText("HY7K2M9QXA")).toBeVisible();
  await shot(page, "209-generate");
  await generate.getByRole("button", { name: "Sinh 500 mã" }).click();
  await expect(page.getByText("Đã sinh 500 mã dạng HY + 8 ký tự. Mã mới nằm ở cuối danh sách.")).toBeVisible();
  await expect(page.getByText("1–20 trong 504 mã")).toBeVisible();
  await expect(page.getByRole("link", { name: /Mã coupon/ })).toContainText("504");

  const search = page.getByRole("searchbox", { name: "Tìm mã" });
  await search.fill("banmoi");
  await expect(page.getByText("1–2 trong 2 mã")).toBeVisible();
  await expect(page).toHaveURL(/q=banmoi/);
  await shot(page, "220-search");
  await search.fill("zzz");
  await expect(page.getByText("Không có mã nào bắt đầu bằng “zzz”.")).toBeVisible();
  await shot(page, "220-search-empty");
  await page.getByRole("button", { name: "Xoá tìm kiếm" }).click();
  await expect(page.getByText("1–20 trong 504 mã")).toBeVisible();

  await page.getByRole("button", { name: "Tắt mã BANMOI", exact: true }).click();
  const disable = page.getByRole("dialog", { name: "Tắt mã BANMOI?" });
  await shot(page, "209-disable");
  await disable.getByRole("button", { name: "Tắt mã" }).click();
  await expect(page.getByText("Đã tắt mã BANMOI. Khách nhập mã này sẽ thấy “Mã không hợp lệ”.")).toBeVisible();
  await expect(page.getByRole("row", { name: /BANMOI\b.*Đã tắt/ })).toBeVisible();
  await shot(page, "209-disabled");

  expect(sent.map((s) => [s.key, s.body])).toEqual([
    ["POST /promotions/pr-1/coupon-codes", { codes: ["BANMOI2", "HAYI10"] }],
    ["POST /promotions/pr-1/coupon-codes", { codes: ["BANMOI2"] }],
    ["POST /promotions/pr-1/coupon-codes", { generate: { count: 500, prefix: "HY", length: 8 } }],
    ["POST /promotions/pr-1/coupon-codes/cc-BANMOI/disable", undefined],
  ]);
});

test("Owner discounts a category, leaves a product out, and reads it back by name (FE #218)", async ({ page }) => {
  await page.goto("/promotions/new");
  await page.getByLabel("Tên hiển thị cho khách").fill("Trà giảm 5.000 ₫ mỗi ly");
  await page.getByLabel("Mã nội bộ").fill("TEA5K");
  await page.getByRole("radio", { name: /Giảm số tiền/ }).check();
  await page.getByLabel("Số tiền giảm (₫)").fill("5000");
  await page.getByRole("radio", { name: /Danh mục chọn/ }).check();
  await expect(page.getByText("Số tiền này trừ trên từng phần món được giảm, không quá giá của phần đó.")).toBeVisible();

  await page.getByLabel("Thêm danh mục").selectOption({ label: "Trà" });
  await page.getByRole("button", { name: "Thêm", exact: true }).first().click();
  await page.getByLabel("Thêm món hoặc danh mục trừ ra").selectOption({ label: "Trà sữa trân châu" });
  await page.getByRole("button", { name: "Thêm", exact: true }).last().click();
  await page.getByLabel("Tổng giảm tối đa mỗi đơn (₫, tuỳ chọn)").fill("20.000");
  await expect(page.getByRole("complementary", { name: "Khách sẽ được" })).toContainText(
    "Danh mục: Trà (gồm danh mục con) · trừ Trà sữa trân châu",
  );
  await expect(page.getByLabel("Khung giờ đặt đơn từ (tuỳ chọn)")).toBeVisible();
  await shot(page, "218-editor");
  await page.getByRole("button", { name: "Lưu nháp" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Trà giảm 5.000 ₫ mỗi ly" })).toBeVisible();
  expect(sent.at(-1)?.body).toMatchObject({
    benefit: { type: "FIXED_AMOUNT", value: 5000, maxDiscountAmount: 20000 },
    scope: {
      type: "CATEGORY",
      targets: [
        { type: "CATEGORY", id: "c-tea", excluded: false },
        { type: "PRODUCT", id: "p-pearl", excluded: true },
      ],
    },
  });
  const rules = page.getByRole("region", { name: "Quy tắc" });
  await expect(rules).toContainText("Danh mục: Trà (gồm danh mục con) · trừ Trà sữa trân châu");
  await expect(rules).toContainText("Thời gian đặt đơn");
  await shot(page, "218-detail");
});

test("Owner reads the usage log, gives a use back, and simulates a basket (FE #211)", async ({ page }) => {
  await page.goto("/promotions/pr-1");
  await page.getByRole("link", { name: "Lượt dùng" }).click();
  const log = page.getByRole("table", { name: "Nhật ký dùng và trả lại lượt, mới nhất trước" });
  await expect(log).toBeVisible();
  await expect(page.getByText("1–3 trong 3 dòng")).toBeVisible();
  await expect(log.getByRole("row", { name: /HY261227K8P2D.*Trả lại · đơn huỷ/ })).toBeVisible();
  await shot(page, "211-usages");

  await page.getByRole("button", { name: "Trả lại lượt của đơn HY261228Q4M7T" }).click();
  const dialog = page.getByRole("dialog", { name: "Trả lại lượt cho đơn HY261228Q4M7T?" });
  await dialog.getByRole("button", { name: "Trả lại lượt" }).click();
  await expect(dialog.getByText("Ghi lý do trả lại lượt.")).toBeVisible();
  await dialog.getByLabel("Lý do (bắt buộc)").fill("Khách khiếu nại, món làm sai");
  await shot(page, "211-restore");
  await dialog.getByRole("button", { name: "Trả lại lượt" }).click();
  await page.getByLabel("Mã từ ứng dụng xác thực").fill("482913");
  await page.getByRole("button", { name: "Xác thực và tiếp tục" }).click();
  await expect(page.getByText("Đã trả lại lượt của đơn HY261228Q4M7T. Khách dùng lại được mã; đơn giữ nguyên mức giảm.")).toBeVisible();
  await expect(log.getByRole("row", { name: /Trả lại tay.*Ngọc Hà · “Khách khiếu nại, món làm sai”/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Trả lại lượt của đơn/ })).toHaveCount(0);
  await shot(page, "211-restored");

  await page.goto("/promotions");
  await page.getByRole("link", { name: "Thử áp giỏ hàng" }).click();
  await expect(page.getByText("Nhập giỏ hàng rồi bấm “Tính thử”.")).toBeVisible();
  await page.getByRole("combobox", { name: "Chi nhánh" }).selectOption("q1");
  await page.getByLabel("Ngày lấy").fill("2027-01-04");
  await page.getByLabel("Giờ lấy").fill("08:30");
  const search = page.getByRole("searchbox", { name: "Tìm món" });
  await search.fill("trân châu");
  await page.getByRole("button", { name: /Trà sữa trân châu/ }).click();
  const pearl = page.getByRole("group", { name: "Chọn Trà sữa trân châu" });
  await pearl.getByRole("radio", { name: /^L/ }).check();
  await pearl.getByRole("spinbutton", { name: "Số lượng" }).fill("2");
  await pearl.getByRole("button", { name: "Thêm vào đơn" }).click();
  await search.fill("matcha");
  await page.getByRole("button", { name: /Matcha Latte/ }).click();
  await page.getByRole("group", { name: "Chọn Matcha Latte" }).getByRole("button", { name: "Thêm vào đơn" }).click();
  await page.getByRole("textbox", { name: "Khách (tuỳ chọn)" }).fill("0971234302");
  await page.getByRole("textbox", { name: "Mã coupon (tuỳ chọn)" }).fill("FIRST10");
  await page.getByRole("button", { name: "Tính thử" }).click();

  const result = page.getByRole("region", { name: "Kết quả" });
  await expect(result.getByRole("link", { name: "Giảm 10% đơn đầu" })).toBeVisible();
  await expect(result.getByRole("row", { name: /2 × Trà sữa trân châu · Size L/ })).toContainText("99.450");
  await expect(result.getByText("148.950 ₫")).toBeVisible();
  await shot(page, "211-simulate");

  expect(sent.map((s) => [s.key, s.body])).toEqual([
    ["POST /promotions/pr-1/usages/o-u-1/restore", { reason: "Khách khiếu nại, món làm sai" }],
    [
      "POST /promotions/simulate",
      {
        branchId: "q1",
        lines: [
          { productId: "p-pearl", variantId: "p-pearl-l", optionItemIds: [], quantity: 2 },
          { productId: "p-latte", variantId: "p-latte-m", optionItemIds: [], quantity: 1 },
        ],
        fulfillment: { type: "PICKUP", requestedDate: "2027-01-04", slotStart: "08:30" },
        orderType: "INDIVIDUAL",
        couponCode: "FIRST10",
        customerId: "c-my",
      },
    ],
  ]);
});
