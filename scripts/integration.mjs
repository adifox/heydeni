import { spawn } from "node:child_process";
const child = spawn(
  process.execPath,
  ["node_modules/@playwright/test/cli.js", "test", "--project=api"],
  { stdio: "inherit", env: process.env },
);
child.once("exit", (code) => process.exit(code ?? 1));
child.once("error", () => process.exit(1));
