import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { signIn, stagingOrderFile, stagingSetting } from "./setup";

/**
 * FE #152: the staff board and payment flow on staging, no mock. A seeded Branch staff member with a BRANCH role only
 * (a STORE role must pass TOTP, Decision D4, so the Owner is not used here) signs in with a password, finds the Order
 * the customer run placed, confirms it, then opens the payment queue.
 */

test("Staff find the customer's order on the board, confirm it and open the payment queue (staging)", async ({ page }) => {
  const orderCode = (await readFile(stagingOrderFile, "utf8")).trim();
  expect(orderCode, `the customer run writes the Order code to ${stagingOrderFile}`).toMatch(/^HY/);

  await page.goto("/login");
  // A single-Branch staff member lands on that Branch's board.
  await signIn(
    [
      [page.getByLabel("Email, mã nhân viên hoặc số điện thoại"), stagingSetting("E2E_STAFF_LOGIN")],
      [page.getByLabel("Mật khẩu", { exact: true }), stagingSetting("E2E_STAFF_PASSWORD")],
    ],
    page.getByRole("button", { name: "Đăng nhập" }),
    () => expect(page.getByRole("heading", { level: 1, name: "Bảng đơn" })).toBeVisible(),
  );
  await page.getByRole("searchbox", { name: "Tìm đơn" }).fill(orderCode);
  const row = page.getByRole("row", { name: new RegExp(orderCode) });
  await expect(row).toContainText("Chờ xác nhận");

  await page.getByRole("button", { name: `Xác nhận đơn ${orderCode}` }).click();
  await expect(page.getByText(`Đã xác nhận đơn ${orderCode}.`)).toBeVisible();
  await expect(row).toContainText("Đã xác nhận");

  await page.getByRole("navigation", { name: "Điều hướng chính" }).getByRole("link", { name: "Duyệt thanh toán" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Duyệt thanh toán" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});
