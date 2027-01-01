import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";
import { expect, test } from "@playwright/test";
import type { NotificationSettings } from "../src/features/notification/api/settings";

/**
 * FE #175 (D3m screens 10d–10e, API 15 §2): the Customer's notification settings against a mock of the Customer API on
 * :8091, reached through the Next.js rewrite like in production. Opened from Tài khoản; saved with `If-Match`; a change
 * from another device (412) is reloaded, not overwritten.
 *
 * Run alone with that origin (stop any dev server on :3000 first, it would be reused with the wrong origin):
 * `HAYI_API_ORIGIN=http://localhost:8091 pnpm --filter @hayi/customer-web e2e notification-settings`
 */

const MOCK_PORT = 8091;
test.skip(process.env.HAYI_API_ORIGIN !== `http://localhost:${MOCK_PORT}`, `needs HAYI_API_ORIGIN=http://localhost:${MOCK_PORT}`);

let server: Server;
let stored: NotificationSettings;
let version = 0;
const ifMatches: (string | undefined)[] = [];

const initial = (): NotificationSettings => ({
  locale: "vi-VN",
  quietHours: null,
  preferences: [
    { category: "ORDER_UPDATES", channel: "IN_APP", enabled: true, mandatory: true },
    { category: "PAYMENT", channel: "IN_APP", enabled: true, mandatory: true },
    { category: "DIGEST", channel: "IN_APP", enabled: true, mandatory: false },
    { category: "PROMOTION", channel: "IN_APP", enabled: true, mandatory: false },
  ],
});

function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://mock");
  const path = url.pathname.replace("/api/customer/v1", "");
  const json = (status: number, body?: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { "Content-Type": "application/json", ...headers });
    res.end(body === undefined ? undefined : JSON.stringify(body));
  };
  if (req.method === "GET" && path === "/auth/me") {
    return json(200, { userId: "u", customerId: "c", displayName: "Ngọc Hà", phoneMasked: "+8490*****567" });
  }
  if (req.method === "GET" && path === "/me/profile") {
    return json(200, { customerId: "c", displayName: "Ngọc Hà", phoneMasked: "+8490*****567", loyalty: null }, { ETag: '"1"' });
  }
  if (req.method === "GET" && path === "/auth/sessions") return json(200, { items: [] });
  if (req.method === "GET" && path === "/me/notification-settings") return json(200, stored, { ETag: `"v${version}"` });
  if (req.method === "PUT" && path === "/me/notification-settings") {
    const ifMatch = req.headers["if-match"];
    ifMatches.push(ifMatch);
    if (ifMatch !== `"v${version}"`) return json(412, { status: 412, code: "PRECONDITION_FAILED" });
    let raw = "";
    req.on("data", (chunk: Buffer) => {
      raw += chunk.toString();
    });
    req.on("end", () => {
      const body = JSON.parse(raw) as { quietHours?: NotificationSettings["quietHours"]; preferences: { category: string; enabled: boolean }[] };
      stored = {
        ...stored,
        quietHours: body.quietHours ?? null,
        preferences: stored.preferences.map((p) => ({ ...p, enabled: body.preferences.find((b) => b.category === p.category)?.enabled ?? p.enabled })),
      };
      version += 1;
      json(200, stored, { ETag: `"v${version}"` });
    });
    return;
  }
  json(404, { status: 404, code: "NOT_FOUND" });
}

test.beforeAll(async () => {
  server = createServer(handle);
  await new Promise<void>((resolve) => server.listen(MOCK_PORT, resolve));
});

test.afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test.beforeEach(() => {
  stored = initial();
  version = 0;
  ifMatches.length = 0;
});

test("from Tài khoản: promotions off and quiet hours across midnight are saved, and the entry shows them", async ({ page }) => {
  await page.goto("/account");
  await page.getByRole("link", { name: /^Cài đặt thông báo/ }).click();
  await expect(page).toHaveURL("/account/notifications");
  await expect(page.getByRole("switch", { name: "Đơn đang đặt" })).toBeDisabled();
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/10d-settings.png`, fullPage: true });

  await page.getByRole("switch", { name: "Khuyến mãi và ưu đãi" }).click();
  await page.getByRole("switch", { name: "Bật giờ yên lặng" }).click();
  await page.getByLabel("Từ").fill("22:30");
  await page.getByRole("button", { name: "Lưu cài đặt" }).click();
  await expect(page.getByRole("status")).toHaveText("Đã lưu cài đặt thông báo");
  expect(ifMatches).toEqual(['"v0"']);
  expect(stored.quietHours).toEqual({ start: "22:30", end: "07:00" });
  expect(stored.preferences.find((p) => p.category === "PROMOTION")?.enabled).toBe(false);
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/10e-saved.png`, fullPage: true });

  await page.getByRole("link", { name: "Tài khoản", exact: true }).first().click();
  await expect(page.getByRole("link", { name: /^Cài đặt thông báo/ })).toContainText("Yên lặng 22:30–07:00");
});

test("a change made on another device is reloaded, not overwritten", async ({ page }) => {
  await page.goto("/account/notifications");
  await page.getByRole("switch", { name: "Khuyến mãi và ưu đãi" }).click();
  // Another device saves in between.
  stored = { ...stored, quietHours: { start: "23:00", end: "06:00" } };
  version = 1;
  await page.getByRole("button", { name: "Lưu cài đặt" }).click();
  // Next.js has its own route announcer with role="alert".
  const alert = page.getByRole("alert").filter({ hasText: "Cài đặt vừa được đổi ở thiết bị khác." });
  await expect(alert).toBeVisible();
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/10e-412.png`, fullPage: true });

  await alert.getByRole("button", { name: "Tải lại cài đặt" }).click();
  await expect(page.getByLabel("Từ")).toHaveValue("23:00");
  await expect(page.getByRole("switch", { name: "Khuyến mãi và ưu đãi" })).toBeChecked();
});
