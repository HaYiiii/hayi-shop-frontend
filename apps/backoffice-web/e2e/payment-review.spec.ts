import { type Page, expect, test } from "@playwright/test";

/**
 * Payment Review (D3j screens 33–37) happy paths against a mocked API (no backend): a cashier opens the queue, a
 * Payment and the customer's transfer screenshot (FE #124); verifies the transfer and confirms the Order, and the
 * Board explains a confirm refused for the prepayment (FE #125). Set SHOTS_DIR to save the screenshots used in the PR.
 */

const viewOnly = ["BRANCH_VIEW", "ORDER_VIEW", "PAYMENT_VIEW"];
const cashier = [...viewOnly, "PAYMENT_VERIFY", "PAYMENT_HOLD", "ORDER_CONFIRM", "ORDER_CANCEL"];

const meWith = (permissions: string[]) => ({
  userId: "u-c",
  email: "minh@hayi.vn",
  displayName: "Trần Minh",
  mfaEnrolled: true,
  storeRoles: [],
  storePermissions: [],
  branches: [{ branchId: "q1", roles: ["CASHIER"], permissions }],
});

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
    openRefund: null,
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
    openRefund: null,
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
    openRefund: null,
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
    openRefund: null,
  },
  {
    // A paid Order cancelled by the shop: the system opened a refund (G6), and one more refund is open (D3k screen 43).
    paymentId: "p-5",
    orderId: "o-5",
    orderCode: "HY251218C4N8Q",
    labels: ["REFUND_REQUESTED"],
    method: "MANUAL_QR_TRANSFER",
    requiredPrepaymentAmount: 115000,
    verifiedNetPaidAmount: 115000,
    reportedTransactions: [],
    paymentDueAt: null,
    orderStatus: "CANCELLED",
    slotStart: "17:00",
    requestedDate: today,
    openRefund: {
      refundId: "r-5",
      amount: 115000,
      status: "REQUESTED",
      method: "MANUAL_BANK_TRANSFER",
      createdBy: { type: "SYSTEM", displayName: null },
      createdAt: at(-10),
      approvedBy: null,
      approvedAt: null,
      openRefundCount: 2,
    },
  },
  {
    // BR1/BR2: the Order was cancelled while the customer's transfer was still reported (FE #215).
    paymentId: "p-6",
    orderId: "o-6",
    orderCode: "HY251218L8T3V",
    labels: ["CANCELLED_TRANSFER_PENDING"],
    method: "MANUAL_QR_TRANSFER",
    requiredPrepaymentAmount: 115000,
    verifiedNetPaidAmount: 0,
    reportedTransactions: [reported("t-1", "HYPAY7K2M9", 115000, 12, true)],
    paymentDueAt: null,
    orderStatus: "CANCELLED",
    slotStart: "17:30",
    requestedDate: today,
    openRefund: null,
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
  refundableAmount: 0,
  verifiedNetPaidAmount: 0,
  outstandingAmount: 115000,
  settlementStatus: "UNPAID",
  workflowState: "PENDING_VERIFICATION",
  paymentDueAt: at(2),
  labels: ["PENDING_VERIFICATION", "PAYMENT_EXPIRING"],
  transactions: [
    { transactionId: "t-0", transactionCode: "HYPAY3B8R1", method: "MANUAL_QR_TRANSFER", amount: 115000, receivedAmount: null, status: "EXPIRED", customerReportedAt: null, verifiedAt: null, expiresAt: at(-16), hasEvidence: false, providerReference: null, failureReason: null },
    { transactionId: "t-1", transactionCode: "HYPAY7K2M9", method: "MANUAL_QR_TRANSFER", amount: 115000, receivedAmount: null, status: "CUSTOMER_REPORTED", customerReportedAt: at(-12), verifiedAt: null, expiresAt: at(-3), hasEvidence: true, providerReference: null, failureReason: null },
  ],
  holds: [],
  refunds: [] as object[],
  version: 3,
};

/** The Payment once the cashier verified the full amount (Decision BI). */
const paid = {
  ...payment,
  paidAmount: 115000,
  verifiedNetPaidAmount: 115000,
  refundableAmount: 115000,
  outstandingAmount: 0,
  settlementStatus: "PAID",
  workflowState: "NONE",
  labels: [],
  transactions: [
    payment.transactions[0],
    { ...payment.transactions[1], status: "SUCCEEDED", receivedAmount: 115000, verifiedAt: at(0), providerReference: "FT25284123456" },
  ],
  version: 4,
};

/** The same Payment once its Order was cancelled with the transfer still reported (Decision BR1, BR2). */
const cancelledPayment = {
  ...payment,
  paymentId: "p-6",
  orderId: "o-6",
  orderCode: "HY251218L8T3V",
  settlementStatus: "CANCELLED",
  workflowState: "NONE",
  paymentDueAt: null,
  labels: ["CANCELLED_TRANSFER_PENDING"],
};

/** A late verify (BR3): the money is in, the Payment stays CANCELLED and the system requests a Refund of it. */
const lateVerified = {
  ...cancelledPayment,
  paidAmount: 115000,
  verifiedNetPaidAmount: 115000,
  refundableAmount: 115000,
  labels: ["REFUND_REQUESTED"],
  transactions: paid.transactions,
  refunds: [
    {
      refundId: "r-9",
      refundCode: "HYRF9C4N2T",
      amount: 115000,
      status: "REQUESTED",
      method: "MANUAL_BANK_TRANSFER",
      reasonCode: "ORDER_CANCELLED",
      reasonText: null,
      providerReference: null,
      requestedByUserId: null,
      approvedByUserId: null,
      createdAt: at(0),
      approvedAt: null,
      completedAt: null,
    },
  ],
  version: 4,
};

const qr = (eligible: boolean, reasons: string[], settlementStatus: string) => ({
  method: "MANUAL_QR_TRANSFER",
  settlementStatus,
  workflowState: "PENDING_VERIFICATION",
  eligibleForConfirmation: eligible,
  ineligibleReasons: reasons,
});

const slotEnds: Record<string, string> = { "14:30": "15:00", "15:00": "15:30", "15:30": "16:00", "16:00": "16:30" };

const boardItem = (orderId: string, orderCode: string, recipientName: string, status: string, slotStart: string, pay: object, allowedActions: string[]) => ({
  orderId,
  orderCode,
  status,
  requestedDate: today,
  slotStart,
  slotEnd: slotEnds[slotStart],
  minutesToSlot: 40,
  isLate: false,
  itemCount: 2,
  grandTotal: 115000,
  recipientName,
  recipientPhoneMasked: "090****218",
  payment: pay,
  checklistProgress: { done: 0, total: 2 },
  allowedActions,
});

const board = [
  boardItem("o-5", "HY251218R8K3W", "Chị Lan", "CONFIRMED", "14:30", qr(false, ["PREPAYMENT_NOT_SATISFIED"], "PARTIALLY_PAID"), ["CANCEL"]),
  boardItem("o-1", "HY251218K7Q2M", "Chị Hà", "PENDING", "15:00", qr(true, [], "PAID"), ["CONFIRM", "CANCEL"]),
  boardItem("o-2", "HY251218P3D8X", "Chị My", "PENDING", "15:30", qr(false, ["PAYMENT_PENDING_VERIFICATION"], "UNPAID"), ["CANCEL"]),
  boardItem("o-3", "HY251218M9C1R", "Anh Huy", "PENDING", "16:00", qr(false, ["PREPAYMENT_NOT_SATISFIED"], "PARTIALLY_PAID"), ["CANCEL"]),
];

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
  status: "PENDING",
  fulfillment: { requestedDate: today, slotStart: "15:00", slotEnd: "15:30" },
};

let links = 0;
/** What the mocked API was sent, by route key. */
let sent: Map<string, { body: unknown; key: string | null; ifMatch: string | null }>;

/** A Staff refund as the server creates it (API 05 §3.4, Decision BK4): REQUESTED, waiting for REFUND_APPROVE. */
const requestedRefund = (amount: number) => ({
  refundId: "r-1",
  refundCode: "HYRF7M2Q4K",
  amount,
  status: "REQUESTED",
  method: "MANUAL_BANK_TRANSFER",
  reasonCode: "OUT_OF_STOCK",
  reasonText: "Hết topping trân châu",
  providerReference: null,
  requestedByUserId: "u-c",
  approvedByUserId: null,
  createdAt: at(0),
  approvedAt: null,
  completedAt: null,
});

async function mockApi(page: Page, permissions = viewOnly, refuseConfirm = false, start: object = payment) {
  links = 0;
  sent = new Map();
  let current: object = start;
  let steppedUp = false;
  await page.route("https://storage.test/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: screenshot }));
  await page.route("**/api/backoffice/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    // The cancelled Order's Payment (p-6) is served by the same handlers as p-1.
    const key = `${request.method()} ${url.pathname.replace(/.*\/api\/backoffice\/v1/, "").replace("/payments/p-6", "/payments/p-1")}`;
    if (request.method() === "POST") sent.set(key, { body: request.postDataJSON(), key: request.headers()["idempotency-key"] ?? null, ifMatch: request.headers()["if-match"] ?? null });
    if (key === "GET /auth/me") return route.fulfill({ json: meWith(permissions) });
    if (key === "GET /branches") return route.fulfill({ json: { items: [branch] } });
    if (key === "GET /branches/q1/events") return route.fulfill({ status: 204 });
    if (key === "GET /branches/q1/payment-review-queue") {
      const label = url.searchParams.get("label");
      const items = label ? queue.filter((i) => i.labels.includes(label)) : queue;
      return route.fulfill({ json: { items, page: { number: 0, size: 50, totalItems: items.length, totalPages: 1 } } });
    }
    if (key === "GET /branches/q1/payments/p-1") return route.fulfill({ json: current });
    if (key === "POST /branches/q1/payments/p-1/transactions/t-1/verify") {
      const late = start === cancelledPayment;
      current = late ? lateVerified : paid;
      return route.fulfill({ json: { payment: current, orderEligibleForConfirmation: !late } });
    }
    if (key === "POST /branches/q1/payments/p-1/refunds") {
      const { amount } = request.postDataJSON() as { amount: number };
      // A refund request does not move the Payment version or refundedAmount (BE #184).
      current = { ...start, refunds: [requestedRefund(amount)], refundableAmount: 115000 - amount };
      return route.fulfill({ status: 201, json: { refundId: "r-1", payment: current } });
    }
    if (key === "POST /auth/step-up") {
      steppedUp = true;
      return route.fulfill({ status: 204 });
    }
    if (key === "POST /branches/q1/payments/p-1/refunds/r-1/approve") {
      // Approving needs a fresh step-up (API 05 §3.4, API 01 §7).
      if (!steppedUp)
        return route.fulfill({ status: 403, contentType: "application/problem+json", body: JSON.stringify({ status: 403, code: "STEP_UP_REQUIRED" }) });
      const requested = (current as typeof paid).refunds[0] as ReturnType<typeof requestedRefund>;
      current = { ...current, refunds: [{ ...requested, status: "APPROVED", approvedByUserId: "u-c", approvedAt: at(0) }] };
      return route.fulfill({ json: { refundId: "r-1", payment: current } });
    }
    // Processing (API 05 §3.4, BK7): each answer is the whole Payment.
    const refundNow = () => (current as typeof paid).refunds[0] as ReturnType<typeof requestedRefund>;
    if (key === "POST /branches/q1/payments/p-1/refunds/r-1/start-processing") {
      current = { ...current, refunds: [{ ...refundNow(), status: "PROCESSING" }] };
      return route.fulfill({ json: { refundId: "r-1", payment: current } });
    }
    if (key === "POST /branches/q1/payments/p-1/refunds/r-1/complete") {
      const { providerReference } = request.postDataJSON() as { providerReference: string | null };
      const done = { ...refundNow(), status: "COMPLETED", providerReference, completedAt: at(0), hasEvidence: true };
      // BK6: part of the verified amount went back.
      current = {
        ...current,
        refunds: [done],
        refundedAmount: done.amount,
        // ERD 09: SUCCEEDED − COMPLETED refunds.
        verifiedNetPaidAmount: 115000 - done.amount,
        settlementStatus: "PARTIALLY_REFUNDED",
        refundableAmount: 115000 - done.amount,
      };
      return route.fulfill({ json: { refundId: "r-1", payment: current } });
    }
    if (key === "GET /branches/q1/payments/p-1/refunds/r-1/evidence")
      return route.fulfill({ json: { url: "https://storage.test/refund/r-1.png?sig=1", expiresAt: at(5) }, headers: { "Cache-Control": "no-store" } });
    if (key === "POST /uploads") {
      return route.fulfill({
        status: 201,
        json: {
          storedObjectId: "o-ev",
          upload: { method: "PUT", url: "https://storage.test/put?sig=1", headers: { "Content-Type": "image/png" }, expiresAt: at(10) },
          constraints: { maxSizeBytes: 5242880, allowedMimeTypes: ["image/jpeg", "image/png", "image/webp", "application/pdf"] },
        },
      });
    }
    if (key === "POST /uploads/o-ev/finalize") {
      // Refund evidence is private: no public URL (API 06 §1).
      return route.fulfill({ json: { storedObjectId: "o-ev", status: "ACTIVE", detectedMimeType: "image/png", sizeBytes: 182_400, width: 900, height: 1600, publicUrl: null } });
    }
    if (key === "POST /branches/q1/orders/o-1/confirm") {
      // The prepayment changed after the Board loaded: the server refuses with the amounts (API 04 §3.2).
      if (refuseConfirm)
        return route.fulfill({
          status: 422,
          contentType: "application/problem+json",
          body: JSON.stringify({
            status: 422,
            code: "PREPAYMENT_NOT_SATISFIED",
            requiredPrepaymentAmount: 115000,
            verifiedNetPaidAmount: 100000,
            reasons: ["PREPAYMENT_NOT_SATISFIED"],
          }),
        });
      return route.fulfill({ json: { ...orderDetail, status: "CONFIRMED" } });
    }
    if (key === "GET /branches/q1/orders") return route.fulfill({ json: { items: board, page: { number: 0, size: 20, totalItems: board.length, totalPages: 1 } } });
    if (key === "GET /branches/q1/orders/o-1") return route.fulfill({ json: orderDetail });
    if (key === "GET /branches/q1/payments/p-1/transactions/t-1/evidence") {
      links += 1;
      return route.fulfill({ json: { url: `https://storage.test/evidence/t-1.svg?sig=${links}`, expiresAt: at(5) }, headers: { "Cache-Control": "no-store" } });
    }
    return route.fulfill({ status: 404, json: { status: 404, code: "NOT_FOUND" } });
  });
}

/** A modal's backdrop covers only the viewport, so shots with a dialog open pass `fullPage = false`. */
async function shot(page: Page, name: string, fullPage = true) {
  if (!process.env.SHOTS_DIR) return;
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage });
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
});

test("Cashier opens the payment queue, a payment and its transfer screenshot", async ({ page }) => {
  await mockApi(page);
  await page.goto("/branches/q1/payments");
  await expect(page.getByRole("heading", { level: 1, name: "Duyệt thanh toán" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Tất cả 6" })).toHaveAttribute("aria-pressed", "true");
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

test("The queue's 'Hoàn tiền' column shows the oldest open refund, and the refund filter keeps it (FE #190)", async ({ page }) => {
  await mockApi(page);
  await page.goto("/branches/q1/payments");
  await expect(page.getByRole("columnheader", { name: "Hoàn tiền" })).toBeVisible();
  const cancelled = page.getByRole("row", { name: /HY251218C4N8Q/ });
  await expect(cancelled).toContainText(/115\.000\s₫ · hệ thống/);
  await expect(cancelled).toContainText(/Huỷ đơn .* · kiểm tra số tiền/);
  await expect(cancelled).toContainText("+1");
  await expect(page.getByRole("row", { name: /HY251218K7Q2M/ })).toContainText("Không có hoàn tiền");
  await shot(page, "43-payment-queue-refund");

  await page.getByRole("button", { name: /^Hoàn do huỷ đơn/ }).click();
  await expect(page).toHaveURL(/label=REFUND_REQUESTED/);
  await expect(page.getByRole("row", { name: /HY251218C4N8Q/ })).toContainText(/115\.000\s₫ · hệ thống/);
  await expect(page.getByRole("row", { name: /HY251218K7Q2M/ })).toHaveCount(0);
});

test("Cashier verifies a reported transfer, then confirms the Order (FE #125)", async ({ page }) => {
  await mockApi(page, cashier);
  await page.goto("/branches/q1/payments/p-1");
  const form = page.getByRole("form", { name: "Xác nhận tiền cho HYPAY7K2M9" });
  await expect(form.getByLabel("Số tiền thực nhận")).toHaveValue("115.000");
  await form.getByLabel("Mã giao dịch ngân hàng").fill("FT25284123456");
  await page.mouse.move(0, 0);
  await shot(page, "35-payment-actions");

  await form.getByRole("button", { name: "Xác nhận đã nhận tiền" }).click();
  const result = page.getByRole("status", { name: "Kết quả xác nhận tiền" });
  await expect(result).toContainText("Đơn đủ điều kiện xác nhận.");
  const verify = sent.get("POST /branches/q1/payments/p-1/transactions/t-1/verify")!;
  expect(verify.body).toMatchObject({ receivedAmount: 115000, providerReference: "FT25284123456" });
  expect(verify.key).toBeTruthy();

  await result.getByRole("button", { name: "Xác nhận đơn" }).click();
  await expect(page.getByText("Đã xác nhận đơn HY251218K7Q2M.")).toBeVisible();
  expect(sent.has("POST /branches/q1/orders/o-1/confirm")).toBe(true);
  await shot(page, "35b-payment-verified");
});

test("The Board shows each Order's prepayment and explains a refused confirm (FE #125)", async ({ page }) => {
  await mockApi(page, cashier, true);
  await page.goto("/branches/q1/orders");
  await expect(page.getByRole("row", { name: /HY251218K7Q2M/ })).toContainText("Đủ trả trước");
  await expect(page.getByRole("row", { name: /HY251218M9C1R/ })).toContainText("Chưa đủ trả trước");
  await expect(page.getByRole("row", { name: /HY251218P3D8X/ })).toContainText("Chờ kiểm tra chuyển khoản");
  await expect(page.getByRole("row", { name: /HY251218R8K3W/ })).toContainText("Cần thu đủ trước khi pha.");
  await shot(page, "37-board-prepayment");

  await page.getByRole("button", { name: "Xác nhận đơn HY251218K7Q2M" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Chưa xác nhận được đơn HY251218K7Q2M" });
  await expect(dialog).toContainText("Còn thiếu");
  await expect(dialog).toContainText("15.000");
  await expect(dialog.getByRole("link", { name: "Mở đơn" })).toHaveAttribute("href", "/branches/q1/orders/o-1");
  await shot(page, "37b-confirm-refused", false);
});

test("Cashier asks for a partial refund on a paid Payment; it is listed as waiting for approval (FE #144)", async ({ page }) => {
  await mockApi(page, [...cashier, "REFUND_REQUEST"], false, paid);
  await page.goto("/branches/q1/payments/p-1");
  const refunds = page.getByRole("region", { name: "Hoàn tiền" });
  await expect(refunds).toContainText("Chưa có hoàn tiền nào.");

  await refunds.getByRole("button", { name: "Tạo hoàn tiền…" }).click();
  const dialog = page.getByRole("dialog", { name: "Tạo hoàn tiền cho đơn HY251218K7Q2M" });
  await expect(dialog.getByLabel("Số tiền hoàn")).toHaveValue("115.000");
  await expect(dialog).toContainText("Còn hoàn được 115.000");
  await dialog.getByLabel("Số tiền hoàn").fill("30000");
  await dialog.getByRole("radio", { name: "Hết nguyên liệu" }).check();
  await dialog.getByLabel(/Ghi rõ/).fill("Hết topping trân châu");
  await shot(page, "39-refund-create", false);

  await dialog.getByRole("button", { name: "Tạo yêu cầu hoàn 30.000 ₫" }).click();
  await expect(page.getByRole("status")).toContainText("Đã tạo yêu cầu hoàn 30.000 ₫ (HYRF7M2Q4K). Chờ người có quyền duyệt.");
  await expect(dialog).toHaveCount(0);
  const row = refunds.getByRole("row", { name: /HYRF7M2Q4K/ });
  await expect(row).toContainText("Chờ duyệt");
  await expect(row).toContainText("Hết nguyên liệu · “Hết topping trân châu”");
  const sentRefund = sent.get("POST /branches/q1/payments/p-1/refunds")!;
  expect(sentRefund.body).toEqual({ amount: 30000, method: "MANUAL_BANK_TRANSFER", reasonCode: "OUT_OF_STOCK", reasonText: "Hết topping trân châu" });
  expect(sentRefund.key).toBeTruthy();
  await page.mouse.move(0, 0);
  await shot(page, "38-refund-panel");
});

test("Manager approves a refund after step-up; adjust and reject ask for a reason (FE #145)", async ({ page }) => {
  // Requested by another staff member (u-a), so no self-approve note.
  const waiting = { ...paid, refunds: [{ ...requestedRefund(30000), requestedByUserId: "u-a" }] };
  await mockApi(page, [...cashier, "REFUND_REQUEST", "REFUND_APPROVE"], false, waiting);
  await page.goto("/branches/q1/payments/p-1");
  const refunds = page.getByRole("region", { name: "Hoàn tiền" });
  const row = refunds.getByRole("row", { name: /HYRF7M2Q4K/ });

  await row.getByRole("button", { name: "Sửa số tiền…" }).click();
  const adjust = page.getByRole("dialog", { name: "Sửa số tiền hoàn HYRF7M2Q4K" });
  await adjust.getByLabel("Số tiền hoàn mới").fill("25000");
  await adjust.getByLabel(/Lý do sửa/).fill("Khách lấy lại 1 topping");
  await shot(page, "40b-refund-adjust", false);
  await adjust.getByRole("button", { name: "Quay lại" }).click();

  await row.getByRole("button", { name: "Từ chối…" }).click();
  const reject = page.getByRole("dialog", { name: /^Từ chối hoàn 30\.000\s₫\?$/ });
  await reject.getByRole("button", { name: "Từ chối hoàn tiền" }).click();
  await expect(reject).toContainText("Ghi lý do từ chối.");
  await shot(page, "40c-refund-reject", false);
  await reject.getByRole("button", { name: "Quay lại" }).click();

  await row.getByRole("button", { name: "Duyệt…" }).click();
  const approve = page.getByRole("dialog", { name: /^Duyệt hoàn 30\.000\s₫\?$/ });
  await expect(approve).toContainText("Nhân viên");
  await shot(page, "40-refund-approve", false);
  await approve.getByRole("button", { name: "Duyệt hoàn tiền" }).click();

  await page.getByLabel("Mã từ ứng dụng xác thực").fill("482913");
  await page.getByRole("button", { name: "Xác thực và tiếp tục" }).click();
  await expect(page.getByRole("status")).toContainText("Đã duyệt hoàn 30.000");
  await expect(row).toContainText("Đã duyệt · chờ hoàn");
  expect(sent.get("POST /branches/q1/payments/p-1/refunds/r-1/approve")!.key).toBeTruthy();
  await page.mouse.move(0, 0);
  await shot(page, "40d-refund-approved");
});

test("Manager approves a refund, then processes it: start, and complete with the bank reference and evidence (FE #146)", async ({ page }) => {
  const waiting = { ...requestedRefund(30000), requestedByUserId: "u-a" };
  await mockApi(page, [...cashier, "REFUND_REQUEST", "REFUND_APPROVE", "REFUND_PROCESS"], false, { ...paid, refunds: [waiting], refundableAmount: 85000 });
  await page.goto("/branches/q1/payments/p-1");
  const refunds = page.getByRole("region", { name: "Hoàn tiền", exact: true });
  const row = refunds.getByRole("row", { name: /HYRF7M2Q4K/ });

  await row.getByRole("button", { name: "Duyệt…" }).click();
  await page.getByRole("dialog", { name: /^Duyệt hoàn 30\.000\s₫\?$/ }).getByRole("button", { name: "Duyệt hoàn tiền" }).click();
  await page.getByLabel("Mã từ ứng dụng xác thực").fill("482913");
  await page.getByRole("button", { name: "Xác thực và tiếp tục" }).click();
  await expect(row).toContainText("Đã duyệt · chờ hoàn");
  await expect(refunds).toContainText("“Bắt đầu hoàn” báo cho đồng nghiệp biết bạn đang chuyển tiền");
  await page.mouse.move(0, 0);
  await shot(page, "41-refund-approved");

  await row.getByRole("button", { name: "Bắt đầu hoàn" }).click();
  await expect(row).toContainText("Đang hoàn");
  expect(sent.get("POST /branches/q1/payments/p-1/refunds/r-1/start-processing")!.key).toBeTruthy();

  await row.getByRole("button", { name: "Không hoàn được…" }).click();
  const fail = page.getByRole("dialog", { name: /^Không hoàn được 30\.000\s₫\?$/ });
  await fail.getByLabel(/Lý do/).fill("Số tài khoản khách cung cấp không đúng");
  await shot(page, "41c-refund-fail", false);
  await fail.getByRole("button", { name: "Quay lại" }).click();

  await row.getByRole("button", { name: "Đã hoàn…" }).click();
  const complete = page.getByRole("dialog", { name: /^Xác nhận đã hoàn 30\.000\s₫$/ });
  await complete.getByLabel("Mã giao dịch ngân hàng").fill("FT25291987654");
  await complete.getByLabel(/Chọn tệp/).setInputFiles({ name: "sao-ke-hoan-tien.png", mimeType: "image/png", buffer: Buffer.from("png") });
  await expect(complete).toContainText("sao-ke-hoan-tien.png");
  await shot(page, "41b-refund-complete", false);
  await complete.getByRole("button", { name: "Xác nhận đã hoàn" }).click();

  await expect(refunds.getByRole("status")).toContainText("mã ngân hàng FT25291987654");
  await expect(row).toContainText("Đã hoàn");
  await expect(page.getByText("Đã hoàn một phần")).toBeVisible();
  expect(sent.get("POST /uploads")!.body).toMatchObject({ purpose: "REFUND_EVIDENCE", contentType: "image/png" });
  const sentComplete = sent.get("POST /branches/q1/payments/p-1/refunds/r-1/complete")!;
  expect(sentComplete.body).toEqual({ providerReference: "FT25291987654", evidenceObjectId: "o-ev" });
  expect(sentComplete.key).toBeTruthy();
  // Every refund command carries the Payment version it was shown (BE #205).
  expect(sentComplete.ifMatch).toMatch(/^"v\d+"$/);
  await row.getByRole("button", { name: "Xem chứng từ" }).click();
  await expect(row.getByRole("link", { name: /Mở chứng từ/ })).toHaveAttribute("href", /refund\/r-1/);
  await page.mouse.move(0, 0);
  await shot(page, "41d-refund-completed");
});

test("A transfer still reported on a cancelled Order: label, filter, late verify with a system refund (FE #215)", async ({ page }) => {
  await mockApi(page, cashier, false, cancelledPayment);
  await page.goto("/branches/q1/payments");
  await page.getByRole("button", { name: /^Chuyển khoản chờ xác minh \(đơn đã huỷ\)/ }).click();
  await expect(page).toHaveURL(/label=CANCELLED_TRANSFER_PENDING/);
  const row = page.getByRole("row", { name: /HY251218L8T3V/ });
  await expect(row).toContainText("Chuyển khoản chờ xác minh (đơn đã huỷ)");
  await expect(row).toContainText("Đơn đã huỷ");
  await expect(page.getByRole("row", { name: /HY251218K7Q2M/ })).toHaveCount(0);
  await page.mouse.move(0, 0);
  await shot(page, "215-queue-cancelled-transfer");

  await page.getByRole("link", { name: "HY251218L8T3V" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Thanh toán đơn HY251218L8T3V" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Không thấy tiền…" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Thu tại quầy…" })).toHaveCount(0);
  const form = page.getByRole("form", { name: "Xác nhận tiền cho HYPAY7K2M9" });
  await form.getByLabel("Mã giao dịch ngân hàng").fill("FT25284123456");
  await page.mouse.move(0, 0);
  await shot(page, "215-detail-cancelled-transfer");

  await form.getByRole("button", { name: "Xác nhận đã nhận tiền" }).click();
  const result = page.getByRole("status", { name: "Kết quả xác nhận tiền" });
  await expect(result).toContainText(/Đơn đã huỷ nên không xác nhận đơn\. Hệ thống đã tạo yêu cầu hoàn 115\.000\s₫/);
  await expect(result.getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Hoàn tiền", exact: true }).getByRole("row", { name: /HYRF9C4N2T/ })).toBeVisible();
  expect(sent.get("POST /branches/q1/payments/p-1/transactions/t-1/verify")!.body).toMatchObject({ receivedAmount: 115000 });
  await page.mouse.move(0, 0);
  await shot(page, "215-late-verify");
});
