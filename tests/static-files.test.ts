// Files under public/ that other systems depend on by URL.
import { readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";

const pub = (file: string) => new URL(`../public/${file}`, import.meta.url);

describe("public/sw.js", () => {
  it("still unregisters the retired service worker and clears its caches", async () => {
    const handlers: Record<string, (e: unknown) => void> = {};
    const done: string[] = [];
    class WindowClient { url = "https://example.test/"; navigate(u: string) { done.push(`reload ${u}`); } }
    const self = {
      skipWaiting: () => done.push("skipWaiting"),
      addEventListener: (type: string, fn: (e: unknown) => void) => { handlers[type] = fn; },
      registration: { unregister: async () => { done.push("unregister"); return true; } },
      clients: { matchAll: async () => [new WindowClient()] },
      caches: { keys: async () => ["precache", "data"], delete: async (k: string) => { done.push(`delete ${k}`); return true; } },
    };
    new Function("self", "WindowClient", readFileSync(pub("sw.js"), "utf8"))(self, WindowClient);
    handlers.install({});
    handlers.activate({});
    await new Promise((r) => setTimeout(r, 0));
    expect(done).toEqual(["skipWaiting", "unregister", "reload https://example.test/", "delete precache", "delete data"]);
  });
});

describe("public/manifest.webmanifest", () => {
  it("is valid JSON whose icons all exist", () => {
    const manifest = JSON.parse(readFileSync(pub("manifest.webmanifest"), "utf8"));
    expect(manifest.start_url).toBe("/");
    for (const { src } of manifest.icons) expect(statSync(pub(src)).size, src).toBeGreaterThan(0);
  });
});
