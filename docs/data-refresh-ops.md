# Data refresh ops — the live 30-min SofaScore pull

> Operational runbook for the residential-IP data refresh: how it's wired, how it can wedge, and
> how to tell what's going on without guessing. Companion to the README "Refreshing data" section
> (the *why* — Cloudflare blocks datacenter IPs) and `scripts/refresh-runner.sh` / `scripts/publish-data.sh`
> (the *what*). This doc is the *where it runs and how to unstick it*.

## The chain

SofaScore's API 403s datacenter IPs (Cloudflare), so the refresh **cannot** run on GitHub-hosted
Actions or Vercel — it runs on a residential machine. Today that's the author's Mac via a launchd
agent; later it moves to an always-on Raspberry Pi via a systemd timer (`refresh-runner.sh` is
written for both).

```
launchd (com.tennisarc.refresh, every 1800s)
  └─ /bin/bash -lc 'exec "$HOME/Library/Application Support/TennisArc/run-refresh.sh"'   ← a SNAPSHOT copy
       └─ syncs the dedicated clone ~/Library/Application Support/TennisArc/refresh to origin/main
            └─ scripts/publish-data.sh   (carry-forward → ingest → durations → reindex → force-push)
                 └─ pnpm ingest → headless Chromium → SofaScore
                      └─ force-push the `data` branch  →  Vercel app reads it (when VITE_DATA_BASE_URL is set)
```

## Where it lives (Mac)

| Thing | Path / value |
| --- | --- |
| launchd label | `com.tennisarc.refresh` |
| plist | `~/Library/LaunchAgents/com.tennisarc.refresh.plist` |
| interval | `StartInterval = 1800` (30 min), `RunAtLoad = true` |
| **what launchd runs** | `~/Library/Application Support/TennisArc/run-refresh.sh` (a **snapshot**, NOT the repo file) |
| source of truth | `scripts/refresh-runner.sh` in this repo |
| dedicated clone | `~/Library/Application Support/TennisArc/refresh` |
| log | `~/Library/Logs/tennisarc-refresh.log` |

> **Gotcha — the runner is a snapshot.** launchd executes the copy under `~/Library/Application Support/`,
> not `scripts/refresh-runner.sh`. After editing the repo script you **must re-copy** it or the change
> never takes effect:
> ```bash
> cp scripts/refresh-runner.sh "$HOME/Library/Application Support/TennisArc/run-refresh.sh"
> ```
> (The clone *is* reset to `origin/main` each run, so `publish-data.sh` and the rest of the repo are
> always fresh — only the outer runner wrapper is a manual snapshot, on purpose: it must survive the
> clone being reset/cleaned.)

## The failure mode: one hung run wedges the whole schedule

**launchd (and systemd) never overlap two runs of the same job.** If a run is still alive when the
next interval fires, that tick is silently skipped. So a single stuck run blocks **every** future
tick until it's killed — nothing publishes, the `data` branch freezes, and there is no error: the
job just looks "running."

The way this kept happening: `pnpm ingest` launches headless Chromium, the first SofaScore navigation
hits its 60s `page.goto` timeout, and nobody closed the browser that had already started. A running
Chromium keeps the node process alive, so the run sat there indefinitely. `openContext()` in
`ingest/sofascore.ts` now closes the browser before it passes the error on, so such a cycle reports its
failure within a couple of minutes and still publishes the carry-forward; the guard below stays for
whatever else might hang.

### The guard (added after the 2026-06 incident)

`scripts/refresh-runner.sh` now runs `publish-data.sh` under a hard timeout
(`TENNISARC_TIMEOUT`, default **1200s / 20 min**). On timeout it **walks the PID tree** and
SIGTERM-then-SIGKILLs every descendant, so each cycle is self-clearing.

Why a tree-walk and not GNU `timeout`/`gtimeout` (which signal a process group)? The headless
`chrome-headless-shell` child **opens its own session** (it shows as state `Ss` in `ps`), so a
process-group kill misses it and leaks orphaned Chromium. The watchdog snapshots the full
descendant set *before* killing, so reparenting after the first kill can't strand a grandchild.
(`gtimeout` also isn't installed on the Mac, and this approach needs zero extra deps — it works
as-is on the Pi too.)

### The dead-man ping (added 2026-07-10)

The watchdog bounds a *single* stuck run, but a schedule that stops entirely (agent unloaded,
laptop asleep for days, repeated failures) is invisible unless someone looks. The runner therefore
reports each cycle to a [healthchecks.io](https://healthchecks.io) check when one is configured:
success pings the check URL, and failure depends on how many cycles in a row have failed:

- **the 1st and 2nd** ping `<url>/log`: recorded in the check's event list, no alert. A single failed
  cycle is nearly always the laptop's network dropping out, and the next tick heals it;
- **the 3rd and every later one** ping `<url>/fail`: alert at once, no grace-period wait.

The count lives in `~/Library/Application Support/TennisArc/failure-streak` and a clean cycle sets it
back to 0. Any failure counts once GitHub has answered, a failed `pnpm install` included. A cycle that
cannot reach GitHub at all sends no ping and is not counted: that is a laptop awake without a network.
Ping failures never fail the run.

So a Mac that is awake, online and broken is reported by the count, and the check's grace period is
only for a schedule that stopped altogether. healthchecks.io cannot tell that from a Mac that is
asleep, which is normal here, so the grace is long on purpose: 30 days.

Setup: create a check (schedule: every 30 min; grace 30 days, so a sleeping laptop does not alert),
pick where its alerts go (the GitHub integration opens a new issue per alert and never closes one, so
close it by hand once the refresh has recovered) and put its ping URL in **one** of:

- the file `~/Library/Application Support/TennisArc/healthcheck-url` (one line; preferred — the
  URL is semi-secret and must stay out of the repo), or
- the `TENNISARC_HEALTHCHECK_URL` env var in the launchd plist / systemd unit.

No URL configured → the runner behaves exactly as before. Remember the runner executes as a
**snapshot** — re-copy after changing `scripts/refresh-runner.sh` (see below).

What does and does not count as a failed cycle (`ingest/index.ts`): a cycle between tournaments is a no-op
and pings success, and so does a cycle inside an open window where the edition isn't up yet — either
SofaScore has no season for it at all, or the bracket skeleton is there unpopulated. The windows in
`ingest/config.ts` open days ahead of the draw release on purpose, so those cycles are the system
working (`drawGap`'s benign case, `ingest/draw-ready.ts`).

That grace has two ends, and either one closes it:

- **the bracket's own schedule** — the moment a round-1 slot's scheduled start has passed (or any
  match carries a result), an unpopulated draw is a regression and counts as a failed cycle. This is
  what stops a degraded mid-slam payload, which comes back with the results stripped and would otherwise look
  exactly like a pre-draw cycle, from hiding behind the benign path;
- **the calendar** — each slam's `drawBy` in `ingest/config.ts`, ~3 days after the latest start that
  slam has ever had. Past it the edition is overdue and a missing season or an empty bracket fails
  the ping even when the payload says nothing about itself at all. This is the half that makes an
  early `from` safe: without it, widening the lead-in would buy either false alarms every season or
  a blind spot exactly as wide.

A Cloudflare block, a dead network, or a uniqueTournament id that returns no seasons at all fails
the ping at any time — those are never benign. A failed ingest no longer aborts the rest of the run:
the duration pass, the reindex and the carry-forward publish do not depend on it and still happen
(the step-8 shrink guard still refuses to publish a smaller tree), and `publish-data.sh` returns the
ingest's status at the end so the ping still reports the failure. What is still NOT covered: a
window that never opens at all stays silent for its whole duration; a positive "a slam should have
published by now" assertion is issue #207.

## Runbook — is it healthy, and how to unstick it

```bash
# 1. Is the agent loaded? Is a run alive right now, and what was the last exit?
launchctl list com.tennisarc.refresh | grep -E '"PID"|LastExitStatus'
#   "PID" present  → a run is in progress (or wedged — cross-check the log mtime below)
#   no "PID" line  → idle, waiting for the next tick
#   LastExitStatus → 0 = clean; 143 = the watchdog SIGTERMed it (the usual self-clearing timeout);
#                    137 = SIGKILLed (it ignored SIGTERM through the 20s grace, or was killed by hand)

# 2. Is it actually making progress, or frozen? A healthy run touches the log every cycle.
ls -l  ~/Library/Logs/tennisarc-refresh.log     # mtime older than ~30 min while "PID" is set ⇒ wedged
tail -40 ~/Library/Logs/tennisarc-refresh.log    # last lines tell you which slam/step it reached

# 3. Suspected wedge — see the stuck process tree (publish-data.sh + node + chrome-headless-shell).
#    `ps -p "$RUN_PID"` alone shows only the runner; walk the descendants like the watchdog does.
RUN_PID=$(launchctl list com.tennisarc.refresh | sed -n 's/.*"PID" = \([0-9]*\).*/\1/p')
descendants() { echo "$1"; for c in $(pgrep -P "$1" 2>/dev/null); do descendants "$c"; done; }
ps -o pid,ppid,stat,etime,command -p "$(descendants "$RUN_PID" | paste -sd, -)"  # ELAPSED in days = stuck

# 4. Clear it. The watchdog should now prevent indefinite hangs, but to kill the whole tree by hand,
#    reuse the descendants walk from step 3 — `pkill -P` only hits DIRECT children and would strand
#    the chrome-headless-shell grandchildren (the very leak the watchdog tree-walks to avoid).
PIDS="$(descendants "$RUN_PID")"
kill -TERM ${=PIDS} 2>/dev/null                        # zsh: ${=PIDS} splits the list (see gotcha below)
sleep 20
kill -KILL ${=PIDS} 2>/dev/null                        # anything that ignored SIGTERM through the grace
#    Leftover git state self-heals: the next run does
#    `git reset --hard origin/main && git clean` in the clone and `git branch -D data-pub`.

# 5. Run immediately (don't wait up to 30 min) — also the way to recover after clearing a wedge:
launchctl kickstart -k "gui/$(id -u)/com.tennisarc.refresh"
```

> **Gotcha — killing under zsh.** The interactive shell here is **zsh**, which does **not** word-split
> an unquoted `$VAR`. So `kill -TERM $PIDS` (with `PIDS="111 222 333"`) fails with
> `illegal pid: 111 222 333` — the whole string is treated as one argument. Pass **literal** pids
> (`kill -TERM 111 222 333`), loop one-at-a-time, or split explicitly (`${=PIDS}` in zsh,
> `$PIDS` works only in bash). This is why an early kill attempt looked like a permissions/sandbox
> failure but wasn't.

## Worked example — the 2026-06 wedge

On **2026-06-26 ~15:17** a run launched Chromium, a SofaScore navigation hung, and the process tree
(bash → pnpm → node → 4× chrome-headless-shell, 12 procs) sat alive. Because launchd doesn't overlap
runs, **every 30-min tick for the next 3 days was skipped** — the log froze at 15:19 and the `data`
branch stayed at the 15:18 commit. Nothing errored; the job just showed a live PID with an old log.

Fix: killed the tree, added the watchdog timeout to `refresh-runner.sh`, re-copied the snapshot, and
kickstarted. The recovery run published live Wimbledon scores (ATP 25 / WTA 14 matches played, up
from 0) and force-pushed the `data` branch. Total downtime would have been unbounded without the
guard.

## The manifest guard — "the files are there but the tab is greyed out"

`index.json` (the manifest) is what the app's slam tabs read; the per-slam snapshots are only
reachable through it. `publish-data.sh` rebuilds it from every snapshot on disk (`pnpm reindex`,
step 4) and then **asserts** the two agree (`scripts/check-manifest.sh`, step 4.5 on `public/data`
and again at step 9.5 on the tree about to be pushed): a snapshot on disk that the manifest doesn't
list aborts the publish with
`manifest mismatch: on disk but not in the manifest: ATP/2026/wimbledon — did reindex run?`.
The comparison is by identity (`TOUR/year/slam`), not by count, so a stale manifest that happens to
be the right length is caught too — as is one that lists the same slam twice (a duplicate tab).

Why it exists: from June to September 2026 `pnpm reindex` exited 0 in this clone **without doing
anything**. Its CLI main-guard compared `import.meta.url` (which percent-encodes spaces —
`Application%20Support`) with `process.argv[1]` (raw), so under
`~/Library/Application Support/TennisArc/refresh` it never matched. The carry-forward kept every
snapshot, but the manifest reverted to the committed seed's the first refresh after each slam's
window closed — Wimbledon 2026 vanished from the tabs on 2026-07-14 while both its files sat intact on
the `data` branch. The guard is now `isMain()` in `ingest/main-guard.ts`, which compares real
filesystem paths instead of URL strings; entry scripts call `runMain(import.meta.url, main)` from
the same module, which also gives every script one error path (message to stderr, `process.exitCode
= 1` — never `process.exit()`, which can truncate that message on its way into the launchd log). `ingest/main-guard.test.ts` covers the percent-encoding directly and fails the build if any
source file reintroduces the old string comparison; `ingest/reindex-cli.test.ts` runs the real
`reindex` CLI with `argv[1]` pointing through a path containing a space.

If the assertion ever fires: run `pnpm reindex` by hand in the clone and check its output lists every
`slams/{year}/*.json`; if it prints nothing, the entry guard is broken again. The message names the
offending file path, so a snapshot whose contents disagree with its filename (it shows up as both
missing and extra) can be found and renamed.

**Unwedging a refresh during a slam.** The assertion is fatal, and it runs before anything is
published — so a single malformed snapshot carried forward from the `data` branch would otherwise
abort every 30-minute tick and freeze live scores. To ship scores while you fix the snapshot:

```sh
ALLOW_MANIFEST_MISMATCH=1 scripts/publish-data.sh
```

That publishes despite the mismatch, still logging it. It is a stopgap, not a setting — a manifest
that omits a snapshot is a hidden tab, which is the outage this guard exists to prevent. A missing
`index.json` stays fatal regardless, since a tree with no manifest is never publishable.

## Live scores (Flashscore) — not part of this chain

Score/status freshness for the in-play slam does **not** go through the Mac refresh chain above.
A stateless Vercel Node function, `api/live.ts`, fetches Flashscore's global livescore feed
(`https://global.flashscore.ninja/2/x/feed/f_2_0_3_en_1`, header `x-fsign: SW9D1eZo`), parses it
(`api/_flashscore.ts` → `parseLiveFeed`) down to the requested slam's main-draw singles, and
returns `{ matches }` with `Cache-Control: s-maxage=10, stale-while-revalidate=10`. The client
(`src/live.ts` + `src/controllers/data.ts`) polls `/api/live` every ~15s while viewing a LIVE slam, joins
records to the snapshot on the pair of players (`joinLive`: each Flashscore short name is graded
against every player of the draw by `flashNameMatch` and stands for the players at its best grade,
and a record lands on the one match whose two players answer to its two names — never a match in
play on one the snapshot has already decided), and overlays live/finished status + score + winner onto the
immutable snapshot at render time — the snapshot itself is never mutated.

When Flashscore gives no scores (an HTTP error, no answer within 4 s, or something that is not a feed)
the function still answers 200, with `{ matches: [], upstream: <status | "error"> }`, and logs
`flashscore <feed>: <why>` to Vercel's function log. The page then keeps the snapshot's scores and, from
the third miss in a row, says "Live scores are unavailable". **`upstream: 401` means the `x-fsign` token
has rotated**: replace `X_FSIGN` in `api/_flashscore.ts`.

A record that is in play or over and finds no match is **not** dropped silently: the page logs one
`[live] N feed match(es) found no match in the <draw> draw (M in play): <home> – <away> [reason]`
warning to the browser console each time the set of misses changes. `no-pairing` is routine for a
few minutes (the feed is ahead of the 30-minute snapshot, so the next round is not paired yet);
`unknown-player` means a name the join cannot read, and `ambiguous` means namesakes the opponent
did not settle — both leave that match on its snapshot score and are worth an issue.

That means the Mac (and everything above in this doc) supplies **structure only** — draw shape,
new matches, durations, seeds/ELO — not live scores. If the Mac's refresh is wedged (see the
failure mode above), live scores keep updating on their own ~25-30s cadence unaffected; only
structural changes (a new round's matches appearing, final durations) wait for the next healthy
Mac cycle.

> **Gotcha — ESM needs explicit `.js` extensions.** `package.json` is `"type": "module"`, so
> Vercel transpiles `api/live.ts` to ESM **without bundling** — Node's ESM loader requires explicit
> `.js` extensions on relative imports (it won't infer `.ts` source resolves to `.js` output).
> Omitting one crashes the function at cold start with `ERR_MODULE_NOT_FOUND`, invisible in local
> dev and tests. `tsconfig.api.json` type-checks `api/` by Node's own resolution rules, so
> `pnpm build` and `pnpm typecheck` fail on such an import.

## Does it show on the site?

Publishing to the `data` branch only reaches https://tennisarc.vercel.app if the Vercel env var
**`VITE_DATA_BASE_URL`** points at the branch
(`https://raw.githubusercontent.com/tsenoner/TennisArc/data`). If it's unset, the deployed app falls
back to the committed seed in `public/data/` and live updates won't appear no matter how healthy the
refresh is. Check with `vercel env ls` (or the Vercel dashboard) if fresh data isn't showing.
