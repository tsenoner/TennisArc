// The draws the suite shows the app: Wimbledon 2026 (men) as the seed in public/data has it, finished, and
// the same draw wound back to the middle of the round of 16 and to its first day. Nothing in public/data is
// touched: the wound-back ones are built in memory and handed to the page in place of the files (app.ts).
import { readFileSync } from "node:fs";
import { isPlayed, snapshotPath, winnerId, type LiveRecord, type Match, type MatchStatus, type SlamIndex, type Snapshot } from "../../src/model";
import { seasonIndex } from "../../src/fixtures/season";
import { SLAM_ORDER } from "../../src/slams";

/** `done`: every match played. `mid`: the round of 16 part-played, with matches live, suspended and still to
 *  start. `early`: day one, most of the first round still to come. */
export type Draw = "done" | "mid" | "early";
/** What a page can be served: one of those three states of the tournament; `timed`, which is `done` with
 *  a time for every set (court-time.spec.ts); or `season`, which is the finished draw again in a manifest
 *  that holds a whole season round it (src/fixtures/season.ts): both tours' 2026 calendars down to the 250s,
 *  with their tiers, days and champions, on top of the Grand Slams from 2009 that have none of those. Only
 *  the Grand Slams have a draw in the seed, so only they can be opened; and the manifest holds all of 2026
 *  though the page's clock says July, which the tournament browser never reads. */
export type Staged = Draw | "timed" | "season";

/** The one draw the suite shows, the page it is opened at, and its file under the data root. */
const DRAW = { tour: "ATP", year: 2026, slam: "wimbledon" } as const;
export const DRAW_PATH = `/${DRAW.tour.toLowerCase()}/${DRAW.year}/${DRAW.slam}`;
export const SNAPSHOT = snapshotPath(DRAW.tour, DRAW.year, DRAW.slam);

/** The moment the page believes it is: Tuesday 14 July 2026, 10:00 in London (the browser's time zone, see
 *  playwright.config.ts), two days after the final. Every label that depends on the clock ("Today 13:00",
 *  "Updated 09:48") is then the same on every run, on every machine. */
export const NOW_MS = Date.UTC(2026, 6, 14, 9, 0, 0);
const NOW = NOW_MS / 1000;
const HOUR = 3600, DAY = 86400;

const DATA = new URL("../../public/data/", import.meta.url);
/** A file of the seed in public/data, read fresh: the caller may change what it gets. */
export const read = <T>(file: string): T => JSON.parse(readFileSync(new URL(file, DATA), "utf8")) as T;

/** The seed's finished draw, read afresh: for a test that serves it with something of its own changed. */
export const seed = (): Snapshot => read<Snapshot>(SNAPSHOT);

/** Take a match's result away and give it another state. */
const undecide = (m: Match, status: MatchStatus, extra: Partial<Match> = {}): void => {
  Object.assign(m, { status, winner: null, score: null, durationSec: null, durationProvisional: false, stats: null }, extra);
};

/** The finished draw wound back: the rounds before `round` stay played, as does the first `share` of `round`
 *  itself. The rest of that round is three matches live (one, two and three sets in), one suspended, and the
 *  others scheduled for later today. Every round after it is still to come, fed by whoever has won so far. */
function rewind(round: number, share: number): Snapshot {
  const s = seed();
  s.generatedAt = new Date((NOW - 12 * 60) * 1000).toISOString();
  for (const r of s.rounds) {
    for (const [i, id] of r.matchIds.entries()) {
      const m = s.matches[id];
      if (r.index < round) continue;
      if (r.index > round) {
        undecide(m, "notstarted", { scheduledStart: NOW + (r.index - round) * 2 * DAY, scheduledPrecise: r.index >= 5 });
        continue;
      }
      if (i / r.matchIds.length < share) continue;
      const n = i - Math.ceil(share * r.matchIds.length);
      if (n < 3) {
        undecide(m, "live", {
          score: [{ p1: 6, p2: 7, tb: 5 }, { p1: 6, p2: 4 }, { p1: 3, p2: 2 }].slice(0, n + 1),
          live: { set: 3, game: "30-15", server: "p1" }, durationSec: 5400, durationProvisional: true,
        });
      } else if (n === 3) {
        undecide(m, "suspended", {
          score: [{ p1: 6, p2: 3 }, { p1: 2, p2: 2 }], scheduledStart: NOW + 2 * HOUR, scheduledPrecise: true,
          scheduledCourt: "Court 12", durationSec: 3000, durationProvisional: true,
        });
      } else {
        undecide(m, "scheduled", {
          scheduledStart: NOW + (2 + (n % 6)) * HOUR, scheduledPrecise: true,
          scheduledCourt: n % 2 ? "Centre Court" : "Court 2",
        });
      }
    }
  }
  // round by round, so that each later match is fed by the winners there are now
  for (const r of s.rounds) {
    if (r.index <= round) continue;
    for (const id of r.matchIds) {
      const feeders = Object.values(s.matches).filter((x) => x.nextMatchId === id).sort((a, b) => a.slot - b.slot);
      s.matches[id].p1 = feeders[0] ? winnerId(feeders[0]) : null;
      s.matches[id].p2 = feeders[1] ? winnerId(feeders[1]) : null;
    }
  }
  return s;
}

/** The finished draw with its sets timed, as a refresh writes them now (`Match.setSec`; the seed was written
 *  before the field was there, and has none). Every match that was played and has a length on record gets
 *  that length shared out over its sets by the games each took, so the times of a card add up to its total. */
function timed(): Snapshot {
  const s = read<Snapshot>(SNAPSHOT);
  for (const m of Object.values(s.matches)) {
    if (!isPlayed(m.status) || !m.score?.length || m.durationSec == null || m.wasSuspended) continue;
    const games = m.score.map((set) => set.p1 + set.p2), all = games.reduce((a, b) => a + b, 0);
    if (all > 0) m.setSec = games.map((of) => Math.round((m.durationSec! * of) / all));
  }
  return s;
}

/** The manifest as it stood at NOW: the draws up to the suite's own and none after. The clock is pinned, so
 *  the list of draws has to be too, or a seed that has gained a season would give the page later years to
 *  step to and other draws to make the default. */
function manifest(): SlamIndex {
  const index = read<SlamIndex>("index.json");
  const order = (slam: string): number => (SLAM_ORDER as readonly string[]).indexOf(slam);
  index.slams = index.slams.filter((e) => e.year < DRAW.year || (e.year === DRAW.year && order(e.slam) <= order(DRAW.slam)));
  return index;
}

/** Everyone in the draw by the id the page knows them by, with their name: the same people in all three
 *  draws. For a test that has to say whose arc something is. */
export const PLAYERS: Readonly<Record<string, string>> =
  Object.fromEntries(Object.entries(read<Snapshot>(SNAPSHOT).players).map(([id, player]) => [id, player.name]));

/** The finished draw's match that ended with a player retiring, where the draw has one: the one furthest
 *  into the draw, whose arc can be pressed on every screen, and of those the one with the most sets. Found
 *  in the seed, not kept as a number: the seed's results are drawn again whenever it is rebuilt. */
export const RETIRED: string | undefined = Object.values(read<Snapshot>(SNAPSHOT).matches)
  .filter((m) => m.status === "retired")
  .sort((a, b) => b.roundIndex - a.roundIndex || (b.score?.length ?? 0) - (a.score?.length ?? 0))[0]?.id;

/** What the page is served for one draw. `done` is the seed's own finished draw, so only its manifest is
 *  stood in for; `timed` has its snapshot too, and a wound-back draw its snapshot and its live scores. */
export interface Served { index: SlamIndex; snapshot?: Snapshot; live?: { matches: LiveRecord[] }; }

/** A name as the live feed writes it: "Sinner J.". */
const feedName = (name: string): string => {
  const [given, ...family] = name.split(" ");
  return `${family.join(" ")} ${given[0]}.`;
};

function serve(snapshot: Snapshot): Served {
  // the manifest has to say the slam is in play, or the app would not ask for live scores
  const index = manifest();
  for (const e of index.slams) if (e.tour === DRAW.tour && e.year === DRAW.year && e.slam === DRAW.slam) e.status = "live";
  const matches = Object.values(snapshot.matches).filter((m) => m.status === "live").map((m, i): LiveRecord => ({
    id: `live${i}`, stage: 2,
    home: feedName(snapshot.players[m.p1!].name), away: feedName(snapshot.players[m.p2!].name),
    setsWon: [0, 1], sets: m.score!.map((set): [number, number] => [set.p1, set.p2]), srv: 1,
  }));
  return { index, snapshot, live: { matches } };
}

const built = new Map<Staged, Served>();
/** The stand-ins for one draw, built once per worker. */
export function served(draw: Staged): Served {
  let stand = built.get(draw);
  if (!stand) {
    built.set(draw, stand = draw === "done" ? { index: manifest() }
      : draw === "season" ? { index: seasonIndex() }
      : draw === "timed" ? { index: manifest(), snapshot: timed() }
      : serve(draw === "mid" ? rewind(3, 0.25) : rewind(0, 0.3)));
  }
  return stand;
}
