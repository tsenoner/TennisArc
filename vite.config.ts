/// <reference types="vitest" />
import { defineConfig, loadEnv, type PluginOption } from "vite";
import { configDefaults } from "vitest/config";

/** Connect to the live data host while the bundle is still downloading. Don't preload its manifest too:
 *  Safari then downloads it twice, and Chrome answers from its cache for up to 5 minutes. */
const preconnect = (dataBase: string): PluginOption => ({
  name: "preconnect-data-host",
  transformIndexHtml: () => [
    { tag: "link", attrs: { rel: "preconnect", href: new URL(dataBase).origin, crossorigin: true }, injectTo: "head" },
  ],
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
    plugins: [dataBase ? preconnect(dataBase) : null],
    test: {
      globals: true,
      environment: "node",
      // Pin tests to UTC so date-formatting tests are deterministic regardless of the host zone or how
      // vitest is launched (npm script, IDE, bare vitest, subagent) — env is applied per worker before
      // test modules import, so derive/schedule.ts's Intl formatters build in UTC.
      env: { TZ: "UTC" },
      // parallel Claude sessions keep git worktrees under .claude/worktrees — without this
      // exclude their checked-out test copies double the suite (and can fail it from outside).
      // Extend (never replace) vitest's defaults, which already cover node_modules/dist/.git etc.
      exclude: [...configDefaults.exclude, "**/.claude/**"],
    },
  };
});
