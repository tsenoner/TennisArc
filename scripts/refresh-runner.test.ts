import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

// What the runner tells healthchecks.io after each cycle. The real script runs against a throwaway
// origin whose publish-data.sh exits with a chosen status; only the network (curl) and the toolchain
// install (pnpm) are stubbed.
const SCRIPT = fileURLToPath(new URL("./refresh-runner.sh", import.meta.url));
const URL_ = "https://hc.test/check";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "refresh runner "));
  const origin = join(dir, "origin");
  await mkdir(join(origin, "scripts"), { recursive: true });
  await exe(join(origin, "scripts", "publish-data.sh"), 'exit "$PUBLISH_STATUS"');
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd: origin });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "origin");

  await mkdir(join(dir, "bin"));
  await exe(join(dir, "bin", "pnpm"), 'exit "${PNPM_STATUS:-0}"');
  // records the URL (curl's last argument); exits like curl does when the host can't be resolved
  await exe(join(dir, "bin", "curl"), 'for a; do :; done; echo "$a" >> "$PINGS"; exit "${CURL_STATUS:-0}"');
});
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

async function exe(path: string, body: string): Promise<void> {
  await writeFile(path, `#!/usr/bin/env bash\n${body}\n`);
  await chmod(path, 0o755);
}
/** One cycle whose publish step exits with `status`. */
function cycle(status: number, env: Record<string, string> = {}) {
  const r = spawnSync(SCRIPT, [], {
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: join(dir, "bin") + delimiter + process.env.PATH,
      TENNISARC_RUNNER_CLONE: join(dir, "app", "refresh"),
      TENNISARC_REPO_URL: join(dir, "origin"),
      TENNISARC_HEALTHCHECK_URL: URL_,
      PINGS: join(dir, "pings"),
      PUBLISH_STATUS: String(status),
      ...env,
    },
  });
  if (r.error) throw r.error;
  return r;
}
/** What each ping so far was: "ok", "log" (recorded, no alert) or "fail" (alerts at once). */
async function pings(): Promise<string[]> {
  if (!existsSync(join(dir, "pings"))) return [];
  const urls = (await readFile(join(dir, "pings"), "utf8")).trim().split("\n");
  return urls.map((u) => (u === URL_ ? "ok" : u.replace(`${URL_}/`, "")));
}

describe("refresh-runner.sh healthcheck ping", () => {
  it("pings success after a clean cycle", async () => {
    expect(cycle(0).status).toBe(0);
    expect(await pings()).toEqual(["ok"]);
  });

  it("only logs the first two failures in a row, and alerts from the third on", async () => {
    for (let i = 0; i < 4; i++) cycle(1);
    expect(await pings()).toEqual(["log", "log", "fail", "fail"]);
  });

  it("starts counting again after a clean cycle", async () => {
    for (const status of [1, 1, 0, 1, 1]) cycle(status);
    expect(await pings()).toEqual(["log", "log", "ok", "log", "log"]);
  });

  it("counts a failure whose ping could not be sent", async () => {
    cycle(1, { CURL_STATUS: "6" });
    cycle(1, { CURL_STATUS: "6" });
    cycle(1);
    expect(await pings()).toEqual(["log", "log", "fail"]);
  });

  it("treats an unreadable count as none, and recovers", async () => {
    cycle(0);
    await writeFile(join(dir, "app", "failure-streak"), "garbage\n");
    for (let i = 0; i < 3; i++) cycle(1);
    expect(await pings()).toEqual(["ok", "log", "log", "fail"]);
  });

  it("counts a cycle that dies before the publish step", async () => {
    const statuses = [1, 2, 3].map(() => cycle(0, { PNPM_STATUS: "7" }).status);
    expect(statuses).toEqual([7, 7, 7]);
    expect(await pings()).toEqual(["log", "log", "fail"]);
  });

  // A laptop waking without Wi-Fi does this many times in a row; it says nothing about the pipeline.
  it("neither pings nor counts a cycle that cannot reach GitHub", async () => {
    cycle(1);
    await rename(join(dir, "origin"), join(dir, "unreachable"));
    for (let i = 0; i < 3; i++) expect(cycle(0).status).not.toBe(0);
    await rename(join(dir, "unreachable"), join(dir, "origin"));
    cycle(1);
    expect(await pings()).toEqual(["log", "log"]);
  });

  it("exits with the publish status whether or not it alerts", () => {
    expect([1, 1, 143].map((s) => cycle(s).status)).toEqual([1, 1, 143]);
  });

  it("pings nothing when no check is configured", async () => {
    expect(cycle(1, { TENNISARC_HEALTHCHECK_URL: "" }).status).toBe(1);
    expect(await pings()).toEqual([]);
  });
});
