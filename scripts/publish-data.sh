#!/usr/bin/env bash
# Refresh tennis data from a residential IP and publish to the `data` branch.
# GitHub-hosted runners are Cloudflare-blocked, so run this locally (or via launchd/cron).
#
# Data layout (public/data/, all copied to the orphan `data` branch each run):
#   index.json                          — manifest of available slams (rebuilt by `pnpm reindex`)
#   slams/{year}/{tour}-{slam}.json     — one snapshot per slam (e.g. slams/2026/atp-roland-garros.json),
#                                         and one per tour event of the 1000 / 500 / 250 tiers
#                                         (slams/2026/atp-indian-wells.json, see step 2.5)
#
# Auto-persist: completed slams stay live with NO manual freeze. Each run carries forward the
# already-published `data` branch (step 1) and rebuilds the manifest from every snapshot on disk
# (step 4), so a major that finished in a past window survives later windows publishing other
# slams. The committed seed (public/data) and the published branch are both inputs; the branch is
# the superset. (You can still freeze a slam into the seed by committing its JSON to main, but you
# no longer have to.) Backfill past majors with: BACKFILL_YEARS=2024,2025 pnpm ingest
#
# Approach: a throwaway git worktree builds the clean data-only branch, so the main working tree is
# never corrupted by branch switching, and is restored to the committed seed on exit.
set -euo pipefail
cd "$(dirname "$0")/.."

REPO_ROOT="$(pwd)"
# HTTPS remote so the gh credential helper authenticates the push even under launchd, which has no
# SSH agent (run `gh auth setup-git` once). Override with TENNISARC_REMOTE for local testing.
REMOTE="${TENNISARC_REMOTE:-https://github.com/tsenoner/TennisArc.git}"

WORKTREE_DIR="$(mktemp -d /tmp/tapub-XXXXXX)"
PUB_DIR="$(mktemp -d /tmp/tapub-pub-XXXXXX)"
STAGING="$(mktemp -d /tmp/tapub-staging-XXXXXX)"
cleanup() {
  git worktree remove --force "$WORKTREE_DIR" 2>/dev/null || rm -rf "$WORKTREE_DIR"
  rm -rf "$PUB_DIR" "$STAGING"
  # The carry-forward overlay (step 1) drops untracked snapshots into public/data; remove them and
  # restore the committed seed so the main working tree is left exactly as we found it.
  git checkout -- public/data 2>/dev/null || true
  git clean -fdq -- public/data 2>/dev/null || true
}
trap cleanup EXIT

# 1. Carry forward previously-published slams so completed majors persist with no manual freeze.
#    FIRST learn whether a published `data` branch exists, independently of the fetch: this is the
#    difference between "first publish ever" (safe to create the branch from the seed) and "the
#    branch is live but we failed to read it" (must NOT force-push a seed-only tree over it and lose
#    branch-only slams). ls-remote --exit-code: rc 0 = ref exists, 2 = absent, other = unreachable.
REMOTE_HAS_DATA=0
rc=0; git ls-remote --exit-code --heads "$REMOTE" data >/dev/null 2>&1 || rc=$?
if   [ "$rc" = 0 ]; then REMOTE_HAS_DATA=1
elif [ "$rc" = 2 ]; then REMOTE_HAS_DATA=0
else echo "cannot reach the remote to check the data branch — aborting (no publish)" >&2; exit 1
fi

#    Then pull the branch and copy any per-slam snapshot it holds that we don't already have locally.
#    The existence check means the committed seed wins over the branch; the ingest (step 2) runs
#    afterwards and overwrites the slam it refreshes, so the precedence is ingest > seed > branch.
#    FETCH_HEAD is reused in step 9.
#    (Avoid `cp -n`: BSD/macOS cp exits non-zero when it skips, which would trip `set -e`.)
HAVE_PUBLISHED=0
if [ "$REMOTE_HAS_DATA" = 1 ] && git fetch "$REMOTE" data 2>/dev/null; then
  #  Extraction must succeed: an empty PUB_DIR would make count_snaps return 0 below, which
  #  silently disarms the shrink guard and lets a force-push wipe every branch-only slam.
  if ! git archive FETCH_HEAD | tar -x -C "$PUB_DIR"; then
    echo "could not extract the published data branch — refusing to publish (would risk data loss)" >&2
    exit 1
  fi
  HAVE_PUBLISHED=1
  shopt -s nullglob
  for f in "$PUB_DIR"/slams/[0-9]*/atp-*.json "$PUB_DIR"/slams/[0-9]*/wta-*.json; do
    dest="public/data/${f#"$PUB_DIR"/}"
    [ -e "$dest" ] && continue
    mkdir -p "${dest%/*}"
    cp "$f" "$dest"
  done
  shopt -u nullglob
fi

#    Guard the data-loss path: the branch exists but we couldn't fetch it → refuse to publish, since
#    a force-push now would overwrite slams we were unable to carry forward.
if [ "$REMOTE_HAS_DATA" = 1 ] && [ "$HAVE_PUBLISHED" = 0 ]; then
  echo "data branch exists but could not be fetched — refusing to publish (would risk data loss)" >&2
  exit 1
fi

# 2. Refresh the active slam (a fast no-op between tournaments — no browser launched). Runs AFTER
#    the carry-forward on purpose: ingest/index.ts reads the previous snapshot of the slam it is
#    refreshing (carryForward) to reuse already-resolved player countries and to keep the
#    sticky `suspended` flag alive across refreshes, and for the IN-PROGRESS slam that file only
#    ever exists because step 1 just restored it — the committed seed holds a slam only once it is
#    over. With the old ordering both passes were silently inert exactly when they mattered.
#    SKIP_INGEST=1 runs the rest of the pipeline without touching SofaScore — for datacenter
#    runners (CI), where SofaScore 403s but the Sackmann duration pass (step 3) still works.
#
#    A failed ingest does NOT abort the run. The rest of the pipeline — durations, reindex,
#    carry-forward publish — is independent of it and keeps the published branch alive and
#    self-healing, and the shrink guard in step 8 still refuses to publish a smaller tree. The
#    status is remembered and returned as this script's exit code, so the dead-man ping still
#    reports the failure; it just no longer takes the whole cycle down with it.
INGEST_STATUS=0
[ -n "${SKIP_INGEST:-}" ] || pnpm ingest || INGEST_STATUS=$?
[ "$INGEST_STATUS" = 0 ] || echo "ingest failed (status $INGEST_STATUS) — publishing carry-forward anyway" >&2

# 2.5 The tour's other events (ATP and WTA, 1000 / 500 / 250), built from the season result files
#     (ingest/tour.ts). Its own step, after the ingest and independent of it: no SofaScore, no browser.
#     Cheap on a 30-minute cadence: the files are cached under ingest/.cache/tour (git-ignored, so the
#     runner's reset leaves it alone) and asked for again only when the copy is hours old, so most runs
#     make no request; a finished event that has not changed is not rewritten, so the tree stays
#     byte-identical and step 9 still skips the push. It adds files and never removes or replaces one
#     it did not build, so the shrink guard in step 8 is untouched by it.
#     Non-fatal, and deliberately NOT part of this script's exit status: a results host that is down
#     delays a finished 250 by a cycle; it must never read as "the refresh is down". SKIP_TOUR=1 leaves
#     the step out, and the daily CI run (.github/workflows/durations.yml) sets it: only ONE runner
#     builds the tour events (this one, with its cache), so two copies of a season file of different
#     ages can never rewrite each other's snapshots. Everywhere else they are carried forward.
[ -n "${SKIP_TOUR:-}" ] || pnpm ingest:tour || echo "tour pass failed; publishing without it" >&2

# 3. Duration pass for the current year: prefer Jeff Sackmann's official on-court minutes over
#    SofaScore's periodN (which counts rain/curfew suspensions as play time) once his CSVs (or
#    their mirror, see ingest/sources.ts) catch up, days after a slam. Historical years are already
#    corrected in the seed. Non-fatal: if the CSV hosts are unreachable, publish fresh scores
#    anyway — durations self-heal next cycle.
THIS_YEAR="$(date -u +%Y)"
pnpm backfill-durations "$THIS_YEAR" || echo "duration pass failed; publishing without it" >&2

# 3.5 Qualifying pass for this year and the last (#1): the qualifying that fed each of their draws, from the
#     season files in ingest/sources.ts. The live ingest cannot carry it forward by itself (a scrape has
#     none), so it is written here, onto the snapshot of the tournament in play as well. Most runs make no
#     request: a season file is kept in ingest/.cache/qualifying (git-ignored) and asked for again at most
#     once a day, a failed request included. Last year is in it for the slams that only the data branch
#     holds: the last US Open is not in the seed until somebody commits it. Older years are in the seed.
#     Non-fatal, and not part of this script's exit status.
pnpm backfill-qualifying "$((THIS_YEAR - 1))" "$THIS_YEAR" || echo "qualifying pass failed; publishing without it" >&2

# 4. Rebuild the manifest from every per-slam snapshot now on disk (seed + active + carried).
pnpm reindex

# 4.5 Prove the rebuild actually happened: a snapshot on disk that index.json doesn't list is a
#     pipeline bug, not a publishable state (why, and the outage that motivated it: the header of
#     scripts/check-manifest.sh).
scripts/check-manifest.sh public/data

# 5. Snapshot the full data set before touching branches.
cp "$REPO_ROOT"/public/data/index.json "$STAGING/"
[ -d "$REPO_ROOT"/public/data/slams ] && cp -R "$REPO_ROOT"/public/data/slams "$STAGING/slams"

# 6. Set up a git identity if none is configured (needed for the commit under launchd/cron).
git config --get user.name  >/dev/null 2>&1 || git config user.name  "tennisarc-bot"
git config --get user.email >/dev/null 2>&1 || git config user.email "bot@users.noreply.github.com"

# 7. Build the data branch as a SINGLE orphan commit (the branch is just a file server for Vercel —
#    no history to preserve), then force-push only if its tree actually changed.
git branch -D data-pub >/dev/null 2>&1 || true
git worktree add --orphan -b data-pub "$WORKTREE_DIR" >/dev/null
(
  cd "$WORKTREE_DIR"
  cp -R "$STAGING"/. .
  # Tell Vercel never to build the data branch (it has no app) — prevents failing preview deploys.
  printf '%s\n' '{"git":{"deploymentEnabled":false}}' > vercel.json
  git add -A
  git commit -q -m "data: refresh $(date -u +%FT%TZ)"
)

# Count per-slam snapshots in a dir. Uses a nullglob array, NOT `ls`: under bash 3.2 (the macOS
# /usr/bin/env bash) an unmatched glob makes `ls` exit 1, which `pipefail` + `set -e` would turn into
# a whole-script abort on any single-tour / empty dir. `${#files[@]}` is safe under `set -u`.
count_snaps() {
  local d="$1"; local -a files
  shopt -s nullglob
  files=( "$d"/slams/[0-9]*/atp-*.json "$d"/slams/[0-9]*/wta-*.json )
  shopt -u nullglob
  echo "${#files[@]}"
}

# 8. Safety guard: never publish FEWER snapshots than are already live. With carry-forward the new
#    tree is always a superset; if it somehow shrank, a bug is afoot — abort rather than wipe data.
NEW_N="$(count_snaps "$WORKTREE_DIR")"
if [ "$HAVE_PUBLISHED" = 1 ]; then
  PUB_N="$(count_snaps "$PUB_DIR")"
  if [ "$NEW_N" -lt "$PUB_N" ]; then
    echo "refusing to publish: new tree has $NEW_N snapshots vs $PUB_N already live — aborting to avoid data loss" >&2
    exit 1
  fi
fi

# 9. Skip the push when the new tree is byte-identical to what's already published (a tree SHA
#    ignores commit date/message), else force-push the single commit.
if [ "$HAVE_PUBLISHED" = 1 ] && \
   [ "$(git -C "$WORKTREE_DIR" rev-parse 'HEAD^{tree}')" = "$(git rev-parse 'FETCH_HEAD^{tree}')" ]; then
  echo "data unchanged vs published branch; nothing to publish"
  exit "$INGEST_STATUS"
fi
# 9.5 Re-assert on the artifact itself: steps 5 and 7 rebuild the tree that ships, so the step-4.5
#     check on public/data does not cover what is about to be force-pushed.
scripts/check-manifest.sh "$WORKTREE_DIR"

git -C "$WORKTREE_DIR" push -f "$REMOTE" data-pub:data
echo "published data branch ($NEW_N snapshots)"
exit "$INGEST_STATUS"
