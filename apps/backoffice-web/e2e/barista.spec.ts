import { type Page, expect, test } from "@playwright/test";

/**
 * Barista screen (D3b screen 10, FE #106) happy path against a mocked API (no backend): start preparing, tick the
 * cups, mark ready. Set SHOTS_DIR to save the screenshots used in the PR.
 */

const me = {
  userId: "u-b",
  email: "anh@hayi.vn",
  displayName: "Ngọc Anh",
  mfaEnrolled: true,
  storeRoles: [],
  storePermissions: [],
  branches: [{ branchId: "q1", roles: ["BARISTA"], permissions: ["BRANCH_VIEW", "ORDER_PREPARE"] }],
};
const branch = { branchId: "q1", branchCode: "Q1-LELOI", name: "Quận 1 · Lê Lợi", status: "ACTIVE", timezone: "Asia/Ho_Chi_Minh" };

type Unit = { unitIndex: number; status: string };
type Item = { orderId: string; orderCode: string; status: string; slotStart: string; minutesToSlot: number; isLate: boolean; lines: { orderItemId: string; productName: string; variantName: string | null; options: string[]; note: string | null; quantity: number; participantName: null; units: Unit[] }[] };

let queue: Item[];
const line = (orderItemId: string, productName: string, quantity: number, options: string[], note: string | null = null) => ({
  orderItemId,
  productName,
  variantName: "M",
  options,
  note,
  quantity,
  participantName: null,
  units: Array.from({ length: quantity }, (_, i) => ({ unitIndex: i + 1, status: "NOT_STARTED" })),
});

async function mockApi(page: Page) {
  queue = [
    { orderId: "o1", orderCode: "HY261204K7Q2M", status: "CONFIRMED", slotStart: "14:30", minutesToSlot: 12, isLate: false, lines: [line("i1", "Matcha latte đá", 2, ["50% đường", "ít đá"], "ghi tên lên ly")] },
    { orderId: "o2", orderCode: "HY261204ZZ99Q", status: "PREPARING", slotStart: "14:15", minutesToSlot: -3, isLate: true, lines: [line("i2", "Houjicha latte nóng", 1, ["sữa yến mạch"])] },
  ];
  await page.route("**/api/backoffice/v1/**", async (route) => {
    const request = route.request();
    const key = `${request.method()} ${new URL(request.url()).pathname.replace(/.*\/api\/backoffice\/v1/, "")}`;
    if (key === "GET /auth/me") return route.fulfill({ json: me });
    if (key === "GET /branches") return route.fulfill({ json: { items: [branch] } });
    if (key === "GET /branches/q1/preparation-queue") return route.fulfill({ json: { items: queue } });
    const unit = /^POST \/branches\/q1\/orders\/([^/]+)\/checklist\/items\/([^/]+)\/units\/(\d+)\/(done|undo)$/.exec(key);
    if (unit) {
      const [, orderId, itemId, index, verb] = unit;
      queue = queue.map((o) =>
        o.orderId !== orderId
          ? o
          : { ...o, lines: o.lines.map((l) => (l.orderItemId !== itemId ? l : { ...l, units: l.units.map((u) => (u.unitIndex === Number(index) ? { ...u, status: verb === "done" ? "DONE" : "NOT_STARTED" } : u)) })) },
      );
      return route.fulfill({ status: 204 });
    }
    const cmd = /^POST \/branches\/q1\/orders\/([^/]+)\/(start-preparing|mark-ready)$/.exec(key);
    if (cmd) {
      const [, orderId, verb] = cmd;
      queue = verb === "mark-ready" ? queue.filter((o) => o.orderId !== orderId) : queue.map((o) => (o.orderId === orderId ? { ...o, status: "PREPARING" } : o));
      return route.fulfill({ json: { orderId, orderCode: "x", status: verb === "mark-ready" ? "READY" : "PREPARING", allowedActions: [] } });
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

test("Barista starts an Order, ticks every cup and marks it ready", async ({ page }) => {
  await page.goto("/branches/q1/preparation");
  const late = page.getByRole("article", { name: "HY261204ZZ99Q" });
  await expect(late).toContainText("Trễ 3 phút");
  await shot(page, "10-barista");

  const card = page.getByRole("article", { name: "HY261204K7Q2M" });
  await card.getByRole("button", { name: "Bắt đầu pha" }).click();
  await expect(card.getByRole("checkbox", { name: "Ly 1 Matcha latte đá" })).toBeVisible();
  await card.getByRole("checkbox", { name: "Ly 1 Matcha latte đá" }).click();
  await expect(card.getByRole("button", { name: "Đã sẵn sàng · 1/2" })).toBeVisible();
  await card.getByRole("checkbox", { name: "Ly 2 Matcha latte đá" }).click();
  await card.getByRole("button", { name: "Đã sẵn sàng" }).click();
  await expect(page.getByText("Đơn HY261204K7Q2M đã sẵn sàng.")).toBeVisible();
  await expect(card).toHaveCount(0);
});
