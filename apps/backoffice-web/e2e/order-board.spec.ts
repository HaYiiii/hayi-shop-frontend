import { type Page, expect, test } from "@playwright/test";

/**
 * Order Board (D3i screens 8–9, 30; FE #104) happy path against a mocked API (no backend): staff look at today's
 * Orders per slot, switch to the status view, filter, search and open one Order.
 * Set SHOTS_DIR to save the screenshots used in the PR.
 */

const me = {
  userId: "u-s",
  email: "minh@hayi.vn",
  displayName: "Trần Minh",
  mfaEnrolled: true,
  storeRoles: [],
  storePermissions: [],
  branches: [{ branchId: "q1", roles: ["STAFF"], permissions: ["BRANCH_VIEW", "ORDER_VIEW"] }],
};
const branch = { branchId: "q1", branchCode: "Q1-LELOI", name: "Quận 1 · Lê Lợi", status: "ACTIVE", timezone: "Asia/Ho_Chi_Minh" };

const payAtStore = { method: "PAY_AT_STORE", settlementStatus: "UNPAID", workflowState: "NONE", eligibleForConfirmation: true, ineligibleReasons: [] };
const order = (orderId: string, orderCode: string, recipientName: string, status: string, slotStart: string, slotEnd: string, extra = {}) => ({
  orderId,
  orderCode,
  status,
  requestedDate: "2026-12-06",
  slotStart,
  slotEnd,
  minutesToSlot: 12,
  isLate: false,
  itemCount: 1,
  grandTotal: 110000,
  recipientName,
  recipientPhoneMasked: "090****218",
  payment: payAtStore,
  checklistProgress: { done: 0, total: 2 },
  allowedActions: ["CANCEL"],
  ...extra,
});
const initialBoard = () => [
  order("o1", "HY261204K7Q2M", "Chị Lan", "PENDING", "14:30", "14:45", { allowedActions: ["CONFIRM", "CANCEL"] }),
  order("o2", "HY261204AB12C", "Anh Huy", "CONFIRMED", "14:30", "14:45", { allowedActions: ["START_PREPARING", "CANCEL"] }),
  order("o3", "HY261204PR33X", "Chị Ngân", "PREPARING", "15:00", "15:15", { minutesToSlot: 42, checklistProgress: { done: 1, total: 3 }, allowedActions: ["MARK_READY", "CANCEL"] }),
  order("o4", "HY261204ZZ99Q", "Chị My", "READY", "14:00", "14:15", { minutesToSlot: -6, isLate: true, allowedActions: ["COMPLETE", "CANCEL"] }),
];
const initialDetail = () => ({
  orderId: "o1",
  orderCode: "HY261204K7Q2M",
  orderType: "INDIVIDUAL",
  source: "CUSTOMER_WEB",
  branch: { branchId: "q1", name: "Quận 1 · Lê Lợi", timezone: "Asia/Ho_Chi_Minh" },
  status: "PENDING",
  fulfillment: { type: "PICKUP", timing: "SCHEDULED", requestedDate: "2026-12-06", slotStart: "14:30", slotEnd: "14:45" },
  recipient: { name: "Chị Lan", phone: "090****218" },
  customerNote: "ít đá",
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
  totals: { grossProductSubtotal: 110000, productDiscountTotal: 0, orderDiscountTotal: 0, deliveryFee: 0, deliveryDiscountTotal: 0, grandTotal: 110000 },
  payment: { paymentId: "p1", method: "PAY_AT_STORE", settlementStatus: "UNPAID", workflowState: "NONE", payableAmount: 110000, paidAmount: 0, refundedAmount: 0, outstandingAmount: 110000 },
  timeline: [{ status: "PENDING", at: "2026-12-06T07:02:00Z" }],
  pendingRevision: null,
  allowedActions: ["CONFIRM", "CANCEL"],
  selfCancelDeadline: null,
  version: 1,
});
let board = initialBoard();
let detail = initialDetail();
/** Events of the mock Branch stream; each request gets those after its Last-Event-ID. */
let events: { id: number; status: string; orderId: string }[] = [];

async function mockApi(page: Page) {
  board = initialBoard();
  detail = initialDetail();
  events = [];
  await page.route("**/api/backoffice/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const key = `${request.method()} ${url.pathname.replace(/.*\/api\/backoffice\/v1/, "")}`;
    if (key === "GET /auth/me") return route.fulfill({ json: me });
    if (key === "GET /branches") return route.fulfill({ json: { items: [branch] } });
    if (key === "GET /branches/q1/orders") {
      const status = url.searchParams.get("status");
      const q = url.searchParams.get("q");
      const items = board.filter((o) => (!status || o.status === status) && (!q || o.orderCode.startsWith(q.toUpperCase())));
      return route.fulfill({ json: { items, page: { number: 0, size: 50, totalItems: items.length, totalPages: 1 } } });
    }
    if (key === "GET /branches/q1/events") {
      const after = Number(request.headers()["last-event-id"] ?? 0);
      const body = events
        .filter((e) => e.id > after)
        .map((e) => `event: order.changed\nid: ${e.id}\ndata: ${JSON.stringify({ orderId: e.orderId, status: e.status, version: e.id })}\n\n`)
        .join("");
      // The response ends, so the browser reconnects after `retry` with its Last-Event-ID: a cheap mock stream.
      return route.fulfill({ status: 200, headers: { "Content-Type": "text/event-stream" }, body: `retry: 300\n\n${body}` });
    }
    if (key === "POST /branches/q1/orders/o1/confirm") {
      board = board.map((o) => (o.orderId === "o1" ? { ...o, status: "CONFIRMED", allowedActions: ["START_PREPARING", "CANCEL"] } : o));
      events.push({ id: events.length + 1, orderId: "o1", status: "CONFIRMED" });
      return route.fulfill({ json: { ...detail, status: "CONFIRMED", allowedActions: ["START_PREPARING", "CANCEL"] } });
    }
    if (key === "GET /branches/q1/orders/o1") return route.fulfill({ json: detail, headers: { ETag: '"v1"' } });
    if (key === "POST /branches/q1/orders/o1/cancel") {
      board = board.map((o) => (o.orderId === "o1" ? { ...o, status: "CANCELLED", allowedActions: [] } : o));
      detail = { ...detail, status: "CANCELLED", allowedActions: [] };
      return route.fulfill({ json: detail });
    }
    if (key === "POST /branches/q1/orders/bulk/start-preparing") {
      const ids = (request.postDataJSON() as { orderIds: string[] }).orderIds;
      board = board.map((o) => (ids.includes(o.orderId) ? { ...o, status: "PREPARING", allowedActions: ["MARK_READY", "CANCEL"] } : o));
      return route.fulfill({ json: { results: ids.map((orderId) => ({ orderId, status: "SUCCEEDED", code: null })) } });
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

test("Staff read the board per slot and per status, filter, search and open an Order", async ({ page }) => {
  await page.goto("/branches/q1/orders");
  await expect(page.getByRole("heading", { level: 1, name: "Bảng đơn" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Khung 14:30 – 14:45", exact: true }).getByRole("row", { name: /Chị Lan/ })).toContainText("Chờ xác nhận");
  await expect(page.getByRole("region", { name: "Khung 14:00 – 14:15", exact: true })).toContainText("Sẵn sàng lấy · trễ");
  await shot(page, "8-order-board-slot");

  await page.getByRole("tab", { name: "Theo trạng thái" }).click();
  await expect(page).toHaveURL(/view=STATUS/);
  await expect(page.getByRole("region", { name: "Đang pha" })).toContainText("1/3 ly xong");
  await shot(page, "9-order-board-status");

  await page.getByRole("button", { name: "Chờ xác nhận" }).click();
  await expect(page).toHaveURL(/status=PENDING/);
  await expect(page.getByRole("article")).toHaveCount(1);

  await page.getByRole("group", { name: "Lọc theo trạng thái" }).getByRole("button", { name: "Tất cả" }).click();
  await page.getByRole("searchbox", { name: "Tìm đơn" }).fill("HY261204Z");
  await expect(page).toHaveURL(/q=HY261204Z/);
  await expect(page.getByRole("article")).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole("article", { name: "HY261204ZZ99Q" })).toBeVisible();

  await page.getByRole("searchbox", { name: "Tìm đơn" }).fill("");
  await page.getByRole("link", { name: "HY261204K7Q2M" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Đơn HY261204K7Q2M" })).toBeVisible();
  await expect(page.getByText("Số đã che: cần quyền xem thông tin khách.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Xác nhận đơn" })).toBeVisible();
  await shot(page, "30-order-detail");
});

test("Staff start preparing in bulk and cancel an Order with a reason", async ({ page }) => {
  await page.goto("/branches/q1/orders");
  await page.getByRole("checkbox", { name: "Chọn HY261204AB12C" }).check();
  await expect(page.getByRole("toolbar", { name: "Thao tác hàng loạt" })).toContainText("Đã chọn 1 đơn");
  await shot(page, "31-order-board-bulk");
  await page.getByRole("button", { name: "Bắt đầu pha 1 đơn" }).click();
  await expect(page.getByText("Đã bắt đầu pha 1/1 đơn.")).toBeVisible();
  await expect(page.getByRole("row", { name: /HY261204AB12C/ })).toContainText("Đang pha");

  await page.getByRole("link", { name: "HY261204K7Q2M" }).click();
  await page.getByRole("button", { name: "Huỷ đơn" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: "Sự cố tại tiệm" }).check();
  await shot(page, "30-order-cancel");
  await dialog.getByRole("button", { name: "Huỷ đơn" }).click();
  await expect(page.getByText("Đã huỷ đơn HY261204K7Q2M.")).toBeVisible();
  await expect(page.getByText("Không còn thao tác nào cho đơn này.")).toBeVisible();
});

test("A change on one board shows on another board without a reload (SSE)", async ({ page, context }) => {
  const other = await context.newPage();
  await other.setViewportSize({ width: 1280, height: 800 });
  await mockApi(other);
  await page.goto("/branches/q1/orders");
  await other.goto("/branches/q1/orders");
  await expect(other.getByRole("row", { name: /Chị Lan/ })).toContainText("Chờ xác nhận");

  await page.getByRole("button", { name: "Xác nhận đơn HY261204K7Q2M" }).click();
  await expect(page.getByText("Đã xác nhận đơn HY261204K7Q2M.")).toBeVisible();
  await expect(other.getByRole("row", { name: /Chị Lan/ })).toContainText("Đã xác nhận", { timeout: 5_000 });
});
