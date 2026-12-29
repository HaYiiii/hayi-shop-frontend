import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";
import { expect, test } from "@playwright/test";
import { anOrder } from "../src/features/order/test/order";
import type { CustomerPayment } from "../src/features/payment/payment-view";
import { aPayment } from "../src/features/payment/test/payment";

/**
 * FE #126 (AC 1 of FE #107, API 15 §4): the order screen follows a status change pushed over SSE.
 *
 * The spec runs its own mock of the Customer API on :8091 and the Next.js server rewrites `/api/customer` to it, so the
 * stream goes through the same rewrite as in production. The page polls every 20 s while the stream is down; the
 * change must show within 5 s, which only the stream can do. A rewrite that buffered the stream would fail here too.
 *
 * Run alone with that origin (stop any dev server on :3000 first, it would be reused with the wrong origin):
 * `HAYI_API_ORIGIN=http://localhost:8091 pnpm --filter @hayi/customer-web e2e order-live`
 */

const MOCK_PORT = 8091;
test.skip(process.env.HAYI_API_ORIGIN !== `http://localhost:${MOCK_PORT}`, `needs HAYI_API_ORIGIN=http://localhost:${MOCK_PORT}`);

let server: Server;
let order = anOrder();
let payment: CustomerPayment | null = null;
const streams: ServerResponse[] = [];
let eventId = 0;

/** Sends one SSE frame to every open stream (API 15 §4: small signal, the page reloads over REST). */
function push(type: string, data: unknown) {
  eventId += 1;
  for (const res of streams) res.write(`id: ${eventId}\nevent: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
}

function handle(req: IncomingMessage, res: ServerResponse) {
  const path = new URL(req.url ?? "/", "http://mock").pathname.replace("/api/customer/v1", "");
  const json = (status: number, body: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (req.method === "GET" && path === "/auth/me") {
    return json(200, { userId: "u", customerId: "c", displayName: "Ngọc Hà", phoneMasked: "+8490*****567" });
  }
  if (req.method === "GET" && path === `/orders/${order.orderId}`) return json(200, order);
  if (req.method === "GET" && path === `/orders/${order.orderId}/payment` && payment) return json(200, payment);
  if (req.method === "GET" && path === "/events") {
    // The backend's headers (API 15 §4, BE #153). `no-transform` matters: without it the Next.js server gzips the
    // proxied stream and holds the events back (found in FE #126).
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" });
    // The first comment opens the stream at once (EventSource `open`), as the backend does.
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

test("the order screen shows a status pushed over SSE without polling", async ({ page }) => {
  await page.goto(`/orders/${order.orderId}`);
  const pickup = page.getByRole("region", { name: "Lấy lúc" });
  await expect(pickup.getByText("Chờ tiệm xác nhận")).toBeVisible();
  // The browser's stream reached the mock through the Next.js rewrite.
  await expect.poll(() => streams.length).toBeGreaterThan(0);

  order = anOrder({
    status: "CONFIRMED",
    timeline: [...order.timeline, { status: "CONFIRMED", at: "2026-12-02T05:04:00Z" }],
    version: 2,
  });
  push("order.changed", { orderId: order.orderId, status: "CONFIRMED", version: 2 });

  // Polling would take 20 s; 5 s leaves room for a slow CI runner and still proves the push.
  await expect(pickup.getByText("Đã xác nhận")).toBeVisible({ timeout: 5_000 });
});

/** FE #148 (D3k screen 7e): a refund of a cancelled paid order moves with `payment.changed`, not only `order.changed`. */
test("a cancelled paid order follows its refund over SSE", async ({ page }) => {
  order = anOrder({
    status: "CANCELLED",
    allowedActions: [],
    timeline: [
      { status: "PENDING", at: "2026-12-02T05:01:00Z" },
      { status: "CANCELLED", at: "2026-12-02T05:30:00Z" },
    ],
    payment: { paymentId: "p-1", method: "MANUAL_QR_TRANSFER", settlementStatus: "CANCELLED", workflowState: "NONE", payableAmount: 110000, paidAmount: 110000, refundedAmount: 0, outstandingAmount: 0 },
    version: 3,
  });
  const refund = { refundId: "r-1", refundCode: "HYRF7M2Q4K", amount: 110000, method: "MANUAL_BANK_TRANSFER", createdAt: "2026-12-02T05:30:00Z", completedAt: null } as const;
  const paid = { paidAmount: 110000, verifiedNetPaidAmount: 110000, outstandingAmount: 0, settlementStatus: "CANCELLED" } as const;
  payment = aPayment({ ...paid, refunds: [{ ...refund, status: "REQUESTED" }] });

  await page.goto(`/orders/${order.orderId}`);
  const refunds = page.getByRole("region", { name: "Hoàn tiền" });
  await expect(refunds.getByText("Chờ tiệm xem")).toBeVisible();
  await expect.poll(() => streams.length).toBeGreaterThan(0);

  order = { ...order, payment: { ...order.payment, settlementStatus: "REFUNDED", refundedAmount: 110000 }, version: 4 };
  payment = aPayment({
    ...paid,
    refundedAmount: 110000,
    verifiedNetPaidAmount: 0,
    settlementStatus: "REFUNDED",
    refunds: [{ ...refund, status: "COMPLETED", completedAt: "2026-12-02T06:05:00Z" }],
    version: 4,
  });
  push("payment.changed", { orderId: order.orderId, paymentId: "p-1", settlementStatus: "REFUNDED", workflowState: "NONE", version: 4 });

  await expect(refunds.getByText("Đã hoàn tiền", { exact: true })).toBeVisible({ timeout: 5_000 });
  await expect(page.getByRole("region", { name: "Thanh toán" }).getByText("Đơn đã huỷ. Tiệm đã hoàn lại toàn bộ tiền bạn đã trả.")).toBeVisible();
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/7e-refund-completed.png`, fullPage: true });
});
