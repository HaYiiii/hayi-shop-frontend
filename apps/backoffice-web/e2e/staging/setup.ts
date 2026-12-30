import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Locator, defineConfig, devices } from "@playwright/test";

/**
 * Shared Playwright setup for the staging runs (FE #152, workflow `e2e-staging.yml`): no web server and no mock, the
 * browser opens the deployed web at `baseURL`. Each app's `playwright.staging.config.ts` calls it. The same file is in
 * both apps (apps share no code outside `packages/*`); keep them equal.
 *
 * The report is a public artifact (public repo), so no account value may reach it:
 * - no trace (it keeps every typed value, request body and cookie);
 * - account fields are filled with `fillSecret`, because the report titles a `fill()` step with its value;
 * - `signIn` clears them again before checking the result, because a failure snapshot lists every field's value.
 */
export function stagingConfig(app: "customer" | "backoffice", baseURL: string | undefined) {
  if (!baseURL) throw new Error(`Set E2E_${app.toUpperCase()}_URL to the staging ${app} web (https://…).`);
  return defineConfig({
    testDir: "./e2e/staging",
    testMatch: "*.staging.ts",
    fullyParallel: false,
    workers: 1,
    retries: 0,
    timeout: 90_000,
    reporter: [["list"], ["html", { open: "never", outputFolder: `playwright-report-staging` }]],
    outputDir: "test-results-staging",
    use: {
      baseURL,
      locale: "vi-VN",
      timezoneId: "Asia/Ho_Chi_Minh",
      trace: "off",
      video: "off",
      screenshot: "only-on-failure",
    },
    projects: [{ name: app, use: app === "customer" ? { ...devices["Pixel 7"] } : { ...devices["Desktop Chrome"] } }],
  });
}

/** The customer run writes the code of the Order it placed here; the staff run opens that Order. */
export const stagingOrderFile = process.env.E2E_ORDER_FILE ?? join(tmpdir(), "hayi-staging-order.txt");

/** A required setting of the staging run (a workflow input or secret). */
export function stagingSetting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} for the staging run (see docs/e2e-staging.md).`);
  return value;
}

/** Types a value as `fill()` would, but the report's step is only "Evaluate" (no value). */
export async function fillSecret(field: Locator, value: string) {
  await field.evaluate((element, text) => {
    const input = element as HTMLInputElement;
    // The prototype's setter, so React's input tracker sees a change.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);
}

/**
 * Fills the account fields, submits, then clears whatever fields are still on the page (a failed sign-in stays on the
 * form) before `signedIn` checks the result, so a failure snapshot holds no account value.
 */
export async function signIn(fields: [Locator, string][], submit: Locator, signedIn: () => Promise<void>) {
  try {
    for (const [field, value] of fields) await fillSecret(field, value);
    await submit.click();
    await submit.page().waitForLoadState();
  } finally {
    // Also when filling or the click failed (a disabled button, say): the failure snapshot is taken after this.
    for (const [field] of fields) if ((await field.count()) > 0) await fillSecret(field, "");
  }
  await signedIn();
}
