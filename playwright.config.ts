import { defineConfig } from "@playwright/test";

// The browser suite (e2e/README.md). It runs against `vite preview` of a build made for the run, in
// Chromium and in WebKit. E2E_BASE_URL points it at a site that is already up instead (`pnpm e2e:prod`).
const PORT = Number(process.env.E2E_PORT ?? 4319);
const external = process.env.E2E_BASE_URL;
const OUT = "e2e/.output";

export default defineConfig({
  testDir: "e2e",
  // against a site that is already up, only the check that needs nothing put in the place of its data
  testMatch: external ? "smoke.spec.ts" : undefined,
  globalTeardown: "./e2e/support/contact-sheets.ts",
  outputDir: `${OUT}/results`,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // One retry on CI records a trace of the failure; a test that then passes is reported as flaky, not hidden.
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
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
