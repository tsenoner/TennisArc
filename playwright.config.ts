import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";

// The browser suite (e2e/README.md). It runs against `vite preview` of a build made for the run, in
// Chromium and in WebKit. E2E_BASE_URL points it at a site that is already up instead (`pnpm e2e:prod`).

// The preview's port is this checkout's own, worked out from its path (20000 to 29999; E2E_PORT overrides
// it). With one port for every checkout, two runs started in two git worktrees within a build's length of
// each other would both be answered by whichever preview came up first, and one would report on the
// other's code.
const HERE = fileURLToPath(new URL(".", import.meta.url));
const PORT = Number(process.env.E2E_PORT ?? 20000 + (createHash("sha1").update(HERE).digest().readUInt16BE(0) % 10000));
const external = process.env.E2E_BASE_URL;
const OUT = "e2e/.output";

export default defineConfig({
  testDir: "e2e",
  // against a site that is already up, only the check that needs nothing put in the place of its data
  testMatch: external ? "smoke.spec.ts" : undefined,
  // empties the screenshots folder, and returns what builds the contact sheets after the run
  globalSetup: "./e2e/support/contact-sheets.ts",
  outputDir: `${OUT}/results`,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // One retry on CI records a trace of the failure; a test that then passes is reported as flaky, not hidden.
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  // What a press brings is waited for this long, not Playwright's five seconds: a busy machine is slow,
  // not wrong, and a wait that runs out says in its own words what did not come.
  expect: { timeout: 15_000 },
  // On CI a run that has gone badly wrong ends itself, with its report written, well inside the job's own
  // limit: a job that GitHub has to cancel uploads nothing. A healthy run takes about five minutes in
  // Chromium and about ten in WebKit.
  globalTimeout: process.env.CI ? 25 * 60_000 : undefined,
  maxFailures: process.env.CI ? 40 : undefined,
  reporter: process.env.CI
    ? [["github"], ["list"], ["html", { open: "never", outputFolder: `${OUT}/report` }]]
    : [["list"], ["html", { open: "never", outputFolder: `${OUT}/report` }]],
  use: {
    baseURL: external ?? `http://localhost:${PORT}`,
    // What a label says depends on the reader's clock and language: one of each, on every machine.
    locale: "en-GB",
    timezoneId: "Europe/London",
    colorScheme: "dark",
    contextOptions: { reducedMotion: "reduce" },
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
  webServer: external ? undefined : {
    // Built without a data host, so the app reads the seed in public/data whatever a local .env says. A
    // server already on the port is never reused: it may be serving an older build.
    command: `pnpm exec vite build --outDir ${OUT}/dist && pnpm exec vite preview --outDir ${OUT}/dist --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    env: { VITE_DATA_BASE_URL: "" },
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
