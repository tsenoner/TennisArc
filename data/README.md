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
> For the same reason don't re-run `pnpm backfill-elo` for past years without checking the diff: it reads
> today's upstream, not this cache.

`npx tsx research/elo/calibrate.ts` fills the cache with whatever upstream still serves, then fits the seeds.

License: Sackmann's data is CC BY-NC-SA 4.0; TA board content is © Tennis Abstract. Both are third-party —
we keep only the small factual fixture in-tree and re-fetch the bulk inputs from their owners' sources.
