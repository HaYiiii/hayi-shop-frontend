import { defineConfig, devices } from "@playwright/test";

function serverCommand() {
  if (process.env.E2E_SERVER === "start") return "pnpm start";
  if (process.env.E2E_SERVER !== "docker") return "pnpm dev";
  const image = process.env.E2E_IMAGE ?? "hayi-shop-customer-web:local";
  // The container sees the host's mock API as host.docker.internal (Linux needs the host-gateway entry).
  const port = new URL(process.env.HAYI_API_ORIGIN ?? "http://localhost:8080").port || "80";
  return `docker run --rm --init -p 3000:3000 --add-host=host.docker.internal:host-gateway -e HAYI_API_ORIGIN=http://host.docker.internal:${port} ${image}`;
}

/**
 * E2E against a local backend on :8080 (see e2e/README.md). Pages are Server Components, so the Next.js server
 * calls the API itself (`HAYI_API_ORIGIN`).
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://localhost:3000",
    locale: "vi-VN",
    timezoneId: "Asia/Ho_Chi_Minh",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  // Mobile-first (D3a): a phone viewport.
  projects: [{ name: "mobile", use: { ...devices["Pixel 7"] } }],
  webServer: {
    // E2E_SERVER=start serves a production build (`next build` first), so streaming behaves as in production;
    // E2E_SERVER=docker runs the container image E2E_IMAGE (FE #151), which reaches the mock API on the host;
    // the default is the dev server. The API origin is read at run time (src/proxy.ts).
    command: serverCommand(),
    url: "http://localhost:3000",
    // The default SIGKILL leaves a `docker run` container behind; SIGTERM reaches it through the docker CLI.
    gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
    reuseExistingServer: !process.env.CI,
    env: { HAYI_API_ORIGIN: process.env.HAYI_API_ORIGIN ?? "http://localhost:8080" },
  },
});
