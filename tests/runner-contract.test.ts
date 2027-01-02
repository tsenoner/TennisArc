// scripts/publish-data.sh is started by a runner outside the repo and calls the pipeline through
// package.json. A renamed script or a moved entry file would only surface at the next live refresh.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const { scripts } = JSON.parse(readFileSync(at("package.json"), "utf8")) as { scripts: Record<string, string> };
const entryFiles = (command: string) => [...command.matchAll(/\btsx (\S+\.ts)/g)].map((m) => m[1]);

it("publish-data.sh only calls npm scripts whose entry file exists", () => {
  const code = readFileSync(at("scripts/publish-data.sh"), "utf8").replace(/^\s*#.*$/gm, "");
  const called = [...new Set([...code.matchAll(/\bpnpm ([a-z][\w:-]*)/g)].map((m) => m[1]))].sort();
  expect(called).toEqual(["backfill-durations", "backfill-qualifying", "ingest", "ingest:tour", "reindex"]);
  for (const name of called) expect(entryFiles(scripts[name]), name).toHaveLength(1);
  expect(existsSync(at("scripts/check-manifest.sh"))).toBe(true);
});

it("every npm script points at a file that exists", () => {
  const missing = Object.values(scripts).flatMap(entryFiles).filter((file) => !existsSync(at(file)));
  expect(missing).toEqual([]);
});
