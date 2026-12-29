#!/usr/bin/env bash
# TennisArc data-refresh runner: keeps a DEDICATED clone in sync with origin/main and runs the
# publish pipeline from there, so the cron never depends on — or interferes with — a dev checkout
# (no clobbered uncommitted work, no stale script after a merge, no manual `git pull`).
#
# Install (Mac launchd or Pi systemd): copy this file OUTSIDE the clone (it must survive resets,
# e.g. ~/Library/Application Support/TennisArc/run-refresh.sh) and point the agent at it. The copy
# is a snapshot — re-copy if this file changes. launchd/systemd never overlap runs of one job, so
# no locking is needed. First run bootstraps the clone by itself.
set -euo pipefail

CLONE="${TENNISARC_RUNNER_CLONE:-$HOME/Library/Application Support/TennisArc/refresh}"
REPO_URL="${TENNISARC_REPO_URL:-https://github.com/tsenoner/TennisArc.git}"

if [ ! -d "$CLONE/.git" ]; then
  mkdir -p "$(dirname "$CLONE")"
  git clone "$REPO_URL" "$CLONE"
fi
cd "$CLONE"

# Run exactly what's on origin/main: discard local drift and leftovers from a killed run
# (clean skips gitignored files, so node_modules stays put).
git fetch origin main

# Dead-man ping (optional). A wedged or dying schedule is invisible from the outside — the data
# branch just quietly stops moving (it once froze for 3 days). If a healthchecks.io-style URL is
# configured, report each cycle: success pings the bare URL; a failure pings <url>/log, which records
# it without alerting, until ALERT_AFTER cycles in a row have failed, and <url>/fail from then on,
# which alerts at once. One failed cycle is nearly always the laptop's network dropping out, and the
# next tick heals it.
# Armed only here, once GitHub has answered: from now on every way out is reported, a failed install
# included, while a laptop that woke up without a network (often many ticks in a row) counts for nothing.
# The URL is semi-secret (anyone holding it can silence the alarm), so it lives OUTSIDE the repo: env
# var wins, else a one-line file next to the runner's clone. Ping problems never fail the run itself.
ALERT_AFTER=3
STATUS=1   # until publish-data.sh has said otherwise, leaving early is a failure
report() {
  local streak=0 ping url file
  file="$(dirname "$CLONE")/failure-streak"        # outside the clone: it must survive the reset below
  if [ "$STATUS" -ne 0 ]; then
    streak="$(cat "$file" 2>/dev/null || true)"
    [[ "$streak" =~ ^[0-9]+$ ]] || streak=0        # missing or damaged: start counting afresh
    streak=$((10#$streak + 1))
  fi
  echo "$streak" > "$file" || true

  url="${TENNISARC_HEALTHCHECK_URL:-}"
  file="$(dirname "$CLONE")/healthcheck-url"
  if [ -z "$url" ] && [ -f "$file" ]; then url="$(head -n1 "$file" | tr -d '[:space:]')"; fi
  [ -n "$url" ] || return 0
  if   [ "$streak" -eq 0 ];              then ping="$url"
  elif [ "$streak" -lt "$ALERT_AFTER" ]; then ping="$url/log"
  else                                        ping="$url/fail"
  fi
  curl -fsS -m 10 --retry 3 "$ping" >/dev/null || true
}
trap report EXIT

git reset --hard origin/main
git clean -fdq

# Idempotent and fast when nothing changed; a real failure aborts the cycle and the next tick
# retries — better than scraping with a half-installed toolchain.
pnpm install --frozen-lockfile
pnpm exec playwright install chromium

# Run publish-data.sh under a hard timeout so a hung headless browser can't wedge the schedule.
# launchd/systemd never overlap runs of one job, so a single stuck run blocks EVERY later tick
# until it's killed by hand — which is exactly what bit us: a Playwright navigation hung for days
# and silently swallowed every 30-min cycle. A timeout makes each cycle self-clearing. We walk the
# PID tree rather than signal a process group, because the headless-Chromium child opens its own
# session (ps state "Ss"), so a group-kill — what GNU `timeout`/`gtimeout` do — would miss it.
TENNISARC_TIMEOUT="${TENNISARC_TIMEOUT:-1200}"   # seconds; override via env if a real run needs longer

descendants() {                 # print a PID and all its descendants — snapshot the whole tree
  local pid=$1 child            # BEFORE killing, so reparenting after the first kill can't strand a
  echo "$pid"                   # grandchild (the orphaned chrome-headless-shell processes we saw).
  for child in $(pgrep -P "$pid" 2>/dev/null); do descendants "$child"; done
}

scripts/publish-data.sh &
JOB=$!
# Watchdog. The timer lives in the `if` CONDITION so the normal-completion path can cancel it by
# killing this subshell's `sleep` child (below) and cleanly skip the kill. Once we DO start killing,
# `sleep 20 || true` keeps the escalation going even if that grace sleep is interrupted, so the
# SIGKILL backstop always fires for anything that ignored or outlived the SIGTERM.
( if sleep "$TENNISARC_TIMEOUT" && kill -0 "$JOB" 2>/dev/null; then
    echo "refresh-runner: publish-data.sh exceeded ${TENNISARC_TIMEOUT}s — killing the run" >&2
    PIDS="$(descendants "$JOB")"
    kill -TERM $PIDS 2>/dev/null || true   # SIGTERM first so publish-data.sh's EXIT trap can clean up
    sleep 20 || true
    kill -KILL $PIDS 2>/dev/null || true   # backstop: reap anything that ignored/outlived SIGTERM
  fi
) &
WATCHDOG=$!

# (in an `if`, so `set -e` can't bail before we reap the watchdog)
if wait "$JOB"; then STATUS=0; else STATUS=$?; fi
# Cancel the timer by killing ONLY the watchdog's `sleep` child — never the subshell itself, or we'd
# abort an in-flight TERM→KILL escalation and strand the very orphans it was reaping. If the watchdog
# already fired, this just shortens its grace; the `wait` then lets its SIGKILL pass run to the end
# before we exit (so launchd can't reap a half-finished kill).
pkill -P "$WATCHDOG" 2>/dev/null || true
wait "$WATCHDOG" 2>/dev/null || true

exit "$STATUS"
