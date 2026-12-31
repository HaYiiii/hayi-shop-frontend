import { type Page, expect, test } from "@playwright/test";

/**
 * Notification Center (D3m screens 48–49, FE #174, API 15 §1, §4) against a mocked API: the bell's badge follows
 * `notification.created` on the Branch stream; the panel opens a notification's page and marks it read; the center
 * archives one. Set SHOTS_DIR to save the screenshots used in the PR.
 */

const me = {
  userId: "u-c",
  email: "minh@hayi.vn",
  displayName: "Trần Minh",
  mfaEnrolled: true,
  storeRoles: [],
  storePermissions: [],
  branches: [{ branchId: "q1", roles: ["CASHIER"], permissions: ["BRANCH_VIEW", "ORDER_VIEW", "PAYMENT_VIEW", "PAYMENT_VERIFY"] }],
};
const branch = { branchId: "q1", branchCode: "Q1-LELOI", name: "Quận 1 · Lê Lợi", status: "ACTIVE", timezone: "Asia/Ho_Chi_Minh" };
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

type State = "UNREAD" | "READ" | "ARCHIVED";
const notice = (id: string, type: string, title: string, body: string, deepLink: string, minutes: number, state: State = "UNREAD") => ({
  notificationId: id,
  type,
  priorityClass: type === "SOLD_OUT_DIGEST" ? "STANDARD" : "FINANCIAL_CRITICAL",
  title,
  body,
  deepLink,
  state,
  createdAt: minutesAgo(minutes),
});

let store: ReturnType<typeof notice>[] = [];
let events: { id: number; notificationId: string }[] = [];
let posts: string[] = [];

async function mockApi(page: Page) {
  posts = [];
  events = [];
  store = [
    notice("n-1", "SOLD_OUT_DIGEST", "Tóm tắt hết hàng 09:00 · Quận 1 · Lê Lợi", "3 món đang hết hoặc tạm ngưng, 1 món đã mở lại từ lần trước.", "/branches/q1/sold-out", 60),
    notice("n-0", "PAYMENT_REVIEW_REMINDER", "Chuyển khoản của đơn HY251230F5N1Q chờ kiểm tra 10 phút", "68.000 ₫ · khách báo đã chuyển lúc 20:02. Mở để xác minh.", "/branches/q1/payments", 1200, "READ"),
  ];
  await page.route("**/api/backoffice/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const key = `${request.method()} ${url.pathname.replace(/.*\/api\/backoffice\/v1/, "")}`;
    if (request.method() === "POST") posts.push(key);
    if (key === "GET /auth/me") return route.fulfill({ json: me });
    if (key === "GET /branches") return route.fulfill({ json: { items: [branch] } });
    if (key === "GET /notifications") {
      const states = url.searchParams.get("state")?.split(",") ?? ["UNREAD", "READ"];
      const items = store.filter((n) => states.includes(n.state)).slice(0, Number(url.searchParams.get("limit") ?? 20));
      return route.fulfill({ json: { items, page: { nextCursor: null, limit: 20 } } });
    }
    if (key === "GET /notifications/unread-count") return route.fulfill({ json: { count: store.filter((n) => n.state === "UNREAD").length } });
    const one = key.match(/^POST \/notifications\/([^/]+)\/(read|archive)$/);
    if (one) {
      const found = store.find((n) => n.notificationId === one[1]);
      if (!found) return route.fulfill({ status: 404, json: { status: 404, code: "NOTIFICATION_NOT_FOUND" } });
      found.state = one[2] === "archive" ? "ARCHIVED" : found.state === "UNREAD" ? "READ" : found.state;
      return route.fulfill({ json: found });
    }
    if (key === "GET /branches/q1/events") {
      const after = Number(request.headers()["last-event-id"] ?? 0);
      const body = events
        .filter((e) => e.id > after)
        .map((e) => `event: notification.created\nid: ${e.id}\ndata: ${JSON.stringify({ notificationId: e.notificationId, type: "PAYMENT_REVIEW_REMINDER" })}\n\n`)
        .join("");
      // The response ends, so the browser reconnects after `retry` with its Last-Event-ID: a cheap mock stream.
      return route.fulfill({ status: 200, headers: { "Content-Type": "text/event-stream" }, body: `retry: 300\n\n${body}` });
    }
    if (key === "GET /branches/q1/payment-review-queue") return route.fulfill({ json: { items: [], page: { number: 0, size: 50, totalItems: 0, totalPages: 1 } } });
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

test("the bell follows notification.created; the panel opens a notification's page and marks it read", async ({ page }) => {
  await page.goto("/notifications?tab=all");
  await expect(page.getByRole("button", { name: "Thông báo, 1 chưa đọc" })).toBeVisible();

  store.unshift(
    notice("n-2", "PAYMENT_REVIEW_REMINDER", "Chuyển khoản của đơn HY251231P3X8D chờ kiểm tra 10 phút", "115.000 ₫ · khách báo đã chuyển lúc 14:31. Mở để xác minh.", "/branches/q1/payments", 0),
  );
  events.push({ id: 1, notificationId: "n-2" });
  await expect(page.getByRole("button", { name: "Thông báo, 2 chưa đọc" })).toBeVisible({ timeout: 5_000 });
  await expect(page.getByRole("table", { name: "Thông báo: Tất cả" }).getByRole("link", { name: /HY251231P3X8D/ })).toBeVisible();
  await shot(page, "49-center");

  await page.getByRole("button", { name: "Thông báo, 2 chưa đọc" }).click();
  const panel = page.getByRole("dialog", { name: "Thông báo" });
  await expect(panel.getByRole("link", { name: /HY251231P3X8D/ })).toBeVisible();
  await shot(page, "48-panel");

  await panel.getByRole("link", { name: /HY251231P3X8D/ }).click();
  await expect(page).toHaveURL(/\/branches\/q1\/payments$/);
  await expect(panel).toBeHidden();
  expect(posts).toContain("POST /notifications/n-2/read");
  await expect(page.getByRole("button", { name: "Thông báo, 1 chưa đọc" })).toBeVisible();
});

test("the center marks one read and archives one; the archived tab keeps it", async ({ page }) => {
  await page.goto("/notifications");
  const table = page.getByRole("table", { name: "Thông báo: Chưa đọc" });
  await table.getByRole("button", { name: /^Đã đọc: Tóm tắt hết hàng/ }).click();
  await expect(page.getByRole("heading", { name: "Bạn đã đọc hết thông báo" })).toBeVisible();

  await page.getByRole("link", { name: "Tất cả" }).click();
  await page.getByRole("button", { name: /^Lưu trữ: Chuyển khoản của đơn HY251230F5N1Q/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đã lưu trữ thông báo" })).toBeVisible();
  await page.getByRole("link", { name: "Đã lưu trữ" }).click();
  await expect(page.getByRole("table", { name: "Thông báo: Đã lưu trữ" }).getByRole("link", { name: /HY251230F5N1Q/ })).toBeVisible();
  expect(posts).toEqual(["POST /notifications/n-1/read", "POST /notifications/n-0/archive"]);
});
