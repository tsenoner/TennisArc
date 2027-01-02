import { afterEach, expect } from "vitest";

// No unit test may reach the network: the ingest's upstreams are other people's servers, and a test that
// asks them is slow, flaky and impolite. Here `fetch` is replaced for every test file by one that only
// writes down what was asked for, and each test fails if anything was. A test that needs an answer stubs
// `fetch` itself (`vi.stubGlobal`), which puts its own in place of this one.
const asked: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL) => {
  asked.push(String(input instanceof Request ? input.url : input));
  throw new Error(`a unit test asked the network for ${asked.at(-1)}`);
}) as typeof fetch;

afterEach(() => {
  const urls = asked.splice(0);
  expect(urls, "a unit test made a network request").toEqual([]);
});
