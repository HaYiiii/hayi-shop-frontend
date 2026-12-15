import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";
import { type Page, expect, test } from "@playwright/test";
import { anOrder } from "../src/features/order/test/order";
import { aPayment, aQr } from "../src/features/payment/test/payment";

/**
 * FE #122 (D3j screens 5c → 6b, API 03 §2–§3, API 05 §2): a signed-in Customer chooses QR at checkout, places the
 * order and sees its QR. A mock of the Customer and public API runs on :8091; the Next.js server reaches it for the
 * Branch list and rewrites the browser's `/api/*` to it, so the QR image comes through the same rewrite as in production.
 *
 * Run alone with that origin (stop any dev server on :3000 first):
 * `HAYI_API_ORIGIN=http://localhost:8091 pnpm --filter @hayi/customer-web e2e qr-checkout`
 */

const MOCK_PORT = 8091;
test.skip(process.env.HAYI_API_ORIGIN !== `http://localhost:${MOCK_PORT}`, `needs HAYI_API_ORIGIN=http://localhost:${MOCK_PORT}`);

/** Set E2E_SCREENSHOTS=<dir> to keep one screenshot per screen (design comparison in the PR). */
async function snap(page: Page, name: string, fullPage = true) {
  const dir = process.env.E2E_SCREENSHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage });
}

// 1×1 PNG: the mock's QR image (the real one is the backend's VietQR PNG).
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==", "base64");

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
const tomorrow = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(Date.now() + 86_400_000));
const minutesFromNow = (m: number) => new Date(Date.now() + m * 60_000).toISOString();

const branch = {
  branchId: "b-q1",
  branchCode: "Q1-LELOI",
  name: "Quận 1 · Lê Lợi",
  address: { line: "1 Lê Lợi", ward: null, district: "Quận 1", province: "TP.HCM" },
  location: null,
  phone: "02812345678",
  timezone: "Asia/Ho_Chi_Minh",
  openNow: true,
  todayHours: [{ open: "07:00", close: "22:00" }],
  fulfillmentTypes: ["PICKUP"],
  earliestPickupAt: null,
};

const cart = {
  cartId: "cart-1",
  branchId: "b-q1",
  version: 3,
  items: [
    { cartItemId: "ci-1", productId: "p-1", productName: "Matcha latte đá", variantId: "v-m", variantName: "M", options: [], note: null, quantity: 2, unitPrice: 55000, lineTotal: 110000, issues: [] },
  ],
  couponCode: null,
  provisionalSubtotal: 110000,
  hasBlockingIssues: false,
  updatedAt: new Date().toISOString(),
};

const qrOption = { method: "MANUAL_QR_TRANSFER", prepaymentRequirement: "FULL_PREPAYMENT_REQUIRED", requiredPrepaymentAmount: 110000, paymentDueInMinutes: 15 };
const storeOption = { method: "PAY_AT_STORE", prepaymentRequirement: "NOT_REQUIRED", requiredPrepaymentAmount: 0, paymentDueInMinutes: null };

function preview(body: { paymentMethod: string; fulfillment: { requestedDate: string; slotStart: string } }) {
  return {
    pricingResult: "VALID",
    fingerprint: "f-1",
    cartVersion: 3,
    lines: [
      { cartItemId: "ci-1", quantity: 2, unitPrice: 55000, previousUnitPrice: 55000, priceChange: "UNCHANGED", grossLineTotal: 110000, productDiscountAmount: 0, orderDiscountAllocated: 0, netLineTotal: 110000, issues: [] },
    ],
    appliedPromotions: [],
    coupon: null,
    totals: { grossProductSubtotal: 110000, productDiscountTotal: 0, orderDiscountTotal: 0, deliveryFee: 0, deliveryDiscountTotal: 0, grandTotal: 110000 },
    fulfillment: { status: "OK", requestedDate: body.fulfillment.requestedDate, slotStart: body.fulfillment.slotStart, slotEnd: null },
    recipient: { name: "Ngọc Hà", phone: "0901234567" },
    payment: body.paymentMethod === "MANUAL_QR_TRANSFER" ? qrOption : storeOption,
    availablePaymentMethods: [qrOption, storeOption],
    issues: [],
  };
}

const order = anOrder({
  fulfillment: { type: "PICKUP", timing: "SCHEDULED", requestedDate: tomorrow, slotStart: "09:00", slotEnd: "09:30" },
  payment: { paymentId: "p-1", method: "MANUAL_QR_TRANSFER", settlementStatus: "UNPAID", workflowState: "NONE", payableAmount: 110000, paidAmount: 0, refundedAmount: 0, outstandingAmount: 110000 },
});
const dueAt = minutesFromNow(15);
let payment = aPayment({ paymentDueAt: dueAt });
const qr = aQr({ expiresAt: minutesFromNow(10) });
const placedBodies: unknown[] = [];
const stored: { bytes: number; reports: unknown[] } = { bytes: 0, reports: [] };
const STORAGE_URL = `http://localhost:${MOCK_PORT}/storage/evidence?sig=1`;

let server: Server;

async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://mock");
  const json = (status: number, body: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const read = async (): Promise<Parameters<typeof preview>[0]> => {
    let text = "";
    for await (const chunk of req) text += String(chunk);
    return JSON.parse(text || "{}") as Parameters<typeof preview>[0];
  };
  const path = url.pathname;
  // The pre-signed PUT goes from the browser straight to storage (another origin): CORS as the bucket would answer.
  if (path === "/storage/evidence") {
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "PUT", "Access-Control-Allow-Headers": "Content-Type" };
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors);
      return res.end();
    }
    for await (const chunk of req) stored.bytes += (chunk as Buffer).length;
    res.writeHead(200, cors);
    return res.end();
  }
  if (path === "/api/public/v1/branches") return json(200, { items: [branch] });
  if (path === "/api/public/v1/branches/b-q1") return json(200, { ...branch, weeklyHours: [], overrides: [] });
  if (path === "/api/public/v1/branches/b-q1/fulfillment/slots") {
    return json(200, {
      branchId: "b-q1",
      fulfillmentType: "PICKUP",
      timezone: "Asia/Ho_Chi_Minh",
      asapAvailable: false,
      days: [
        { date: today, isOpen: true, slots: [] },
        { date: tomorrow, isOpen: true, slots: [{ slotStart: "09:00", slotEnd: "09:30", status: "AVAILABLE" }] },
      ],
    });
  }
  const api = path.replace("/api/customer/v1", "");
  if (api === "/auth/me") return json(200, { userId: "u", customerId: "c", displayName: "Ngọc Hà", phoneMasked: "+8490*****567" });
  if (api === "/branches/b-q1/cart") return json(200, cart);
  if (api === "/branches/b-q1/checkout/preview") return json(200, preview(await read()));
  if (api === "/orders" && req.method === "POST") {
    placedBodies.push(await read());
    return json(201, {
      orderId: order.orderId,
      orderCode: order.orderCode,
      status: "PENDING",
      grandTotal: 110000,
      payment: { paymentId: "p-1", method: "MANUAL_QR_TRANSFER", settlementStatus: "UNPAID", requiredPrepaymentAmount: 110000, paymentDueAt: dueAt, nextAction: "PAY_BY_QR" },
    });
  }
  if (api === `/orders/${order.orderId}`) return json(200, order);
  if (api === `/orders/${order.orderId}/payment`) return json(200, payment);
  if (api === `/orders/${order.orderId}/payment/qr-transactions` && req.method === "POST") return json(201, qr);
  if (api === "/uploads" && req.method === "POST") {
    await read();
    return json(201, {
      storedObjectId: "o-ev",
      upload: { method: "PUT", url: STORAGE_URL, headers: { "Content-Type": "image/png" }, expiresAt: minutesFromNow(10) },
      constraints: { maxSizeBytes: 5242880, allowedMimeTypes: ["image/jpeg", "image/png", "image/webp", "application/pdf"] },
    });
  }
  if (api === "/uploads/o-ev/finalize") {
    return json(200, { storedObjectId: "o-ev", status: "ACTIVE", detectedMimeType: "image/png", sizeBytes: stored.bytes, width: 1, height: 1, publicUrl: null });
  }
  if (api === `/orders/${order.orderId}/payment/qr-transactions/${qr.transactionId}/report-transferred`) {
    stored.reports.push(await read());
    payment = {
      ...payment,
      workflowState: "PENDING_VERIFICATION",
      transactions: [
        { transactionId: qr.transactionId, transactionCode: qr.transactionCode, method: "MANUAL_QR_TRANSFER", amount: qr.amount, status: "CUSTOMER_REPORTED", customerReportedAt: new Date().toISOString(), verifiedAt: null, expiresAt: qr.expiresAt },
      ],
    };
    return json(200, payment);
  }
  if (api === `/orders/${order.orderId}/payment/qr-transactions/${qr.transactionId}/qr.png`) {
    res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "no-cache, private" });
    return res.end(PNG);
  }
  json(404, { status: 404, code: "NOT_FOUND" });
}

test.beforeAll(async () => {
  server = createServer((req, res) => void handle(req, res));
  await new Promise<void>((resolve) => server.listen(MOCK_PORT, resolve));
});

test.afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test("Customer: chooses QR transfer, places the order, sees its QR and reports the transfer with a screenshot", async ({ page }) => {
  await page.goto(`/b/${branch.branchCode}/checkout`);
  const choice = page.getByRole("radio", { name: /Chuyển khoản QR/ });
  await choice.check();
  await expect(page.getByRole("region", { name: "Trả trước" })).toContainText("Chuyển trong 15 phút sau khi đặt để giữ khung giờ.");
  const place = page.getByRole("button", { name: "Đặt đơn và lấy mã QR" });
  await expect(place).toBeEnabled();
  await snap(page, "5c-checkout-qr");
  await place.click();

  await expect(page).toHaveURL(new RegExp(`/orders/${order.orderId}/pay$`));
  expect(placedBodies).toEqual([expect.objectContaining({ paymentMethod: "MANUAL_QR_TRANSFER" })]);
  await expect(page.getByRole("heading", { level: 1, name: `Thanh toán đơn ${order.orderCode}` })).toBeVisible();
  const image = page.getByRole("img", { name: /Mã QR VietQR cho 110\.000\s₫, nội dung HYPAY7K2M9AB/ });
  await expect(image).toBeVisible();
  // The PNG loaded through the Next.js rewrite.
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  await expect(page.getByRole("timer")).toContainText(/Còn \d{2}:\d{2}\./);
  await expect(page.getByRole("region", { name: "Thông tin chuyển khoản" })).toContainText("0123456789");
  await snap(page, "6b-qr");

  // FE #123: a screenshot (straight to storage, then finalized) and "Tôi đã chuyển khoản".
  await page.getByLabel(/Chọn ảnh chụp màn hình/).setInputFiles({ name: "chuyen-khoan.png", mimeType: "image/png", buffer: PNG });
  const evidence = page.getByRole("region", { name: /Ảnh chuyển khoản/ });
  await expect(evidence).toContainText("đã tải lên");
  expect(stored.bytes).toBe(PNG.length);
  // As the customer sees it scrolled down: the fixed bar stays at the bottom of the screen.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await snap(page, "6b-qr-evidence", false);
  await page.getByRole("button", { name: "Tôi đã chuyển khoản" }).click();

  await expect(page.getByRole("heading", { name: "Tiệm đang kiểm tra khoản chuyển" })).toBeVisible();
  expect(stored.reports).toEqual([{ evidenceObjectId: "o-ev" }]);
  const sent = page.getByRole("region", { name: "Khoản chuyển" });
  await expect(sent).toContainText("Đã gửi 1 ảnh");
  await expect(sent).toContainText("Chờ tiệm kiểm tra");
  await snap(page, "6c-reported");

  // The order says the same: waiting for the shop, not paid.
  await page.getByRole("link", { name: "Xem đơn" }).click();
  const pay = page.getByRole("region", { name: /Chuyển khoản QR/ });
  await expect(pay).toContainText("Chờ tiệm kiểm tra");
  await expect(pay).not.toContainText("Đã nhận đủ");
  await expect(pay.getByRole("link", { name: "Thanh toán ngay" })).toHaveCount(0);
  await snap(page, "7d-order-reported");
});
