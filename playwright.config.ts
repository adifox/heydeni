import { defineConfig, devices } from "@playwright/test";
import { resolve } from "node:path";
process.env.PLAYWRIGHT_BROWSERS_PATH = resolve(".local/browsers");
const existingServer = process.env.HEYDENI_TEST_BASE_URL;
export default defineConfig({
  testDir: "./tests/integration",
  fullyParallel: false,
  workers: 1,
  timeout: 45000,
  use: {
    actionTimeout: 10000,
    baseURL: existingServer ?? "http://127.0.0.1:3100",
    trace: "off",
    screenshot: "only-on-failure",
  },
  webServer: existingServer
    ? undefined
    : {
        command: "npm run dev",
        url: "http://127.0.0.1:3100",
        reuseExistingServer: false,
        timeout: 240000,
        env: {
          PORT: "3100",
          HEYDENI_TEST: "1",
          WHATSAPP_CONTACT_NUMBER: process.env.WHATSAPP_CONTACT_NUMBER ?? "",
        },
        gracefulShutdown: { signal: "SIGTERM", timeout: 20000 },
      },
  projects: [
    { name: "api", testMatch: "api.spec.ts" },
    {
      name: "chromium",
      testMatch: "browser.spec.ts",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
