import process from "node:process";
import { defineConfig } from "@playwright/test";

// Tests of the built IDE with the real engine (Pyodide and the wheels), in the Chrome
// that is installed. Build it first: npm run build.
const PORT = 4173;

export default defineConfig({
  testDir: "e2e",
  testMatch: "*.e2e.js", // *.test.* and *.spec.* are vitest's
  timeout: 90_000, // each test starts the engine: 10 s or more
  expect: { timeout: 30_000 },
  fullyParallel: true,
  workers: 3,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    channel: "chrome",
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1400, height: 900 },
    actionTimeout: 15_000,
    trace: "retain-on-failure",
  },
  webServer: {
    command: `npm run preview -- --port ${PORT} --strictPort`,
    port: PORT,
  },
});
