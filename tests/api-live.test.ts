import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import handler from "../api/live";
import { fakeRes } from "./api-helpers";

const feed = readFileSync(fileURLToPath(new URL("./flashscore-live.sample.txt", import.meta.url)), "utf8");

afterEach(() => vi.restoreAllMocks());

describe("/api/live handler", () => {
  it("returns parsed matches with a cache header on success", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, text: async () => feed })));
    const res = fakeRes();
    await handler({ query: { tour: "atp", slam: "wimbledon" } }, res);
    expect(res.statusCode).toBe(200);
    expect((res.body as any).matches.map((m: any) => m.id)).toEqual(["aaa1", "aaa2", "aaa3", "aaa4"]);
    expect(res.headers["Cache-Control"]).toContain("s-maxage=10");
  });
  it("400s on a missing or malformed tour or slam, without asking upstream", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    for (const query of [{}, { tour: "atp" }, { tour: "itf", slam: "wimbledon" }, { tour: "atp", slam: "Wimbledon&x=1" }, { tour: "atp", slam: "a".repeat(41) }]) {
      const res = fakeRes();
      await handler({ query }, res);
      expect(res.statusCode, JSON.stringify(query)).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it.each([
    ["the token is refused", async () => ({ ok: false, status: 401, text: async () => "" }), 401],
    ["the network fails", async () => { throw new Error("network"); }, "error"],
    ["an error page comes as 200", async () => ({ ok: true, status: 200, text: async () => "<html>Sorry</html>" }), "error"],
  ])("says so, and logs it, when %s", async (_, fetched, upstream) => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(fetched));
    const res = fakeRes();
    await handler({ query: { tour: "atp", slam: "wimbledon" } }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ matches: [], upstream });
    expect(res.headers["Cache-Control"]).toBe("public, s-maxage=10");
    expect(logged).toHaveBeenCalledOnce();
  });
  it("names no failure when the feed has no match of this draw", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, text: async () => "SA÷2¬~" })));
    const res = fakeRes();
    await handler({ query: { tour: "atp", slam: "wimbledon" } }, res);
    expect(res.body).toEqual({ matches: [] });
  });
  it("answers a slug that is also a built-in property's name with no matches", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, text: async () => feed })));
    const res = fakeRes();
    await handler({ query: { tour: "atp", slam: "constructor" } }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ matches: [] });
  });
  it("gives the feed a few seconds, not for ever", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => ({ ok: true, status: 200, text: async () => feed }));
    vi.stubGlobal("fetch", fetchMock);
    await handler({ query: { tour: "atp", slam: "wimbledon" } }, fakeRes());
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });
});
