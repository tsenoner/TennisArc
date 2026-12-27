// The draws the suite shows the app: Wimbledon 2026 (men) as the seed in public/data has it, finished, and
// the same draw wound back to the middle of the round of 16 and to its first day. Nothing in public/data is
// touched: the wound-back ones are built in memory and handed to the page in place of the files (app.ts).
import { readFileSync } from "node:fs";
import type { LiveRecord, Match, MatchStatus, SlamIndex, Snapshot } from "../../src/model";

/** `done`: every match played. `mid`: the round of 16 part-played, with matches live, suspended and still to
 *  start. `early`: day one, most of the first round still to come. */
export type Draw = "done" | "mid" | "early";

/** The page every draw is opened at. */
export const DRAW_PATH = "/atp/2026/wimbledon";
const SNAPSHOT = "slams/2026/atp-wimbledon.json";

/** The moment the page believes it is: Tuesday 14 July 2026, 10:00 in London (the browser's time zone, see
 *  playwright.config.ts), two days after the final. Every label that depends on the clock ("Today 13:00",
 *  "Updated 09:48") is then the same on every run, on every machine. */
export const NOW_MS = Date.UTC(2026, 6, 14, 9, 0, 0);
const NOW = NOW_MS / 1000;
const HOUR = 3600, DAY = 86400;

const DATA = new URL("../../public/data/", import.meta.url);
const read = <T>(file: string): T => JSON.parse(readFileSync(new URL(file, DATA), "utf8")) as T;

const winnerOf = (m: Match): string | null => (m.winner ? m[m.winner] : null);

/** Take a match's result away and give it another state. */
const undecide = (m: Match, status: MatchStatus, extra: Partial<Match> = {}): void => {
  Object.assign(m, { status, winner: null, score: null, durationSec: null, durationProvisional: false, stats: null }, extra);
};

/** The finished draw wound back: the rounds before `round` stay played, as does the first `share` of `round`
 *  itself. The rest of that round is three matches live (one, two and three sets in), one suspended, and the
 *  others scheduled for later today. Every round after it is still to come, fed by whoever has won so far. */
function rewind(round: number, share: number): Snapshot {
  const s = read<Snapshot>(SNAPSHOT);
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
      s.matches[id].p1 = feeders[0] ? winnerOf(feeders[0]) : null;
      s.matches[id].p2 = feeders[1] ? winnerOf(feeders[1]) : null;
    }
  }
  return s;
}

/** What the page is served for one draw. `done` is the seed itself, so it has nothing to put in its place. */
export interface Served { index: SlamIndex; snapshot: Snapshot; live: { matches: LiveRecord[] }; }

/** A name as the live feed writes it: "Sinner J.". */
const feedName = (name: string): string => {
  const [given, ...family] = name.split(" ");
  return `${family.join(" ")} ${given[0]}.`;
};

function serve(snapshot: Snapshot): Served {
  // the manifest has to say the slam is in play, or the app would not ask for live scores
  const index = read<SlamIndex>("index.json");
  for (const e of index.slams) if (e.tour === "ATP" && e.year === 2026 && e.slam === "wimbledon") e.status = "live";
  const matches = Object.values(snapshot.matches).filter((m) => m.status === "live").map((m, i): LiveRecord => ({
    id: `live${i}`, stage: 2,
    home: feedName(snapshot.players[m.p1!].name), away: feedName(snapshot.players[m.p2!].name),
    setsWon: [0, 1], sets: m.score!.map((set): [number, number] => [set.p1, set.p2]), srv: 1,
  }));
  return { index, snapshot, live: { matches } };
}

const built = new Map<Draw, Served | null>();
/** The stand-ins for one draw, built once per worker; null for `done`. */
export function served(draw: Draw): Served | null {
  if (!built.has(draw)) built.set(draw, draw === "done" ? null : serve(draw === "mid" ? rewind(3, 0.25) : rewind(0, 0.3)));
  return built.get(draw)!;
}
