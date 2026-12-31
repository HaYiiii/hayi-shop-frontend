import base from "./playwright.config";
import { defineConfig } from "@playwright/test";

// Local scratch run on :5183 (not committed).
export default defineConfig({
  ...base,
  use: { ...base.use, baseURL: "http://localhost:5183" },
  webServer: { command: "pnpm exec vite --port 5183 --strictPort", url: "http://localhost:5183", reuseExistingServer: false },
});
