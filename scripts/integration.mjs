import { spawn } from "node:child_process";
const sandbox = {
  TWILIO_ACCOUNT_SID: `AC${"a".repeat(32)}`,
  TWILIO_AUTH_TOKEN: "test-twilio-token",
  TWILIO_WHATSAPP_TEST_PHONE: "+12025550123",
  TWILIO_WHATSAPP_WEBHOOK_URL: "https://webhook.example.test/api/whatsapp/twilio",
};
const child = spawn(
  process.execPath,
  ["node_modules/@playwright/test/cli.js", "test", "--project=api"],
  {
    stdio: "inherit",
    env: process.env.HEYDENI_TEST_BASE_URL ? process.env : { ...process.env, ...sandbox },
  },
);
child.once("exit", (code) => process.exit(code ?? 1));
child.once("error", () => process.exit(1));
