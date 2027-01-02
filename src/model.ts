export type Tour = "ATP" | "WTA";
export const otherTour = (t: Tour): Tour => (t === "ATP" ? "WTA" : "ATP");
export type EntryType = "Q" | "WC" | "LL" | "PR" | "SE" | "ALT" | null;
/** How an unseeded player got into the draw, in words: the codes are draw-sheet shorthand a newcomer can't read. */
export const ENTRY_WORDS: Record<NonNullable<EntryType>, string> = {
  Q: "qualifier", WC: "wild card", LL: "lucky loser", PR: "protected ranking", SE: "special exempt", ALT: "alternate",
};
/** A `bye` is a first-round slot with one player and nobody to play: a small draw sits on the sheet of the
 *  next power of two (28 players on a sheet of 32), and the seeds with no opponent go through unplayed. It
 *  is decided (its `winner` is the player it holds) but nothing happened: no score, no time, no loser. */
export type MatchStatus =
  | "notstarted" | "scheduled" | "live" | "suspended" | "finished" | "retired" | "walkover" | "bye";

/** The in-progress statuses: a match being played, or one paused mid-play (rain/bad light/curfew).
 *  Both accrue provisional time and read as "in progress" to the time leaderboard and the slam-status
 *  classifier — the single source of truth so a future in-progress status lands in one place. (The arc
 *  layer keeps `live` and `suspended` separate on purpose: they get distinct visual tiers.) */
export const isInProgress = (status: MatchStatus): boolean =>
  status === "live" || status === "suspended";

/** The not-yet-played statuses: a match with a known slot ("scheduled") or one still fed by
 *  placeholders ("notstarted"). The single source of truth for the WRITE side of order-of-play —
 *  normalize's coarse-stamp gate. The display allowlist is showsScheduledSlot, which is wider. */
export const isUpcoming = (status: MatchStatus): boolean =>
  status === "scheduled" || status === "notstarted";

/** The statuses with a result and court time: played out, or stopped by a retirement after some play. A bye
 *  is neither played, nor in progress, nor upcoming: all three helpers say no to it. */
export const isPlayed = (status: MatchStatus): boolean => status === "finished" || status === "retired";

/** A slot that is no match: one player, nobody to play (see MatchStatus). Everything that counts matches,
 *  wins, sets or time asks here first, because a bye carries a `winner` like a result does. */
export const isBye = (m: Pick<Match, "status">): boolean => m.status === "bye";

/** The statuses whose scheduled stamp is worth DISPLAYING: the not-yet-played ones, plus a
 *  suspended match — paused mid-play, its stamp rewritten to the resume slot. Deliberately wider
 *  than isUpcoming (which still gates whether a stamp is written at all), so the two do not drift
 *  silently: walkover/retired/live/finished never leak a time on any order-of-play surface. */
export const showsScheduledSlot = (status: MatchStatus): boolean =>
  isUpcoming(status) || status === "suspended";

/** One side of a match, as its fields are named. */
export type Side = "p1" | "p2";
export const otherSide = (side: Side): Side => (side === "p1" ? "p2" : "p1");

/** `tb` is PLAYER 1's points in the set's tiebreak and `tb2` player 2's. Snapshots written before `tb2`
 *  existed carry only one of them, so read them through setTiebreak, never directly. */
export interface SetScore { p1: number; p2: number; tb?: number; tb2?: number; }

/** Who took a finished set (≥6 games with two clear, 7-6, or the 13-12 of Wimbledon's 2019-21 final sets), or
 *  null for one still open or cut short. */
export const setWinner = ({ p1, p2 }: SetScore): Side | null => {
  const hi = Math.max(p1, p2), lo = Math.min(p1, p2);
  return (hi >= 6 && hi - lo >= 2) || (hi - lo === 1 && (hi === 7 || hi === 13)) ? (p1 > p2 ? "p1" : "p2") : null;
};

/** Whether a set can have been the deciding one: the last played, third or later, with the sets before it shared. */
const mayDecide = (score: SetScore[], i: number): boolean => {
  const won = score.slice(0, i).map(setWinner);
  return i >= 2 && i === score.length - 1 && won.filter((w) => w === "p1").length === won.filter((w) => w === "p2").length;
};

/** The set's tiebreak, if it had one: the LOSER's points — the number tennis scores quote — or null when
 *  they aren't known. A snapshot may have only one player's points (an old one has player 1's; a match that
 *  ingest/repair.ts turned round, player 2's): exact when that player lost the set; when they won, past the
 *  target the margin is two, and at the target the loser could have had any fewer. The target is 7, and 10
 *  in a deciding set (7 there too at some older slams: then 10 is ambiguous, so unknown). */
export function setTiebreak(score: SetScore[], i: number): { loser: number | null } | null {
  const set = score[i];
  const winner = setWinner(set);
  if (!winner || Math.abs(set.p1 - set.p2) !== 1) return null;
  const [won, lost] = winner === "p1" ? [set.tb, set.tb2] : [set.tb2, set.tb];
  if (lost != null) return { loser: lost };
  const settled = won != null && won > 7 && !(won === 10 && mayDecide(score, i));
  return { loser: settled ? won - 2 : null };
}

export interface MatchStats {
  aces?: [number, number];
  doubleFaults?: [number, number];
  firstServePct?: [number, number];
  servicePointsWonPct?: [number, number];
  breakPointsConverted?: [string, string];
}

export interface PlayerElo {
  overall: number | null;
  hard: number | null;
  clay: number | null;
  grass: number | null;
}

/** Where a snapshot's ratings come from and the day they are from. `replay` is our own replay of the match
 *  history, stopped before the tournament: every past edition, and since 2027 the one in play. `ta-board`
 *  is Tennis Abstract's weekly board, frozen once the first match began: the live source until 2027, now
 *  only the last resort. `asOf` is an ISO date ("YYYY-MM-DD"), null when it isn't known. `afterStart`
 *  marks a board that was read with the tournament already under way — as every refresh read it before
 *  the freeze existed — so its ratings are not from before the tournament and can hold its own results. */
export interface EloMeta {
  source: "ta-board" | "replay";
  asOf: string | null;
  afterStart?: true;
  /** The day (UTC) the ingest last replayed the ratings of a tournament that has not begun; it replays
   *  them once a day until the first match, so the last results before it are in. Absent on a backfill. */
  computed?: string;
}

export interface Player {
  id: string;
  name: string;
  country: string;            // IOC 3-letter
  seed: number | null;
  entry: EntryType;
  ranking: number | null;
  sofaSlug: string | null;
  elo: PlayerElo | null;
  birthdate: string | null;   // ISO "YYYY-MM-DD" (from Jeff Sackmann player files)
}

/** SofaScore seeds the draw with synthetic "teams" for not-yet-decided future slots — their
 *  `name` is a bracket-slot code (R64P3, R16P1, Qf1, …) rather than a real person, and the winner-of
 *  form of one carries a W in front (WQF3, WSF1: "winner of semifinal 1"). Used by the ingest (to keep
 *  them out of snapshots) and by read-time consumers (to ignore any that slipped into
 *  already-committed snapshots). Matching by the slot-code shape alone is enough at ingest;
 *  `isPlaceholderPlayer` additionally requires empty identity so a real player can never be dropped. */
export const PLACEHOLDER_TEAM_NAME = /^W?(?:R\d+P\d+|(?:Q|S)F\d+|F\d+)$/i;

/** True when a Player is one of those synthetic future-slot placeholders, not a real draw entrant.
 *  Requires BOTH a slot-code name AND no identity (no country/seed/ranking/elo), so it never
 *  misclassifies a real player. */
export function isPlaceholderPlayer(p: Player): boolean {
  return PLACEHOLDER_TEAM_NAME.test(p.name.trim())
    && p.country === "" && p.seed == null && p.ranking == null && p.elo == null;
}

/** A draw with no placeholder among its players: each is taken out, and the side it held is left open
 *  (null), which is how the ingest writes a slot nobody holds. Snapshots written before the ingest knew a
 *  code still carry them, and the app reads every draw through here (api.ts): a code is then never drawn,
 *  found, picked or linked to as a person. The same object when there is nothing to take out. */
export function withoutPlaceholders(s: Snapshot): Snapshot {
  const gone = new Set(Object.values(s.players).filter(isPlaceholderPlayer).map((p) => p.id));
  if (!gone.size) return s;
  const open = (id: string | null): string | null => (id !== null && gone.has(id) ? null : id);
  return {
    ...s,
    players: Object.fromEntries(Object.entries(s.players).filter(([, p]) => !gone.has(p.id))),
    matches: Object.fromEntries(Object.entries(s.matches).map(([id, m]) => {
      const p1 = open(m.p1), p2 = open(m.p2);
      if (p1 === m.p1 && p2 === m.p2) return [id, m];
      // nobody holds the side any more, so nobody on it has won: a result needs a person
      const winner = m.winner && { p1, p2 }[m.winner] === null ? null : m.winner;
      return [id, { ...m, p1, p2, winner }];
    })),
  };
}

export interface Match {
  id: string;                 // `${roundIndex}-${slot}`
  roundIndex: number;         // 0 = first round (outer) … last = Final (inner)
  slot: number;               // position within the round
  nextMatchId: string | null; // null only for the Final
  p1: string | null;          // playerId; null = TBD
  p2: string | null;
  status: MatchStatus;
  winner: "p1" | "p2" | null;
  score: SetScore[] | null;
  live: { set: number; game: string; server: "p1" | "p2" } | null;
  /** Transient live-overlay fields (set by src/live.ts joinLive on in-play matches only) —
   *  never present in snapshot JSON, gone the moment the overlay marks the match finished.
   *  flash keys the /api/pbp per-match feed (id) and orients its home/away values (homeIsP1). */
  flash?: { id: string; homeIsP1: boolean };
  serving?: "p1" | "p2";
  durationSec: number | null; // Σ per-set seconds (provisional while live)
  durationProvisional: boolean;
  /** Seconds each set took, in set order, as long as `score`. Kept only where the feed measured every set
   *  of a match that is over and no stoppage sits inside one (enrichMatch decides that). Absent = unknown:
   *  every snapshot written before the field existed, and every match the feed times only as a whole. */
  setSec?: number[];
  /** Sticky: set once a stoppage is observed (live, when SofaScore stops updating the event) or
   *  inferred (a finished match whose per-set time.periodN carries a suspension-inflated set). Persists
   *  across refreshes (carryForwardSuspended) so a finished-but-once-suspended match stays flagged even
   *  after SofaScore drops back to a plain code-100 "finished" with no stoppage marker. Absent = false. */
  wasSuspended?: boolean;
  /** Order-of-play display fields, re-derived every refresh. `scheduledStart` (Unix seconds) is
   *  stamped by normalizeCuptrees for EVERY not-yet-played match, all rounds to the Final, from the
   *  cuptrees block's seriesStartDateTimestamp — a shared nominal round-day time on future rounds.
   *  For the scheduled matches whose per-event detail is fetched, enrichMatch overrides it with
   *  the published per-event startTimestamp and sets `scheduledPrecise`. Display is uniform —
   *  every tier shows a date + provisional time; the flag governs HIDE RULES only (a precise slot
   *  hides >6h past, a nominal one survives until its VENUE day ends — see `scheduledInfo`).
   *  `scheduledCourt` is per-event too, so it exists only where detail was fetched. */
  scheduledStart?: number;
  scheduledPrecise?: boolean;
  scheduledCourt?: string;
  sofaEventId: number | null;
  sofaCustomId: string | null;
  stats: MatchStats | null;
}

/** The decided winner's playerId, or null while the match is undecided. A bye's is whoever it holds, on
 *  either side and whatever a source wrote (or left out) as its `winner`: that player goes through. */
export function winnerId(m: Match): string | null {
  if (isBye(m)) return m.p1 ?? m.p2;
  if (m.winner === "p1") return m.p1;
  if (m.winner === "p2") return m.p2;
  return null;
}

/** The decided loser's playerId, or null while the match is undecided. A bye has no loser, whatever a
 *  source wrote on its other side: asked here once, so no caller has to remember it. */
export function loserId(m: Match): string | null {
  if (isBye(m)) return null;
  if (m.winner === "p1") return m.p2;
  if (m.winner === "p2") return m.p1;
  return null;
}

/** True while a match is genuinely being contested: in progress by status AND not yet decided.
 *  Decided wins over status — SofaScore sets the winner before flipping the status code, so a
 *  data-lag match (winner already set while status still reads "live"/"suspended") is decided
 *  here, matching buildSunburst's arc-tier gate (which re-encodes live vs suspended per-status
 *  on purpose: distinct visual tiers). */
export const isUndecidedInPlay = (m: Match): boolean =>
  winnerId(m) === null && isInProgress(m.status);

/** A live/finished/scheduled match extracted from the Flashscore livescore feed (server-parsed by
 *  api/_flashscore.ts, joined onto the snapshot client-side by src/live.ts). Names are
 *  Flashscore's surname-first short form ("Fritz T."). */
export interface LiveRecord {
  id: string;
  stage: 1 | 2 | 3;              // 1 scheduled, 2 live, 3 not in play: a result, or a held-over pause (`interrupted`)
  home: string;
  away: string;
  setsWon: [number, number];     // [home, away]
  sets: Array<[number, number]>; // per-set games [home, away], in order
  srv?: 1 | 2;                   // current server (CX), live records only — 1 home, 2 away
  /** Stage-3 record whose sub-stage (AC) says play stopped mid-match (rain/curfew) and was held
   *  over — partial sets, start rewritten to the resume slot. A pause, NOT a result: the client
   *  overlays it as `suspended`, never `finished`. Absent on every genuinely finished record. */
  interrupted?: true;
  /** The held-over match's RESUME slot (AD, Unix seconds), on `interrupted` records only. The
   *  stoppage and the resume time then come from one source: SofaScore's own stamp is absent
   *  entirely for a match it classifies as suspended (the ingest stamps scheduledStart only for an
   *  UPCOMING match), so without this the resume tag disappears exactly when both feeds agree. */
  resumesAt?: number;
}

/** The selected live match's current-game point values (Flashscore df_mhs feed, home/away order).
 *  Raw display strings — "0" | "15" | "30" | "40" | "A", plain digits during a tiebreak — parsed
 *  by api/_flashscore.ts, fetched through /api/pbp by src/live.ts, rendered verbatim. */
export interface CurrentGame { home: string; away: string }

/** How much a tournament counts, highest first. Absent on a snapshot or a manifest entry written before the
 *  tour's other events were ingested, where it can only be a Grand Slam: read it through `tierOf`. */
export type Tier = "slam" | "finals" | "1000" | "500" | "250";
export const TIERS: readonly Tier[] = ["slam", "finals", "1000", "500", "250"];
export const tierOf = (t: { tier?: Tier }): Tier => t.tier ?? "slam";

/** One match of the qualifying competition that fed a main draw. Its players are written out, not
 *  referenced: most of them never reach the main draw, so they are not in `players`. `id` is set for the
 *  ones who did (the qualifiers and lucky losers), and is then their key in `players`. */
export interface QualifyingSide { id: string | null; name: string; country: string; seed: number | null }
export interface QualifyingMatch {
  round: number;               // 1 = first qualifying round … `rounds` = the final round, whose winner qualifies
  rounds: number;              // how many qualifying rounds this event played
  winner: QualifyingSide; loser: QualifyingSide;
  status: "finished" | "retired" | "walkover";
  score: SetScore[] | null;    // from the WINNER's side: p1 is the winner
  durationSec: number | null;
}

export interface Round {
  index: number;
  name: string;               // "Round of 128" … "Final"
  size: number;               // entrants this round
  matchIds: string[];
}

export interface Snapshot {
  schemaVersion: number;
  generatedAt: string;        // ISO
  tour: Tour;
  tournament: {
    slam: string; name: string; year: number; surface: string;
    sofaUniqueTournamentId: number; sofaSeasonId: number; drawSize: number;
    /** The event's tier; absent on a Grand Slam snapshot written before the other tiers existed (`tierOf`). */
    tier?: Tier;
    /** Sets a match is played over; absent = 5 for the men at a Grand Slam, 3 everywhere else (`bestOfSets`). */
    bestOf?: 3 | 5;
    /** The first and last day of play, ISO "YYYY-MM-DD"; absent where the source doesn't say. */
    start?: string; end?: string;
    indoor?: boolean;
    /** Where the order of the lines on the sheet came from. "rebuilt": the source lists results but not
     *  draw positions, so who met whom in every round is exact and the top-to-bottom order is a
     *  reconstruction (seeds placed where the rules put them). Absent = the order is the real draw sheet's. */
    drawOrder?: "rebuilt";
    /** Absent on snapshots written before it existed: read a stored snapshot's through `eloProvenance`. */
    eloMeta?: EloMeta;
  };
  /** The qualifying competition, where the source has it; absent otherwise (never an empty list). */
  qualifying?: QualifyingMatch[];
  players: Record<string, Player>;
  matches: Record<string, Match>;
  rounds: Round[];
}

export type SlamStatus = "upcoming" | "live" | "complete";

export interface AvailableSlam {
  tour: Tour;
  year: number;
  slam: string;
  name: string;
  surface: string;
  status: SlamStatus;
  generatedAt: string;
  drawSize: number;
  /** Absent on a manifest written before the other tiers existed: a Grand Slam (`tierOf`). */
  tier?: Tier;
  /** The first and last day of play, ISO "YYYY-MM-DD": what orders a season's events. Absent on a manifest
   *  entry for a Grand Slam written before they existed. */
  start?: string; end?: string;
  /** The winner's full name once the final is decided: what a list of past editions shows. */
  champion?: string;
}

export interface SlamIndex {
  schemaVersion: number;
  generatedAt: string;
  slams: AvailableSlam[];
}

const ROUND_NAME: Record<number, string> = { 2: "Final", 4: "Semifinal", 8: "Quarterfinal" };
/** One name per round, from how many players are left in it: the sources say "R64", "1/32" and "Round of 64"
 *  for the same thing, and a season's files don't agree with the next. */
export const roundNames = (rounds: Round[]): Round[] => rounds.map((r, i) => {
  const players = 2 ** (rounds.length - i);
  return { ...r, name: ROUND_NAME[players] ?? `Round of ${players}` };
});

/** Sets a match of this draw is played over. */
export const bestOfSets = (s: Pick<Snapshot, "tour" | "tournament">): 3 | 5 =>
  s.tournament.bestOf ?? (s.tour === "ATP" && tierOf(s.tournament) === "slam" ? 5 : 3);

/** Canonical per-slam snapshot path under the data root, shared by ingest (writer) and app (reader). */
export function snapshotPath(tour: Tour, year: number, slam: string): string {
  return `slams/${year}/${tour.toLowerCase()}-${slam}.json`;
}
