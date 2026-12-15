import { type Page, expect, test } from "@playwright/test";

/**
 * Payment method config (D3j screen 36, FE #121) happy path against a mocked API (no backend): the Owner turns on
 * QR transfer with a 50% deposit and a receiving account for a Branch.
 * Set SHOTS_DIR to save the screenshots used in the PR.
 */

const me = {
  userId: "u-o",
  email: "owner@hayi.vn",
  displayName: "Ngọc Hà",
  mfaEnrolled: true,
  storeRoles: [],
  storePermissions: [],
  branches: [{ branchId: "q1", roles: ["MANAGER"], permissions: ["BRANCH_VIEW", "PAYMENT_VIEW", "PAYMENT_CONFIG_MANAGE"] }],
};

const branch = { branchId: "q1", branchCode: "Q1-LELOI", name: "Quận 1 · Lê Lợi", status: "ACTIVE", timezone: "Asia/Ho_Chi_Minh" };

type Config = Record<string, unknown> & { method: string; version: number };
let configs: Config[];
let sent: { method: string; ifMatch: string | undefined; body: unknown }[];

function defaults(): Config[] {
  const empty = { orderType: null, deposit: null, qrReceiver: null };
  return [
    { ...empty, method: "PAY_AT_STORE", isEnabled: true, prepaymentRequirement: "NOT_REQUIRED", dueMinutes: null, reviewGraceMinutes: null, transactionTtlMinutes: null, version: 0 },
    { ...empty, method: "MANUAL_QR_TRANSFER", isEnabled: false, prepaymentRequirement: "FULL_PREPAYMENT_REQUIRED", dueMinutes: 15, reviewGraceMinutes: 60, transactionTtlMinutes: 30, version: 0 },
  ];
}

async function mockApi(page: Page) {
  configs = defaults();
  sent = [];
  await page.route("**/api/backoffice/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/.*\/api\/backoffice\/v1/, "");
    const key = `${request.method()} ${path}`;
    if (key === "GET /auth/me") return route.fulfill({ json: me });
    if (key === "GET /branches") return route.fulfill({ json: { items: [branch] } });
    if (key === "GET /branches/q1/payment-method-configs") return route.fulfill({ json: { items: configs } });
    const m = /^PUT \/branches\/q1\/payment-method-configs\/([A-Z_]+)$/.exec(key);
    if (m) {
      const body = request.postDataJSON() as object;
      sent.push({ method: m[1]!, ifMatch: request.headers()["if-match"], body });
      const old = configs.find((c) => c.method === m[1])!;
      const saved = { ...old, ...body, version: old.version + 1 };
      configs = configs.map((c) => (c.method === m[1] ? saved : c));
      return route.fulfill({ json: saved, headers: { ETag: `"v${saved.version}"` } });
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

test("Owner turns on QR transfer with a deposit and a receiving account", async ({ page }) => {
  await page.goto("/branches/q1/payment-methods");
  await expect(page.getByRole("heading", { level: 1, name: "Quận 1 · Lê Lợi" })).toBeVisible();
  const qr = page.getByRole("region", { name: "Chuyển khoản QR" });

  await qr.getByRole("checkbox", { name: "Chuyển khoản QR Đang tắt" }).check();
  await expect(qr.getByRole("checkbox", { name: "Chuyển khoản QR Đang bật" })).toBeChecked();
  await page.getByRole("button", { name: "Lưu cấu hình" }).click();
  await expect(qr.getByLabel("Ngân hàng")).toBeFocused();
  await shot(page, "36-payment-config-invalid");

  await qr.getByRole("radio", { name: /Đặt cọc/ }).check();
  await qr.getByLabel("Mức cọc").fill("50");
  await qr.getByLabel("Ngân hàng").selectOption("VCB");
  await qr.getByLabel("Số tài khoản").fill("0123456789");
  await qr.getByLabel("Tên chủ tài khoản").fill("cong ty hayi");
  await page.getByRole("button", { name: "Lưu cấu hình" }).click();

  await expect(page.getByRole("status")).toHaveText("Đã lưu cấu hình thanh toán.");
  expect(sent).toEqual([
    {
      method: "MANUAL_QR_TRANSFER",
      ifMatch: '"v0"',
      body: {
        orderType: null,
        isEnabled: true,
        prepaymentRequirement: "PARTIAL_PREPAYMENT_REQUIRED",
        deposit: { type: "PERCENTAGE", value: 5000 },
        dueMinutes: 15,
        transactionTtlMinutes: 30,
        reviewGraceMinutes: 60,
        qrReceiver: { bankCode: "VCB", accountNo: "0123456789", accountName: "CONG TY HAYI" },
      },
    },
  ]);
  await shot(page, "36-payment-config-saved");

  // After a reload the saved values come back from the server.
  await page.reload();
  await expect(qr.getByLabel("Mức cọc")).toHaveValue("50");
  await expect(qr.getByLabel("Tên chủ tài khoản")).toHaveValue("CONG TY HAYI");
});
