/// <reference types="vitest" />
import { defineConfig, loadEnv, type PluginOption } from "vite";
import { configDefaults } from "vitest/config";

/** index.html as built for a live data host: its early-data script is told where to fetch from (it starts
 *  the manifest and the first draw before the bundle has arrived, and src/api.ts adopts them). Left as
 *  written, it fetches the same-origin seed. */
export const withDataBase = (html: string, dataBase: string): string =>
  html.replace('<script id="early-data" data-base="">',
    () => `<script id="early-data" data-base="${dataBase.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}">`);

/** Point the page at the live data host, and connect to it while the bundle is still downloading, for a
 *  browser where the early requests didn't run. Don't preload its manifest with a <link> too: Safari then
 *  downloads it twice, and Chrome answers from its cache for up to 5 minutes. */
const dataHost = (dataBase: string): PluginOption => ({
  name: "data-host",
  transformIndexHtml: {
    order: "pre", // index.html as written, before Vite has touched its tags
    handler: (html) => ({
      html: withDataBase(html, dataBase),
      tags: [{ tag: "link", attrs: { rel: "preconnect", href: new URL(dataBase).origin, crossorigin: true }, injectTo: "head" }],
    }),
  },
});

export default defineConfig(({ mode }) => {
  // The same variable api.ts reads at runtime. Unset in local dev and preview, which serve the
  // same-origin seed.
  const dataBase = process.env.VITE_DATA_BASE_URL ?? loadEnv(mode, process.cwd()).VITE_DATA_BASE_URL;
  return {
    build: {
      target: "es2020",
      // keep the bundled flag SVGs as individual files instead of base64 data-URIs
      // bloating the JS bundle (most are tiny and would otherwise inline)
      assetsInlineLimit: (filePath) => (filePath.includes("flag-icons") ? false : undefined),
    },
    plugins: [dataBase ? dataHost(dataBase) : null],
    test: {
      globals: true,
      environment: "node",
      // Pin tests to UTC so date-formatting tests are deterministic regardless of the host zone or how
      // vitest is launched (npm script, IDE, bare vitest, subagent) — env is applied per worker before
      // test modules import, so derive/schedule.ts's Intl formatters build in UTC.
      env: { TZ: "UTC" },
      // No test reaches the network: see the file.
      setupFiles: ["ingest/fixtures/no-network.ts"],
      // parallel Claude sessions keep git worktrees under .claude/worktrees — without this
      // exclude their checked-out test copies double the suite (and can fail it from outside).
      // Extend (never replace) vitest's defaults, which already cover node_modules/dist/.git etc.
      // e2e/ is the browser suite: Playwright runs it (`pnpm e2e`), not vitest.
      exclude: [...configDefaults.exclude, "**/.claude/**", "e2e/**"],
    },
  };
});
