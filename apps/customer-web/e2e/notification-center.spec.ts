import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";
import { expect, test } from "@playwright/test";
import type { Notification } from "../src/features/notification/notification-view";
import { anOrder } from "../src/features/order/test/order";

/**
 * FE #173 (D3m screens 10b–10c, API 15 §1, §4): the Customer's Notification Center against a mock of the Customer API on
 * :8091, reached through the Next.js rewrite like in production. A new notification arrives over SSE, opening one
 * marks it read and opens its order, archiving and "mark all read" empty the unread tab.
 *
 * Run alone with that origin (stop any dev server on :3000 first, it would be reused with the wrong origin):
 * `HAYI_API_ORIGIN=http://localhost:8091 pnpm --filter @hayi/customer-web e2e notification-center`
 */

const MOCK_PORT = 8091;
test.skip(process.env.HAYI_API_ORIGIN !== `http://localhost:${MOCK_PORT}`, `needs HAYI_API_ORIGIN=http://localhost:${MOCK_PORT}`);

const order = anOrder();
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

let server: Server;
let notifications: Notification[] = [];
const posts: string[] = [];
const streams: ServerResponse[] = [];
let eventId = 0;

const notice = (id: string, title: string, body: string, minutes: number, state: Notification["state"] = "UNREAD"): Notification => ({
  notificationId: id,
  type: "ORDER_READY",
  priorityClass: "ACTIVE_ORDER_CRITICAL",
  title,
  body,
  deepLink: `/orders/${order.orderId}`,
  state,
  createdAt: minutesAgo(minutes),
});

function push(type: string, data: unknown) {
  eventId += 1;
  for (const res of streams) res.write(`id: ${eventId}\nevent: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
}

function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://mock");
  const path = url.pathname.replace("/api/customer/v1", "");
  const json = (status: number, body?: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(body === undefined ? undefined : JSON.stringify(body));
  };
  if (req.method === "POST") posts.push(path);
  if (req.method === "GET" && path === "/auth/me") {
    return json(200, { userId: "u", customerId: "c", displayName: "Ngọc Hà", phoneMasked: "+8490*****567" });
  }
  if (req.method === "GET" && path === "/notifications") {
    const unreadOnly = url.searchParams.get("state") === "UNREAD";
    const items = notifications.filter((n) => n.state !== "ARCHIVED" && (!unreadOnly || n.state === "UNREAD"));
    return json(200, { items, page: { nextCursor: null, limit: 20 } });
  }
  if (req.method === "GET" && path === "/notifications/unread-count") {
    return json(200, { count: notifications.filter((n) => n.state === "UNREAD").length });
  }
  if (req.method === "POST" && path === "/notifications/read-all") {
    for (const n of notifications) if (n.state === "UNREAD") n.state = "READ";
    return json(204);
  }
  const one = path.match(/^\/notifications\/([^/]+)\/(read|archive)$/);
  if (req.method === "POST" && one) {
    const found = notifications.find((n) => n.notificationId === one[1]);
    if (!found) return json(404, { status: 404, code: "NOTIFICATION_NOT_FOUND" });
    found.state = one[2] === "archive" ? "ARCHIVED" : found.state === "UNREAD" ? "READ" : found.state;
    return json(200, found);
  }
  if (req.method === "GET" && path === `/orders/${order.orderId}`) return json(200, order);
  if (req.method === "GET" && path === "/events") {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" });
    res.write(":connected\nretry: 3000\n\n");
    streams.push(res);
    req.on("close", () => streams.splice(streams.indexOf(res), 1));
    return;
  }
  json(404, { status: 404, code: "NOT_FOUND" });
}

test.beforeAll(async () => {
  server = createServer(handle);
  await new Promise<void>((resolve) => server.listen(MOCK_PORT, resolve));
});

test.afterAll(async () => {
  for (const res of streams) res.end();
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test.beforeEach(() => {
  posts.length = 0;
  notifications = [
    notice("n-2", "Đơn HY261231K7Q2M đã được xác nhận", "Tiệm đang chuẩn bị. Giờ lấy dự kiến 15:30 tại HaYi Lê Lợi.", 31),
    notice("n-1", "Đơn HY261229M2C4T đã bị huỷ", "Lý do: tiệm đã hết món. Khoản đã trả (nếu có) sẽ được hoàn, xem chi tiết trong đơn.", 3000, "READ"),
  ];
});

test("a new notification arrives live; opening it marks it read and opens the order", async ({ page }) => {
  await page.goto("/notifications");
  const tabBar = page.getByRole("navigation", { name: "Điều hướng" });
  await expect(tabBar.getByRole("link", { name: "Thông báo, 1 chưa đọc" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Đơn HY261231K7Q2M đã được xác nhận/ })).toBeVisible();
  await expect.poll(() => streams.length).toBeGreaterThan(0);

  notifications.unshift(notice("n-3", "Đơn HY261231K7Q2M đã sẵn sàng", "Mời bạn đến quầy nhận đồ tại HaYi Lê Lợi.", 0));
  push("notification.created", { notificationId: "n-3", type: "ORDER_READY" });

  // Polling would take 20 s: only the stream shows it this fast.
  const ready = page.getByRole("link", { name: /Đơn HY261231K7Q2M đã sẵn sàng/ });
  await expect(ready).toBeVisible({ timeout: 5_000 });
  await expect(ready.getByText("Vừa xong")).toBeVisible();
  await expect(tabBar.getByRole("link", { name: "Thông báo, 2 chưa đọc" })).toBeVisible();
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/10b-center.png` });

  await ready.click();
  await expect(page).toHaveURL(`/orders/${order.orderId}`);
  // The order page calls its own API: the deep link grants nothing (§14.7).
  await expect(page.getByRole("region", { name: "Lấy lúc" })).toBeVisible();
  expect(posts).toContain("/notifications/n-3/read");
});

test("archiving one and marking all read empty the unread tab", async ({ page }) => {
  await page.goto("/notifications?tab=all");
  await page.getByRole("button", { name: "Lưu trữ: Đơn HY261229M2C4T đã bị huỷ" }).click();
  await expect(page.getByRole("status")).toContainText("Đã lưu trữ thông báoTin này không hiện lại trong hộp thư.");
  await expect(page.getByRole("link", { name: /Đơn HY261229M2C4T/ })).toHaveCount(0);
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/10c-archived.png` });

  await page.getByRole("navigation", { name: "Lọc thông báo" }).getByRole("link", { name: /^Chưa đọc/ }).click();
  await page.getByRole("button", { name: "Đánh dấu tất cả đã đọc" }).click();
  await expect(page.getByRole("heading", { name: "Bạn đã đọc hết thông báo" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Điều hướng" }).getByRole("link", { name: "Thông báo", exact: true })).toBeVisible();
  expect(posts).toEqual(["/notifications/n-1/archive", "/notifications/read-all"]);
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/10c-all-read.png` });
});
