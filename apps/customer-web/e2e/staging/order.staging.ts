import { writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { signIn, stagingOrderFile, stagingSetting } from "./setup";

/**
 * FE #152: the customer order flow on staging, no mock. A seeded Customer signs in with a password (the OTP code is
 * only in the backend log, so sign-up and password recovery are not run here), adds a seeded Product and places a
 * pay-at-store pickup Order. The Order code goes to `stagingOrderFile` for the staff run.
 */

test("Customer signs in, adds a product and places a pickup order (staging)", async ({ page }) => {
  const branch = stagingSetting("E2E_BRANCH_CODE");
  const product = stagingSetting("E2E_PRODUCT_SLUG");

  await page.goto("/login");
  await signIn(
    [
      [page.getByLabel("Số điện thoại"), stagingSetting("E2E_CUSTOMER_PHONE")],
      [page.getByLabel("Mật khẩu"), stagingSetting("E2E_CUSTOMER_PASSWORD")],
    ],
    page.getByRole("button", { name: "Đăng nhập" }),
    () => expect(page).not.toHaveURL(/\/login/),
  );

  await page.goto(`/b/${branch}/p/${product}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.getByRole("button", { name: /^Thêm vào giỏ/ }).click();
  await expect(page).toHaveURL(new RegExp(`/b/${branch}/cart$`));

  await page.getByRole("link", { name: "Tiếp tục đặt đơn" }).click();
  await expect(page).toHaveURL(new RegExp(`/b/${branch}/checkout$`));
  await expect(page.getByRole("radio", { name: /Trả tại quầy/ })).toBeChecked();
  // A changed price since the cart was filled must be agreed to; usually there is none.
  const agree = page.getByRole("checkbox", { name: "Tôi đồng ý với giá mới" });
  if (await agree.isVisible()) await agree.check();
  await page.getByRole("button", { name: "Đặt đơn" }).click();

  await expect(page).toHaveURL(/\/orders\/[^/?]+\?placed=1$/);
  await expect(page.getByText("Đã đặt đơn. Tiệm sẽ xác nhận trong ít phút.")).toBeVisible();
  const heading = await page.getByRole("heading", { level: 1, name: /^Đơn HY/ }).innerText();
  await writeFile(stagingOrderFile, heading.replace(/^Đơn\s+/, "").trim());
});
