/// <reference types="vitest" />
import { defineConfig, loadEnv, type PluginOption } from "vite";
import { configDefaults } from "vitest/config";

/** Head start on the live data host. Every visit begins by reading its manifest, so connect and fetch
 *  that while the bundle is still downloading. api.ts asks for the same URL and picks the preload up;
 *  within the host's 5-minute max-age that can be a cached copy, which the app's own polling corrects. */
const preloadManifest = (dataBase: string): PluginOption => ({
  name: "preload-manifest",
  transformIndexHtml: () => [
    { tag: "link", attrs: { rel: "preconnect", href: new URL(dataBase).origin, crossorigin: true }, injectTo: "head" },
    { tag: "link", attrs: { rel: "preload", as: "fetch", href: `${dataBase.replace(/\/+$/, "")}/index.json`, crossorigin: true }, injectTo: "head" },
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
    plugins: [dataBase ? preloadManifest(dataBase) : null],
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
