import { beforeEach, describe, expect, it, vi } from "vitest";

const { page, browser } = vi.hoisted(() => {
  const page = { on: vi.fn(), goto: vi.fn(), waitForTimeout: vi.fn(async () => {}) };
  return { page, browser: { newPage: vi.fn(async () => page), close: vi.fn(async () => {}) } };
});
vi.mock("playwright", () => ({ chromium: { launch: async () => browser } }));
import { openContext } from "./sofascore";

describe("openContext", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  // A Chromium nobody closes keeps the node process alive, so `pnpm ingest` hung until the refresh
  // runner's watchdog killed the whole publish 20 minutes later.
  it("closes the browser when the site can't be reached", async () => {
    page.goto.mockRejectedValue(new Error("page.goto: Timeout 60000ms exceeded"));
    await expect(openContext()).rejects.toThrow("Timeout 60000ms exceeded");
    expect(browser.close).toHaveBeenCalledOnce();
  });

  it("hands over an open browser once the page has sent its API token", async () => {
    page.on.mockImplementation((_event: string, listener: (r: unknown) => void) => listener({
      url: () => "https://www.sofascore.com/api/v1/event/newly-added-events",
      headers: () => ({ "x-requested-with": "abc123" }),
    }));
    page.goto.mockResolvedValue(undefined);
    await expect(openContext()).resolves.toEqual({ browser, page });
    expect(browser.close).not.toHaveBeenCalled();
  });
});
