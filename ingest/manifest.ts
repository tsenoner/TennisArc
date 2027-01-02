import { type AvailableSlam, type Match, type SlamStatus, type MatchStatus, type Snapshot, isInProgress, isPlayed, winnerId } from "../src/model";
import { eventWindow } from "./config";

const decided = (status: MatchStatus): boolean => isPlayed(status) || status === "walkover";
const finalOf = (snap: Snapshot): Match | undefined => Object.values(snap.matches).find((m) => m.nextMatchId === null);
const DAY = 86_400_000;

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
  const final = finalOf(snap);
  const finalDecided = !!final && decided(final.status);
  const window = eventWindow(snap.tournament.slam, snap.tournament.year) ?? datedWindow(snap);
  if (!window) return finalDecided ? "complete" : "live";

  const ts = now.getTime();
  if (ts >= window.to) return "complete"; // event is in the past — never live, even with a hole
  if (ts < window.from) return "upcoming"; // event hasn't started yet
  // inside the window: genuinely in progress (a suspended match is paused mid-play, still in progress)
  if (matches.some((m) => isInProgress(m.status))) return "live";
  return finalDecided ? "complete" : "live";
}

/** The window `[from, to)` of an event that is not in the slam table: its own first and last day of play,
 *  opened three days early (the draw is out before the first ball) and closed two days after the last day
 *  ends, as the slam windows are. */
function datedWindow(snap: Snapshot): { from: number; to: number } | null {
  const from = Date.parse(`${snap.tournament.start}T00:00:00Z`), to = Date.parse(`${snap.tournament.end}T00:00:00Z`);
  return Number.isFinite(from) && Number.isFinite(to) ? { from: from - 3 * DAY, to: to + 3 * DAY } : null;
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
    ...optional(snap),
  };
}

/** The fields a manifest entry carries only when the snapshot has them, so an entry for a Grand Slam
 *  written before the other tiers existed is byte-identical to what it was. */
function optional(snap: Snapshot): Pick<AvailableSlam, "tier" | "start" | "end" | "champion"> {
  const { tier, start, end } = snap.tournament;
  const final = finalOf(snap);
  const won = final ? winnerId(final) : null; // the player's id: `winner` itself is only the side, "p1" or "p2"
  const champion = won ? snap.players[won]?.name : undefined;
  return { ...(tier && { tier }), ...(start && { start }), ...(end && { end }), ...(champion && { champion }) };
}
