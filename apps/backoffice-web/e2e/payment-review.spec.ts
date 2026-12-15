import { type Page, expect, test } from "@playwright/test";

/**
 * Payment Review (D3j screens 33–34, FE #124) happy path against a mocked API (no backend): a cashier opens the
 * queue, opens a Payment and looks at the customer's transfer screenshot through its short-lived link.
 * Set SHOTS_DIR to save the screenshots used in the PR.
 */

const me = {
  userId: "u-c",
  email: "minh@hayi.vn",
  displayName: "Trần Minh",
  mfaEnrolled: true,
  storeRoles: [],
  storePermissions: [],
  branches: [{ branchId: "q1", roles: ["CASHIER"], permissions: ["BRANCH_VIEW", "ORDER_VIEW", "PAYMENT_VIEW"] }],
};

const branch = { branchId: "q1", branchCode: "Q1-LELOI", name: "Quận 1 · Lê Lợi", status: "ACTIVE", timezone: "Asia/Ho_Chi_Minh" };

const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());

const reported = (id: string, code: string, amount: number, minutesAgo: number, hasEvidence: boolean, evidenceUsedElsewhere = false) => ({
  transactionId: id,
  transactionCode: code,
  amount,
  reportedAt: at(-minutesAgo),
  hasEvidence,
  evidenceUsedElsewhere,
});

const queue = [
  {
    paymentId: "p-1",
    orderId: "o-1",
    orderCode: "HY251218K7Q2M",
    labels: ["PENDING_VERIFICATION", "PAYMENT_EXPIRING"],
    method: "MANUAL_QR_TRANSFER",
    requiredPrepaymentAmount: 115000,
    verifiedNetPaidAmount: 0,
    reportedTransactions: [reported("t-1", "HYPAY7K2M9", 115000, 12, true)],
    paymentDueAt: at(2),
    orderStatus: "PENDING",
    slotStart: "15:00",
    requestedDate: today,
  },
  {
    paymentId: "p-2",
    orderId: "o-2",
    orderCode: "HY251218P3D8X",
    labels: ["PENDING_VERIFICATION"],
    method: "MANUAL_QR_TRANSFER",
    requiredPrepaymentAmount: 45000,
    verifiedNetPaidAmount: 0,
    reportedTransactions: [reported("t-2", "HYPAY4QW2T", 45000, 8, false)],
    paymentDueAt: at(12),
    orderStatus: "PENDING",
    slotStart: "15:30",
    requestedDate: today,
  },
  {
    paymentId: "p-3",
    orderId: "o-3",
    orderCode: "HY251218M9C1R",
    labels: ["PENDING_VERIFICATION", "PARTIALLY_PAID", "UNDERPAYMENT"],
    method: "MANUAL_QR_TRANSFER",
    requiredPrepaymentAmount: 90000,
    verifiedNetPaidAmount: 60000,
    reportedTransactions: [reported("t-3a", "HYPAY1AAAA", 60000, 30, false), reported("t-3b", "HYPAY8ZK5N", 30000, 4, true, true)],
    paymentDueAt: at(22),
    orderStatus: "PENDING",
    slotStart: "16:00",
    requestedDate: today,
  },
  {
    paymentId: "p-4",
    orderId: "o-4",
    orderCode: "HY251218B2L6V",
    labels: ["REVIEW_REQUIRED"],
    method: "MANUAL_QR_TRANSFER",
    requiredPrepaymentAmount: 70000,
    verifiedNetPaidAmount: 0,
    reportedTransactions: [],
    paymentDueAt: at(-23),
    orderStatus: "PENDING",
    slotStart: "14:30",
    requestedDate: today,
  },
];

const payment = {
  paymentId: "p-1",
  orderId: "o-1",
  orderCode: "HY251218K7Q2M",
  branchId: "q1",
  method: "MANUAL_QR_TRANSFER",
  prepaymentRequirement: "FULL_PREPAYMENT_REQUIRED",
  payableAmount: 115000,
  requiredPrepaymentAmount: 115000,
  paidAmount: 0,
  refundedAmount: 0,
  verifiedNetPaidAmount: 0,
  outstandingAmount: 115000,
  settlementStatus: "UNPAID",
  workflowState: "PENDING_VERIFICATION",
  paymentDueAt: at(2),
  labels: ["PENDING_VERIFICATION", "PAYMENT_EXPIRING"],
  transactions: [
    { transactionId: "t-0", transactionCode: "HYPAY3B8R1", method: "MANUAL_QR_TRANSFER", amount: 115000, status: "EXPIRED", customerReportedAt: null, verifiedAt: null, expiresAt: at(-16), hasEvidence: false, providerReference: null, failureReason: null },
    { transactionId: "t-1", transactionCode: "HYPAY7K2M9", method: "MANUAL_QR_TRANSFER", amount: 115000, status: "CUSTOMER_REPORTED", customerReportedAt: at(-12), verifiedAt: null, expiresAt: at(-3), hasEvidence: true, providerReference: null, failureReason: null },
  ],
  version: 3,
};

/** A phone screenshot of a bank app, drawn as SVG (the storage serves the customer's file as it is). */
const screenshot = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="640" viewBox="0 0 360 640">
<rect width="360" height="640" fill="#f4f6fb"/><rect width="360" height="72" fill="#0b6b3a"/>
<text x="20" y="46" font-family="sans-serif" font-size="20" fill="#fff">Chuyển tiền thành công</text>
<text x="20" y="140" font-family="sans-serif" font-size="16" fill="#555">Số tiền</text>
<text x="20" y="176" font-family="sans-serif" font-size="30" font-weight="bold" fill="#111">115.000 VND</text>
<text x="20" y="240" font-family="sans-serif" font-size="16" fill="#555">Nội dung</text>
<text x="20" y="270" font-family="sans-serif" font-size="20" fill="#111">HYPAY7K2M9</text>
<text x="20" y="330" font-family="sans-serif" font-size="16" fill="#555">Mã giao dịch</text>
<text x="20" y="360" font-family="sans-serif" font-size="20" fill="#111">FT25284123456</text></svg>`;

const orderDetail = {
  orderId: "o-1",
  orderCode: "HY251218K7Q2M",
  fulfillment: { requestedDate: today, slotStart: "15:00", slotEnd: "15:30" },
};

let links = 0;

async function mockApi(page: Page) {
  links = 0;
  await page.route("https://storage.test/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: screenshot }));
  await page.route("**/api/backoffice/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const key = `${request.method()} ${url.pathname.replace(/.*\/api\/backoffice\/v1/, "")}`;
    if (key === "GET /auth/me") return route.fulfill({ json: me });
    if (key === "GET /branches") return route.fulfill({ json: { items: [branch] } });
    if (key === "GET /branches/q1/events") return route.fulfill({ status: 204 });
    if (key === "GET /branches/q1/payment-review-queue") {
      const label = url.searchParams.get("label");
      const items = label ? queue.filter((i) => i.labels.includes(label)) : queue;
      return route.fulfill({ json: { items, page: { number: 0, size: 50, totalItems: items.length, totalPages: 1 } } });
    }
    if (key === "GET /branches/q1/payments/p-1") return route.fulfill({ json: payment });
    if (key === "GET /branches/q1/orders/o-1") return route.fulfill({ json: orderDetail });
    if (key === "GET /branches/q1/payments/p-1/transactions/t-1/evidence") {
      links += 1;
      return route.fulfill({ json: { url: `https://storage.test/evidence/t-1.svg?sig=${links}`, expiresAt: at(5) }, headers: { "Cache-Control": "no-store" } });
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

test("Cashier opens the payment queue, a payment and its transfer screenshot", async ({ page }) => {
  await page.goto("/branches/q1/payments");
  await expect(page.getByRole("heading", { level: 1, name: "Duyệt thanh toán" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Tất cả 4" })).toHaveAttribute("aria-pressed", "true");
  const first = page.getByRole("row", { name: /HY251218K7Q2M/ });
  await expect(first).toContainText("Sắp hết hạn");
  await expect(first).toContainText("có ảnh");
  await expect(page.getByRole("row", { name: /HY251218M9C1R/ })).toContainText("Ảnh này cũng gắn với đơn khác");
  await shot(page, "33-payment-queue");

  await page.getByRole("button", { name: "Chờ kiểm tra" }).click();
  await expect(page.getByRole("button", { name: "Chờ kiểm tra 3" })).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/label=PENDING_VERIFICATION/);
  await expect(page.getByRole("row", { name: /HY251218B2L6V/ })).toHaveCount(0);

  await page.getByRole("link", { name: "HY251218K7Q2M" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Thanh toán đơn HY251218K7Q2M" })).toBeVisible();
  await expect(page.getByRole("row", { name: /HYPAY7K2M9/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("complementary", { name: "Số tiền" })).toContainText("15:00 – 15:30");

  const evidence = page.getByRole("region", { name: "Ảnh chuyển khoản của khách" });
  const img = evidence.getByRole("img", { name: "Ảnh chuyển khoản khách gửi cho HYPAY7K2M9" });
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  expect(links).toBe(1);
  // The pointer is still where the order link was; move it so the screenshot shows the selected row, not a hover.
  await page.mouse.move(0, 0);
  await shot(page, "34-payment-detail");

  await evidence.getByRole("button", { name: "Xoay" }).click();
  await expect(evidence.getByRole("link", { name: /Mở tab mới/ })).toHaveAttribute("href", /storage\.test\/evidence\/t-1\.svg/);
});
