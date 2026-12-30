import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

/**
 * Shared Playwright setup for the staging runs (FE #152, workflow `e2e-staging.yml`): no web server and no mock, the
 * browser opens the deployed web at `baseURL`. Each app's `playwright.staging.config.ts` calls it. The same file is in
 * both apps (apps share no code outside `packages/*`); keep them equal.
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
      trace: "retain-on-failure",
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
