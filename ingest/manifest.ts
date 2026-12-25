import { type AvailableSlam, type SlamStatus, type MatchStatus, type Snapshot, isInProgress, isPlayed } from "../src/model";
import { eventWindow } from "./config";

const decided = (status: MatchStatus): boolean => isPlayed(status) || status === "walkover";

/**
 * Classify a snapshot relative to `now`, anchored to the event's calendar window (not just the
 * final-match state). Past events are `complete` even if the final never got a result — so a future
 * data hole degrades to a `complete`-with-gap instead of masquerading as `live` and hijacking the
 * boot pick (issue #19). Within the window: `live` while a match is in play (or the draw is up but
 * not yet decided), `complete` once the final is decided. Before the window: `upcoming`. Unknown
 * slam (no window) falls back to the old final-decided-only test. `now` is injected so the function
 * stays pure and reindex can derive a deterministic clock from the files.
 */
export function slamStatus(snap: Snapshot, now: Date): SlamStatus {
  const matches = Object.values(snap.matches);
  const final = matches.find((m) => m.nextMatchId === null);
  const finalDecided = !!final && decided(final.status);
  const window = eventWindow(snap.tournament.slam, snap.tournament.year);
  if (!window) return finalDecided ? "complete" : "live";

  const ts = now.getTime();
  if (ts >= window.to) return "complete"; // event is in the past — never live, even with a hole
  if (ts < window.from) return "upcoming"; // event hasn't started yet
  // inside the window: genuinely in progress (a suspended match is paused mid-play, still in progress)
  if (matches.some((m) => isInProgress(m.status))) return "live";
  return finalDecided ? "complete" : "live";
}

/** Build the index.json entry describing a snapshot. `now` anchors the status to event recency. */
export function availableSlamOf(snap: Snapshot, now: Date): AvailableSlam {
  return {
    tour: snap.tour,
    year: snap.tournament.year,
    slam: snap.tournament.slam,
    name: snap.tournament.name,
    surface: snap.tournament.surface,
    status: slamStatus(snap, now),
    generatedAt: snap.generatedAt,
    drawSize: snap.tournament.drawSize,
  };
}
