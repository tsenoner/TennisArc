# `data/` — durable inputs for the Elo engine

This directory holds the **reproducible reference data** behind the historical Elo work (issue #25). Two
classes of input feed the engine; this records where each lives and how to regenerate it.

## 1. Tennis Abstract archived boards (Wayback) — **committed here**

`wayback/ta-elo-boards-2016-2026.tar.gz` — every distinct **monthly** capture of TA's published Elo board
pages (`tennisabstract.com/reports/{atp,wta}_elo_ratings.html`) from the Internet Archive, ~120 per tour
back to **Feb 2016** (none predate it). 175 captures, ~3.7 MB. Committed because the Wayback Machine is not
a guaranteed-permanent source and these underpin the historical validation.

Derived, committed artifact: **`research/fixtures/ta-elo-historical.json`** — the top-40 `(name, overall)`
per board "Last update" date, extracted from those captures (factual rating data).

Regenerate / refresh:
```bash
mkdir -p data/wayback/raw && tar -xzf data/wayback/ta-elo-boards-2016-2026.tar.gz -C data/wayback/raw  # unpack (raw/ is gitignored)
npx tsx research/elo/wayback-fixture.ts            # rebuild research/fixtures/ta-elo-historical.json from raw/
npx tsx research/elo/wayback-fixture.ts --fetch    # re-download every monthly capture from Wayback first (network)
npx tsx research/elo/burnin.ts             # validate the production engine against the fixture (per-year offset)
npx tsx research/elo/reconstruct.ts ATP "Novak Djokovic"   # month-by-month per-player reconstruction
```

## 2. Jeff Sackmann match CSVs — **not vendored, and not all replaceable**

The engine is built from `JeffSackmann/tennis_atp` + `tennis_wta` yearly match CSVs (main draw 1968+,
`*_qual_chall_*` / `*_qual_itf_*` 2008+/2011+), ~217 MB, cached under `ingest/.cache/elo/` (gitignored).

> **Back the cache up; don't delete it.** Both repos went 404 in July 2026. ATP seasons now come from the TML
> mirror ([`ingest/sources.ts`](../ingest/sources.ts)), which is a different edition: it has no separate
> qualifying rows. WTA has no mirror, so the cached WTA files can't be downloaded again.
>
> `pnpm backfill-elo` replays this cache, and asks upstream only for a season the cache lacks
> (`cachedSeasons` in [`ingest/elo-rows.ts`](../ingest/elo-rows.ts); `ELO_CACHE_DIR` moves the cache,
> `ELO_OFFLINE=1` forbids the network). With the cache in place a rerun reproduces every published rating;
> **without it, the run would build ATP from the mirror and rewrite 68 published slams by up to 265 points,
> and refuse WTA outright.** So check first: `pnpm backfill-elo --dry-run` reports what would change and
> writes nothing, and every run prints a fingerprint of the files it replayed.
>
> A snapshot the backfill has recomputed says so in `tournament.eloMeta` (`replay`, as of the slam's start).
> One whose ratings are already the replay's but that lacks the stamp is rewritten for the stamp alone, and
> the run counts those apart from the snapshots whose ratings move.

Either `pnpm backfill-elo` or `npx tsx research/elo/calibrate.ts` fills the cache with whatever upstream still
serves for the seasons it lacks. A season is kept once it is over; the one still being played is fetched
again on every run, so that a half-season is never frozen.

The cached 2026 files were taken in early June 2026 and stop there, for both tours. A later season fetched on
top of them leaves the second half of 2026 missing, and ratings computed across such a hole are wrong for
everyone. The backfill finds the hole and leaves the ratings of any slam after it as they are, with a warning
that names it; filling the hole is a decision about which edition of the data to trust, and is not made for you.

License: Sackmann's data is CC BY-NC-SA 4.0; TA board content is © Tennis Abstract. Both are third-party —
we keep only the small factual fixture in-tree and re-fetch the bulk inputs from their owners' sources.
