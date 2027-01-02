# TennisArc

A live **radial bracket** web app for tennis Grand Slams (ATP + WTA singles) — a zoomable sunburst of the draw, coloured by cumulative time on court, with seed projections, a time-on-court leaderboard, and tap-to-open match detail that deep-links to SofaScore.

Built with **Vite + TypeScript (vanilla DOM)**; data ingested from SofaScore via headless Chromium. **Live: https://tennisarc.vercel.app**

## Develop

```bash
pnpm install
pnpm dev          # http://localhost:5173  (serves the committed /data seed)
pnpm test         # vitest (TZ=UTC pinned)
pnpm e2e          # the built app in Chromium + WebKit (see e2e/README.md)
pnpm typecheck    # tsc --noEmit
pnpm build        # tsc --noEmit && vite build → dist/
pnpm preview      # serve dist/
```

The app reads the committed seed under `public/data/` — `index.json` (manifest) plus one snapshot per slam at `slams/{year}/{tour}-{slam}.json` — and refetches it while a slam is in play: the snapshot every 90 s, live scores every 15 s, and the open match's points every 8 s.

Two leftovers from the app's offline-first past must stay. `public/sw.js` unregisters the old service worker, and without it installed clients keep their cached shell forever. The first rewrite in `vercel.json` maps the old flat data paths (`/data/{tour}-{year}-{slam}.json`) onto today's layout.

## Data ingestion

```bash
pnpm ingest       # headless Chromium → SofaScore → public/data/slams/{year}/{tour}-{slam}.json
pnpm reindex      # rebuild public/data/index.json from the snapshots on disk (no network)
```

`ingest/` only fetches while a Slam is actually in progress (`activeSlam()` in `ingest/config.ts` — the slam whose active window `[from, to)` contains now). Between tournaments the bracket is frozen, so the ingest exits immediately *before* launching a browser and pushes nothing; the `data` branch keeps the last Slam's final state. When a window is open it pulls the SofaScore `cuptrees` bracket + per-match detail/stats from a Cloudflare-cleared browser context, normalizes to the `Snapshot` model (`src/model.ts`), and writes static JSON. It auto-switches to the next Slam when that slam's draw is released (no edit needed), and keeps the previous one until the new full draw is available. The windows are month-day templates applied to whichever season `now` is in and the SofaScore ids are season-stable, so `config.ts` carries no year and needs no annual bump. A window opens days before the draw exists upstream, so each slam also carries a `drawBy` date: until then a missing season or an unpopulated bracket is the expected lead-in and the cycle is a green no-op; past it the edition is overdue and the run fails. Force a slam regardless of the window with `SLAM=wimbledon pnpm ingest` — that re-ingests the *current* season's edition; use `BACKFILL_YEARS=` for a past one.

Backfill past editions with `BACKFILL_YEARS=2024,2025 pnpm ingest` (add `BACKFILL_SLAMS=wimbledon` to restrict the slams).

Historical Elo is **recomputed** from Jeff Sackmann's full match history and frozen at each slam's start (so a 2016 draw shows 2016 Elo, not today's) via `pnpm backfill-elo` — a surface-aware engine calibrated to reproduce [Tennis Abstract's published board](https://tennisabstract.com/reports/atp_elo_ratings.html). It replays a local cache of the season files, which is the only complete copy: read [`data/README.md`](data/README.md) before running it without that cache, and use `pnpm backfill-elo --dry-run` to see what a run would change. The slam in progress is rated by the same engine: replayed once a day until its first match, with the newest results topped up from TML, then frozen for the tournament, and never blanked by a failed run (`freezeElo` in [`ingest/elo.ts`](ingest/elo.ts), [`ingest/elo-live.ts`](ingest/elo-live.ts); Tennis Abstract's board is no longer read unless the replay can't be used). A snapshot says what it carries, and from what day, in `tournament.eloMeta`. Re-fit the entrant seed against the live board with `npx tsx research/elo/calibrate.ts`. The shipped engine approximates TA's unpublished code; replaying TA's own archived boards reproduces them almost exactly. **The canonical summary of all the Elo / yElo / ranking-points / W-L reverse-engineering findings (issue #25) is [`docs/issue-25-findings.md`](docs/issue-25-findings.md)** (the other Elo docs are its working logs).

After any backfill, run `pnpm backfill-durations` (optionally with years: `pnpm backfill-durations 2024 2025`). It re-sources every snapshot's match durations from the Sackmann-schema match CSVs (from TML for both tours — the women's from 1990 on, a frozen mirror of Sackmann's repos before that; provider routing lives in `ingest/sources.ts`) and sanity-bounds the rest — SofaScore's historical `time.periodN` is missing before mid-2014, has whole-event holes, and counts rain/curfew suspensions as play time (`ingest/durations.ts` documents the merge policy). Where the CSVs have a hole (Roland Garros 2022/2024/2025, ATP 2015 Wimbledon + US Open, WTA 2015), plausible SofaScore values are kept.

`pnpm backfill-qualifying` (optionally with years) writes the qualifying competition into each snapshot as `qualifying` (#1): the men's from TennisMyLife's `atp_quali` season files (2007 on), the women's from the frozen mirror of Sackmann's `qual_itf` files (to spring 2026). One file per tour-year is fetched and kept in `ingest/.cache/qualifying`; the raw files are never committed or published, only the results derived from them (`ingest/qualifying.ts`). The live ingest carries a draw's `qualifying` forward from the snapshot it replaces.

Known coverage gaps in the committed history: Wimbledon 2020 (cancelled), WTA before 2015 (no usable SofaScore draws), and the **2011 ATP US Open is omitted entirely** — SofaScore's `cuptrees` for that edition is missing a main-draw match, so the full draw can't be assembled and `index.json` simply doesn't list it.

### Refreshing data

SofaScore's API blocks datacenter IPs (Cloudflare 403), so **GitHub-hosted Actions cannot ingest**. They run the part that needs no SofaScore access: `.github/workflows/durations.yml` re-sources match durations once a day.

To refresh from a residential connection (your machine), run:

```bash
scripts/publish-data.sh   # pnpm ingest → force-push the `data` branch (index.json + slams/ tree)
```

Schedule it via `launchd`/`cron` while your machine is online. The deployed app reads the `data` branch when `VITE_DATA_BASE_URL` is set, and always falls back to the committed same-origin seed in `public/data/`.

The live scheduler setup (launchd label, snapshot path, logs), its failure modes — a hung Playwright run wedges the whole schedule because launchd never overlaps runs — and a step-by-step "is it healthy / how to unstick it" runbook are in [`docs/data-refresh-ops.md`](docs/data-refresh-ops.md). `scripts/refresh-runner.sh` wraps the publish under a watchdog timeout so a stuck browser can no longer block every future tick.

## Deploy (Vercel)

Vercel (Vite preset, output `dist/`) deploys every push: `main` to production, any other branch to a preview URL. `api/` holds two functions, [`live`](api/live.ts) (scores of every match in play) and [`pbp`](api/pbp.ts) (the points of one match). Vercel runs them unbundled, so their relative imports need a `.js` extension.

Production sets `VITE_DATA_BASE_URL=https://raw.githubusercontent.com/tsenoner/TennisArc/data`, which makes the app read the `data` branch (see "Refreshing data"). Previews and local builds don't, so they show the older seed in `public/data/`.

> **Deploy/data gotchas** (routing 404s on hard reload, why probing `tennisarc.vercel.app/data/` shows stale data) are logged in [`docs/findings.md`](docs/findings.md). Add an entry there when a non-obvious cause costs you time.

## Architecture

| Folder | What it does |
| --- | --- |
| [`src/`](src/) | The app. `api.ts` fetches a snapshot (`model.ts`), `derive/` computes everything shown from it, `render/` turns that into SVG and HTML strings, `view.ts` assembles the page, and `controllers/` handle data loading, navigation, hover and menus. `app.ts` connects them. |
| [`api/`](api/) | The two Vercel functions that read live scores from Flashscore. |
| [`ingest/`](ingest/) | The data pipeline: SofaScore draws, durations, birthdates and Elo → `public/data/`. |
| [`scripts/`](scripts/) | Publishing: runs the pipeline and pushes the result to the `data` branch. |
| [`research/`](research/) | Offline tools behind the Elo and ranking-points models. Nothing that ships imports them. |

Design docs from earlier work are in `docs/superpowers/`; the original research is in [`docs/research-2026-06.md`](docs/research-2026-06.md).

## Data source & licence

Live draws and scores are reverse-engineered from SofaScore's public endpoints for personal, non-commercial use; the app only links out to SofaScore (it does not re-host their UI). Sub-minute live score/status freshness for the in-play slam is additionally sourced from Flashscore's public live-score feed, fetched by a stateless Vercel function and overlaid on the SofaScore-derived snapshot client-side (personal, non-commercial gap-fill use, not a bulk mirror — see [`docs/data-refresh-ops.md`](docs/data-refresh-ops.md)). Historical match durations, ELO ratings, and player birthdates come from [Jeff Sackmann / Tennis Abstract](https://www.tennisabstract.com/)'s [tennis_atp](https://github.com/JeffSackmann/tennis_atp) and [tennis_wta](https://github.com/JeffSackmann/tennis_wta) datasets, licensed [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) — the derived JSON published on the `data` branch therefore carries the same licence. Since Sackmann's ATP/WTA repos went 404 in mid-2026, ATP player + match data is read from the Sackmann-schema [TML mirror](https://stats.tennismylife.org) (`stats.tennismylife.org`, no explicit reuse licence — de-minimis non-commercial factual use only); WTA has no mirror and its birthdates degrade to null until `tennis_wta` returns (per-tour routing in `ingest/sources.ts`). Not affiliated with SofaScore, Flashscore, Tennis Abstract, TML, the ATP, WTA, or any tournament.
