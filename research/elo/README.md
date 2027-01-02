# Elo research — reverse-engineering & reproducing TA's Elo + season-yElo

Two reproductions of Tennis Abstract's (TA) singles ratings, both validated against TA's **own published
boards** (the ground truth), so no from-scratch burn-in is needed:

1. **Full board** — replay board(T) + that window's Sackmann matches → board(T+1). With the **dense weekly**
   captures (below) this now reproduces TA to per-transition **median-of-medians 0.10 (ATP) / 0.04 (WTA)** —
   **271/332 (ATP) & 181/230 (WTA) transitions ≤1 Elo** (was 3.0/1.4 on monthly boards). `replay.ts`.
2. **Season yElo** — for each player, reset to 1500/n=0 and replay their current-year matches against
   opponents' **REAL** full-Elo at match time (only the target updates). yElo ratings reproduce to
   **median |Δ| ~5–8**, ~100% W/L-exact early-season. Full write-up: [`docs/yelo-reproduction.md`](../../docs/yelo-reproduction.md).
   `yelo-fit.ts`.

Method + findings: `docs/elo-investigation-findings.md` §0 (full board) and `docs/yelo-reproduction.md` (yElo).

## Run

`pnpm elo:scatter` needs two git-ignored data sets that it does not create. On a fresh checkout get them
first, in this order; without them the command stops at once and names what is missing:

```bash
npx tsx research/elo/fetch-wayback.ts              # 1. the dense Wayback captures → data/wayback/raw-full/ (network, ~144 MB)
npx tsx research/elo/calibrate.ts                  # 2. the ATP season files → ingest/.cache/elo/ (network). The WTA ones
                                                   #    can't be downloaded any more: restore a copy of the cache
```

```bash
pnpm elo:scatter                                   # parse → reproduce → serve the full DASHBOARD (localhost:5188)
pnpm elo:check-points                              # known-answer gate for the points engine (ATP 2019/2023)
npx tsx research/elo/fetch-wayback.ts              # (re)download every distinct Wayback capture (network)
npx tsx research/elo/replay.ts ATP --clean         # full-board update rule (per-transition residuals)
npx tsx research/elo/yelo-fit.ts ATP               # season-yElo reproduction (per board)
npx tsx research/elo/yelo-fit.ts ATP --board 20260112  # one yElo board, detailed W/L + Δ
```

The **dashboard** (`dashboard.html`, served by `serve.ts` because the dataset is a ~5 MB JSON sidecar, not
inlined) has three views, toggled top-left, with an ATP/WTA switch:

- **Elo / yElo** — a **stacked-bar accuracy timeline** over EVERY snapshot we have (all 333 ATP / 231 WTA
  full-board transitions; all 30/35 yElo boards). Each bar = that snapshot's |Δ|-bucket composition
  (green ≤2 / yellow ≤10 / orange ≤30 / red >30), with a median-|Δ| overlay line and recompute boundaries
  drawn muted. **Click a bar → the linked computed-vs-retrieved scatter** + the full stats line for that
  snapshot. (`dashboard-data.ts` → `dashboard-data.json`.)
- **Points** — computed best-N earned-points vs official year-end ranking, per season, top-30, as paired
  bars with colour-coded Δ. ATP 2009-2025 + WTA 2015-2025. (`../points/engine.ts --emit` → `points-data.json`.)

## Files

| File | Role |
|---|---|
| `calibrate.ts` | fit the shipped engine's entrant seeds against the live TA board (network). |
| `burnin.ts`, `reconstruct.ts` | compare the shipped engine with every archived board: per year, or one player match by match. |
| `wayback-fixture.ts` | build `../fixtures/ta-elo-historical.json` from the monthly captures. |
| `ta-elo.fixture.test.ts` | opt-in regression test of the shipped engine against a pinned TA board (`ELO_FIXTURE=1`). |
| `lib.ts` | loaders, name↔id join, window/inclusion helpers. `keepForElo` (drops only pure walkovers + sub-$50K ITF; **retirements/defaults COUNT**); `loadMatches` de-dups the WTA-125 feed; `roundRank` (process matches in PLAY order — Sackmann lists finals first); `playDate`/`estEnd` (draw-size-aware tournament timing). |
| `fetch-wayback.ts` | download every distinct-content Wayback capture of all 4 reports → `data/wayback/raw-full/`. |
| `parse-boards.ts` | parse full-Elo boards (monthly tarball + dense `raw-full`) → `boards.json`, deduped by `lastUpdate`. |
| `parse-yelo.ts` | parse season-yElo boards (`Rank\|Player\|Wins\|Losses\|yElo`) → `yelo-boards.json`. |
| `replay.ts` | full-board seeded mini-replay; validation of the update rule. |
| `yelo-fit.ts` | season-yElo reproduction (`--board`, `--pgrid`, `--cutfit`, `--scatter`, `--trace`). |
| `dashboard-data.ts` | emit `dashboard-data.json` — EVERY Elo/yElo snapshot with |Δ|-bucket counts + full pts (name-interned). |
| `dashboard.html` | the 3-view dashboard (stacked-bar timeline + linked scatter + points); fetches the JSON sidecars. |
| `serve.ts` | tiny static server for `dashboard.html` + the sidecars (5 MB → HTTP not file://); opens the browser. |

Generated (gitignored): `boards.json`, `yelo-boards.json`, `yelo-scatter-{ATP,WTA}.json`.

## Data dependencies

- **Dense captures:** `data/wayback/raw-full/` (gitignored, `fetch-wayback.ts`) — 412 ATP + 271 WTA full-Elo
  + 34 ATP + 36 WTA yElo distinct-content captures.
- **Monthly tarball:** `data/wayback/ta-elo-boards-2016-2026.tar.gz` (committed) → `data/wayback/raw/`.
- **Sackmann match CSVs:** `ingest/.cache/elo/` (gitignored; `ELO_CACHE_DIR` moves it). The shipped engine and
  this research read seasons through the same cache (`cachedSeasons` in `ingest/elo-rows.ts`): whichever of
  `pnpm backfill-elo` or `npx tsx research/elo/calibrate.ts` first needs a season the cache lacks fetches it
  and, once that season is over, keeps it. Only the ATP mirror still answers; the WTA files, and the ATP
  qualifying rows, exist nowhere but in a cache filled before July 2026 — see [`data/README.md`](../../data/README.md).

## Note

This tooling characterises TA's method; the **shipped** engine ([`ingest/historical-elo.ts`](../../ingest/historical-elo.ts) + `elo-rows.ts` + `elo-config.ts`)
is the from-scratch reconstruction. As of 2026-06-15 the key findings have been **transferred** to it:
**play-order replay** (matches sorted by round within an event), the full **scope** (no walkovers, no
sub-$50K ITF, no WTA-125 matches listed twice), and **era-gated retirements**
(`retEraStart` in the config, cutoff-keyed). The seeds were re-fit then, but no
longer match: see *Accuracy achieved* in [`docs/issue-25-findings.md`](../../docs/issue-25-findings.md). The
injury/absence dock + 50/50 surface blend are unchanged.
