import { spawn } from "node:child_process";
import { resolve } from "node:path";
const child = spawn(
  process.execPath,
  [
    "node_modules/@playwright/test/cli.js",
    "install",
    "chromium",
    "--only-shell",
  ],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      PLAYWRIGHT_BROWSERS_PATH: resolve(".local/browsers"),
    },
  },
);
child.once("exit", (code) => process.exit(code ?? 1));
child.once("error", () => process.exit(1));
