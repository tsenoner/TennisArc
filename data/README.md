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

> **Back the cache up; don't delete it.** Both repos were taken down in July 2026. What can still be downloaded
> ([`ingest/sources.ts`](../ingest/sources.ts)): the men's seasons, Challengers and tour-level qualifying from
> TML (a different edition: ATP player codes, no Challenger qualifying), the women's seasons from TML (1990 on),
> and the women's older seasons, qualifying/ITF files and player file from a frozen mirror of Sackmann's repos
> (`Aneeshers/tennis-sackmann-archive`, which ends in June 2026). So the cached men's files, with Sackmann's ids
> and the Challenger qualifying rows, are the part that can't be had again. TML's terms forbid redistributing
> its files: the cache stays out of git and off the `data` branch.
>
> The live ingest adds to the cache (see [`docs/elo-methodology.md`](../docs/elo-methodology.md), "The
> tournament in play"): for the season of this year and the one before it writes `<file>.topup.csv` (later rows,
> beside a file it keeps), `<file>.replaced-<date>` (the copy a superset replaced) and `topup-state.json`. It
> never changes an older season. Two more small files are its memory between runs, and may be deleted at any
> time (the cost is one more replay, or a few requests asked again): `live-state.json` (which players a replay
> was already asked about, per tournament) and `unpublished.json` (lower-level files upstream answered 404
> for, asked again after a week). A file TML itself made is replaced by TML's newer copy; a file from
> Sackmann's repos never is. **The clone the 30-minute refresh runs in needs this cache too**: copy
> `ingest/.cache/elo` into it once. Without it the clone downloads a corpus of its own over a few runs, and
> rates the field from TML's edition of the men's history, not from the one the published ratings were built on.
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
serves for the seasons it lacks, and says which files came from upstream. A file in the cache is always the
one read and is never written over. A fetched season is kept once it is over, and only if it reads as a
season file; the one still being played is fetched again on every run, so that a half-season is never frozen.

The backfill recomputes a slam only when the corpus can vouch for it. Otherwise the slam keeps the ratings
it has, with a warning that says why:

- **The corpus has no rows for the slam** (the cache ends before it).
- **A hole before it.** The cached 2026 files were taken in early June 2026 and stop there, for both tours. A
  later season fetched on top of them leaves the second half of 2026 missing, and ratings computed across
  such a hole are wrong for everyone.
- **A season file missing, from the slam's year or an earlier one**: not in the cache on an offline run, a 404,
  a header without a column the parser needs, or a file of another edition than the seasons before it. The
  two editions name players differently (Sackmann by a number, the ATP mirror by the ATP's code), so a mirror
  season replayed after cached ones would make every player somebody new.

Filling a hole or a missing season is a decision about which edition of the data to trust, and is not made
for you.

License: Sackmann's data is CC BY-NC-SA 4.0; TA board content is © Tennis Abstract. Both are third-party —
we keep only the small factual fixture in-tree and re-fetch the bulk inputs from their owners' sources.
