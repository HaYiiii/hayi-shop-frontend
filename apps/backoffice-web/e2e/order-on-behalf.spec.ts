import { type Page, expect, test } from "@playwright/test";

/**
 * Create an order on behalf (D3i screen 32, FE #108) against a mocked API (no backend): find the Customer, add a
 * drink, pick a slot, preview, create, land on the new Order. Set SHOTS_DIR to save the screenshots used in the PR.
 */

const me = {
  userId: "u-s",
  email: "lan@hayi.vn",
  displayName: "Lan",
  mfaEnrolled: true,
  storeRoles: [],
  storePermissions: [],
  branches: [{ branchId: "q1", roles: ["CASHIER"], permissions: ["BRANCH_VIEW", "ORDER_VIEW", "ORDER_CREATE_ON_BEHALF"] }],
};
const branch = { branchId: "q1", branchCode: "Q1-LELOI", name: "Quận 1 · Lê Lợi", status: "ACTIVE", timezone: "Asia/Ho_Chi_Minh" };
const product = {
  productId: "p1",
  slug: "matcha-latte",
  name: "Matcha latte",
  description: null,
  images: [],
  availability: "AVAILABLE",
  variants: [
    { variantId: "vm", name: "M", price: 45000, isDefault: true, availability: "AVAILABLE" },
    { variantId: "vl", name: "L", price: 55000, isDefault: false, availability: "AVAILABLE" },
  ],
  optionGroups: [
    {
      optionGroupId: "g1",
      name: "Đá",
      selectionType: "SINGLE",
      minSelect: 1,
      maxSelect: 1,
      items: [
        { optionItemId: "o1", name: "Đá thường", extraPrice: 0, isDefaultSelected: true, availability: "AVAILABLE" },
        { optionItemId: "o2", name: "Ít đá", extraPrice: 0, isDefaultSelected: false, availability: "AVAILABLE" },
      ],
    },
  ],
  sellingSchedule: null,
};
const pricing = {
  pricingResult: "VALID",
  fingerprint: "fp1",
  cartVersion: 0,
  lines: [{ cartItemId: "l1", quantity: 2, unitPrice: 55000, previousUnitPrice: null, priceChange: "UNCHANGED", grossLineTotal: 110000, productDiscountAmount: 0, orderDiscountAllocated: 0, netLineTotal: 110000, issues: [] }],
  appliedPromotions: [],
  coupon: null,
  totals: { grossProductSubtotal: 110000, productDiscountTotal: 0, orderDiscountTotal: 0, deliveryFee: 0, deliveryDiscountTotal: 0, grandTotal: 110000 },
  fulfillment: { status: "OK", requestedDate: "2026-12-06", slotStart: "14:30", slotEnd: "14:45" },
  recipient: { name: "Minh Trần", phone: "0901234567" },
  payment: { method: "PAY_AT_STORE", prepaymentRequirement: "NOT_REQUIRED", requiredPrepaymentAmount: 0 },
  availablePaymentMethods: [],
  issues: [],
};
const detail = {
  orderId: "o9",
  orderCode: "HY261206ZZ9QX",
  orderType: "INDIVIDUAL",
  source: "STAFF_ON_BEHALF",
  branch: { branchId: "q1", name: "Quận 1 · Lê Lợi", timezone: "Asia/Ho_Chi_Minh" },
  status: "PENDING",
  fulfillment: { type: "PICKUP", timing: "SCHEDULED", requestedDate: "2026-12-06", slotStart: "14:30", slotEnd: "14:45" },
  recipient: { name: "Minh Trần", phone: "090****567" },
  customerNote: null,
  items: [
    {
      orderItemId: "i1",
      lineNo: 1,
      productName: "Matcha latte",
      variantName: "L",
      options: [{ optionGroupName: "Đá", optionItemName: "Ít đá", extraPrice: 0 }],
      note: null,
      quantity: 2,
      unitPrice: 55000,
      grossLineTotal: 110000,
      productDiscountAmount: 0,
      orderDiscountAllocated: 0,
      netLineTotal: 110000,
      participant: null,
    },
  ],
  discounts: [],
  totals: pricing.totals,
  payment: { paymentId: "p1", method: "PAY_AT_STORE", settlementStatus: "UNPAID", workflowState: "NONE", payableAmount: 110000, paidAmount: 0, refundedAmount: 0, outstandingAmount: 110000 },
  timeline: [{ status: "PENDING", at: "2026-12-06T07:02:00Z" }],
  pendingRevision: null,
  allowedActions: ["CONFIRM", "CANCEL"],
  selfCancelDeadline: null,
  version: 1,
};

let creates: string[];

async function mockApi(page: Page) {
  creates = [];
  await page.route("**/api/public/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/.*\/api\/public\/v1/, "");
    if (path === "/branches/q1/menu")
      return route.fulfill({
        json: {
          branchId: "q1",
          evaluatedAt: "2026-12-06T07:00:00Z",
          collections: [],
          categories: [{ categoryId: "k1", name: "Matcha", slug: "matcha", imageUrl: null, children: [], products: [{ productId: "p1", slug: "matcha-latte", name: "Matcha latte", primaryImageUrl: null, fromPrice: 45000, availability: "AVAILABLE", tags: [] }] }],
        },
      });
    if (path === "/branches/q1/products/p1") return route.fulfill({ json: product });
    if (path === "/branches/q1/fulfillment/slots")
      return route.fulfill({
        json: {
          branchId: "q1",
          fulfillmentType: "PICKUP",
          timezone: "Asia/Ho_Chi_Minh",
          asapAvailable: false,
          days: [{ date: "2026-12-06", isOpen: true, slots: [{ slotStart: "14:15", slotEnd: "14:30", status: "FULL" }, { slotStart: "14:30", slotEnd: "14:45", status: "AVAILABLE" }, { slotStart: "14:45", slotEnd: "15:00", status: "CUTOFF_PASSED" }] }],
        },
      });
    return route.fulfill({ status: 404, json: { status: 404, code: "NOT_FOUND" } });
  });
  await page.route("**/api/backoffice/v1/**", async (route) => {
    const request = route.request();
    const key = `${request.method()} ${new URL(request.url()).pathname.replace(/.*\/api\/backoffice\/v1/, "")}`;
    if (key === "GET /auth/me") return route.fulfill({ json: me });
    if (key === "GET /branches") return route.fulfill({ json: { items: [branch] } });
    if (key === "GET /customers") return route.fulfill({ json: { items: [{ customerId: "c1", displayName: "Minh Trần", phoneMasked: "090****567", phone: "0901234567" }] } });
    if (key === "POST /branches/q1/orders/preview") return route.fulfill({ json: pricing });
    if (key === "POST /branches/q1/orders") {
      creates.push(request.headers()["idempotency-key"] ?? "");
      return route.fulfill({ status: 201, json: { orderId: "o9", orderCode: "HY261206ZZ9QX", status: "PENDING", grandTotal: 110000, payment: { method: "PAY_AT_STORE", settlementStatus: "UNPAID" } } });
    }
    if (key === "GET /branches/q1/orders/o9") return route.fulfill({ json: detail });
    if (key === "GET /branches/q1/events") return route.abort();
    return route.fulfill({ status: 404, json: { status: 404, code: "NOT_FOUND" } });
  });
}

async function shot(page: Page, name: string) {
  if (!process.env.SHOTS_DIR) return;
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: true });
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockApi(page);
});

test("Staff creates an Order for a Customer and lands on it", async ({ page }) => {
  await page.goto("/branches/q1/orders/new");
  await page.getByRole("textbox", { name: "Số điện thoại khách" }).fill("0901234567");
  await page.getByRole("button", { name: "Tìm" }).click();
  await page.getByRole("button", { name: "Chọn Minh Trần · 090****567" }).click();

  await page.getByRole("searchbox", { name: "Tìm món" }).fill("matcha");
  await page.getByRole("button", { name: /Matcha latte/ }).click();
  const picker = page.getByRole("group", { name: "Chọn Matcha latte" });
  await picker.getByRole("radio", { name: "L · 55.000 ₫" }).check();
  await picker.getByRole("radio", { name: "Ít đá" }).check();
  await picker.getByRole("spinbutton", { name: "Số lượng" }).fill("2");
  await picker.getByRole("button", { name: "Thêm vào đơn" }).click();

  await expect(page.getByRole("button", { name: "14:15 · đầy" })).toHaveAttribute("aria-disabled", "true");
  await page.getByRole("button", { name: "14:30" }).click();
  const preview = page.getByRole("region", { name: "Xem trước" });
  await expect(preview.getByText("Tổng cộng")).toBeVisible();
  await shot(page, "32-order-on-behalf");

  await preview.getByRole("button", { name: "Tạo đơn" }).click();
  await expect(page.getByRole("heading", { name: "Đơn HY261206ZZ9QX" })).toBeVisible();
  expect(creates).toHaveLength(1);
});
