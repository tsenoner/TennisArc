import type { EntryType, Match, Player, Round, SetScore, Snapshot, Tier, Tour } from "../model";
import { match, player } from "./entities";

// deterministic PRNG (mulberry32) — no Math.random, reproducible in tests
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const COUNTRIES = ["ITA", "ESP", "USA", "FRA", "SRB", "GER", "GBR", "AUS", "RUS", "ARG"];
// keyed by entrants-in-round: 128→"Round of 128" … 2→"Final"
const ROUND_NAMES: Record<number, string> = {
  128: "Round of 128", 64: "Round of 64", 32: "Round of 32", 16: "Round of 16",
  8: "Quarterfinal", 4: "Semifinal", 2: "Final",
};

interface SyntheticOpts { tour: Tour; drawSize: number; seed?: number; completedRounds?: number; }

/** Build a balanced single-elimination draw with deterministic pseudo-results. */
export function makeSyntheticSnapshot(opts: SyntheticOpts): Snapshot {
  const { tour, drawSize, seed = 1 } = opts;
  const rounds = Math.log2(drawSize);
  if (!Number.isInteger(rounds)) throw new Error("drawSize must be a power of 2");
  const completedRounds = opts.completedRounds ?? rounds; // default: whole draw played
  const rand = rng(seed);
  // ONE seeded rand() stream feeds everything below: adding or removing a single draw
  // (a field, a loop pass) reshuffles every later winner/set-count/duration for the same
  // seed. Tests must derive expectations from the generated snapshot, never hardcode
  // which side wins (the ageYears removal shifted the stream once already — PR #55).

  const players: Record<string, Player> = {};
  for (let i = 0; i < drawSize; i++) {
    const id = `p${i}`;
    players[id] = player(id, {
      name: `Player ${i}`, country: COUNTRIES[i % COUNTRIES.length],
      seed: i < 32 ? i + 1 : null, ranking: i + 1, sofaSlug: `player-${i}`,
    });
  }

  const matches: Record<string, Match> = {};
  const roundsArr: Round[] = [];
  // round 0 (outer) entrants = players in seed/draw order
  let entrants: (string | null)[] = Object.keys(players);

  for (let r = 0; r < rounds; r++) {
    const size = entrants.length;          // entrants this round
    const matchIds: string[] = [];
    const winners: (string | null)[] = [];
    for (let slot = 0; slot < size / 2; slot++) {
      const p1 = entrants[slot * 2];
      const p2 = entrants[slot * 2 + 1];
      const id = `${r}-${slot}`;
      matchIds.push(id);
      const nextMatchId = r === rounds - 1 ? null : `${r + 1}-${Math.floor(slot / 2)}`;
      const base = { id, roundIndex: r, slot, nextMatchId, p1, p2, sofaEventId: 1000 + r * 100 + slot, sofaCustomId: `cid${r}_${slot}` };
      const played = r < completedRounds && p1 != null && p2 != null;
      const winSide: "p1" | "p2" = rand() < 0.5 ? "p1" : "p2";
      const sets = 2 + Math.floor(rand() * 2);                  // 2–3 sets
      const durationSec = 60 * (75 + Math.floor(rand() * 110)); // 75–185 min
      const loserGames = 2 + Math.floor(rand() * 3);           // 2–4 games
      if (played) {
        const winner = winSide === "p1" ? (p1 as string) : (p2 as string);
        matches[id] = match({
          ...base,
          status: "finished",
          winner: winSide,
          score: Array.from({ length: sets }, () => ({ p1: 6, p2: loserGames })),
          durationSec,
          stats: {
            aces: [3 + ((r * 7 + slot) % 18), 2 + ((r * 5 + slot + 3) % 15)],
            doubleFaults: [1 + ((slot + r) % 5), 1 + ((slot + r + 2) % 6)],
            firstServePct: [58 + ((r * 3 + slot) % 22), 55 + ((r * 4 + slot + 1) % 22)],
            servicePointsWonPct: [60 + ((r * 2 + slot) % 18), 57 + ((r * 6 + slot + 2) % 18)],
            breakPointsConverted: [`${1 + ((r + slot) % 5)}/${3 + ((r + slot) % 6)}`, `${1 + ((r + slot + 1) % 5)}/${3 + ((r + slot + 2) % 6)}`],
          },
        });
        winners.push(winner);
      } else {
        matches[id] = match(base);
        winners.push(null);
      }
    }
    roundsArr.push({ index: r, name: ROUND_NAMES[size] ?? `Round of ${size}`, size, matchIds });
    entrants = winners;
  }

  return {
    schemaVersion: 1,
    generatedAt: "2026-06-07T00:00:00.000Z",
    tour,
    tournament: {
      slam: "roland-garros", name: "Roland Garros", year: 2026, surface: "Clay",
      sofaUniqueTournamentId: tour === "ATP" ? 2480 : 2577,
      sofaSeasonId: tour === "ATP" ? 85951 : 85953, drawSize,
    },
    players, matches, rounds: roundsArr,
  };
}

// ---- a tour event: a smaller sheet, byes, best of three ----
// A function of its own with a stream of its own: makeSyntheticSnapshot above is left exactly as it was, so
// every snapshot it has ever made is still made the same.

/** Invented people, with family names of every length the wheel has to fit: short, long, double, with particles. */
const GIVEN = ["Anton", "Luca", "Tomas", "Mikel", "Joren", "Pavel", "Dario", "Emil", "Caspar", "Nuno", "Istvan", "Rafe"];
const FAMILY = [
  "Varga", "Bellandi", "Okafor", "Lindqvist", "Marchetti", "Ruiz", "Haverkamp", "Sato", "Delacroix", "Nowak",
  "van der Heyden", "Petrovski", "Almeida", "Fitzgerald", "Kowalczyk", "Ng", "Saint-Clair", "Brandstetter", "Ozturk", "Mbeki",
  "de la Fuente", "Thorvaldsen", "Ricci", "Papadimitriou", "Li", "Castellanos", "Hargreaves", "Ueda", "Zielinski", "Monteverde",
  "Aubert", "Rasmussen", "Schwarzenbach", "Quint", "Abernathy", "Ferreira-Lopes", "Voss", "Kalinowski", "Duarte", "Eriksen",
];
const ENTRIES: EntryType[] = [null, null, null, "Q", null, "WC", null, null, "Q", null, "LL", null];

/** Which seed (0 = the first) a standard sheet of `n` first-round matches puts in each: 1 and 2 in opposite
 *  halves, 3 and 4 in the other two quarters, and so on. The upper half of the numbers are no seeds at all. */
const seedOrder = (n: number): number[] => (n === 1 ? [0] : seedOrder(n / 2).flatMap((seed) => [seed, n - 1 - seed]));

export interface SyntheticTourOpts {
  tour: Tour;
  /** The lines on the sheet: 32 or 64 (any power of two from 8). */
  drawSize: number;
  /** First-round byes, given to the top seeds in order; at most one per seed (a quarter of the sheet). Default 0. */
  byes?: number;
  bestOf?: 3 | 5;               // default 3
  tier?: Tier;                  // default "250"
  seed?: number;
  completedRounds?: number;     // default: the whole draw played
  drawOrder?: "rebuilt";
}

/** A tour event's draw: a sheet of `drawSize` lines with a quarter of them seeded, `byes` of the first-round
 *  slots holding one player and nobody to play, and every match over `bestOf` sets. The higher-rated player
 *  wins seven times in ten, so the draw has favourites and upsets. Expectations are to be read off the
 *  snapshot it returns, as with makeSyntheticSnapshot: one seeded stream feeds all of it. */
export function makeSyntheticTourSnapshot(opts: SyntheticTourOpts): Snapshot {
  const { tour, drawSize, byes = 0, bestOf = 3, tier = "250", seed = 1 } = opts;
  const rounds = Math.log2(drawSize);
  if (!Number.isInteger(rounds) || rounds < 3) throw new Error("drawSize must be a power of 2, 8 or more");
  const firstRound = drawSize / 2, seeds = drawSize / 4;
  if (byes < 0 || byes > seeds) throw new Error("byes go to seeds: at most a quarter of the sheet");
  const completedRounds = opts.completedRounds ?? rounds;
  const rand = rng(seed * 7919 + drawSize + byes);

  const entrants = drawSize - byes;
  const players: Record<string, Player> = {};
  for (let i = 0; i < entrants; i++) {
    const id = `t${i}`;
    const family = i < FAMILY.length ? FAMILY[i] : `${FAMILY[i % FAMILY.length]}-${FAMILY[(i * 7 + 3) % FAMILY.length].split(" ").pop()}`;
    const rating = 2150 - i * 9 + Math.floor(rand() * 40);
    players[id] = player(id, {
      name: `${GIVEN[i % GIVEN.length]} ${family}`, country: COUNTRIES[(i * 3) % COUNTRIES.length],
      seed: i < seeds ? i + 1 : null, entry: i < seeds ? null : ENTRIES[i % ENTRIES.length], ranking: i * 2 + 3,
      elo: { overall: rating, hard: rating, clay: rating - 30, grass: rating - 20 },
    });
  }

  // the sheet: each seed on the first line of its match, a bye beside the first `byes` of them, and everyone
  // else down the lines that are left, in a drawn order
  const unseeded = Array.from({ length: entrants - seeds }, (_, i) => `t${seeds + i}`);
  for (let i = unseeded.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [unseeded[i], unseeded[j]] = [unseeded[j], unseeded[i]]; }
  const order = seedOrder(firstRound);
  let lines: (string | null)[][] = order.map((s) => (s < seeds ? [`t${s}`, s < byes ? null : unseeded.pop()!] : [unseeded.pop()!, unseeded.pop()!]));
  const byeSlots = new Set(order.flatMap((s, slot) => (s < byes ? [slot] : [])));

  const toWin = bestOf === 5 ? 3 : 2;
  const matches: Record<string, Match> = {};
  const roundsArr: Round[] = [];
  for (let r = 0; r < rounds; r++) {
    const matchIds: string[] = [];
    const winners: (string | null)[] = [];
    lines.forEach(([p1, p2], slot) => {
      const id = `${r}-${slot}`;
      matchIds.push(id);
      const base = { id, roundIndex: r, slot, nextMatchId: r === rounds - 1 ? null : `${r + 1}-${Math.floor(slot / 2)}`, p1, p2 };
      if (r === 0 && byeSlots.has(slot)) {
        matches[id] = match({ ...base, status: "bye", winner: "p1" });
        winners.push(p1);
        return;
      }
      if (r >= completedRounds || !p1 || !p2) { matches[id] = match({ ...base, status: "notstarted" }); winners.push(null); return; }
      const favourite = players[p1].elo!.overall! >= players[p2].elo!.overall! ? "p1" : "p2";
      const winner = rand() < 0.7 ? favourite : favourite === "p1" ? "p2" : "p1";
      const lost = Math.floor(rand() * toWin); // sets the loser took
      const took: boolean[] = [...Array(toWin - 1).fill(true), ...Array(lost).fill(false)];
      for (let i = took.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [took[i], took[j]] = [took[j], took[i]]; }
      took.push(true); // the winner takes the last one
      const score: SetScore[] = took.map((mine) => {
        const tiebreak = rand() < 0.2, games = tiebreak ? 6 : 1 + Math.floor(rand() * 4);
        const [hi, lo] = tiebreak ? [7, 6] : [6, games];
        const set: SetScore = (winner === "p1") === mine ? { p1: hi, p2: lo } : { p1: lo, p2: hi };
        if (tiebreak) { const loser = 2 + Math.floor(rand() * 4); Object.assign(set, set.p1 > set.p2 ? { tb: 7, tb2: loser } : { tb: loser, tb2: 7 }); }
        return set;
      });
      matches[id] = match({
        ...base, status: "finished", winner, score,
        durationSec: 60 * score.reduce((min) => min + 32 + Math.floor(rand() * 24), 0),
        stats: { aces: [2 + Math.floor(rand() * 12), 1 + Math.floor(rand() * 10)], doubleFaults: [Math.floor(rand() * 5), Math.floor(rand() * 6)] },
      });
      winners.push(winner === "p1" ? p1 : p2);
    });
    const size = lines.length * 2;
    roundsArr.push({ index: r, name: ROUND_NAMES[size] ?? `Round of ${size}`, size, matchIds });
    lines = Array.from({ length: lines.length / 2 }, (_, i) => [winners[i * 2], winners[i * 2 + 1]]);
  }

  return {
    schemaVersion: 1,
    generatedAt: "2026-02-08T00:00:00.000Z",
    tour,
    tournament: {
      slam: "synthetic-open", name: "Synthetic Open", year: 2026, surface: "Hard",
      sofaUniqueTournamentId: 0, sofaSeasonId: 0, drawSize, tier, bestOf,
      start: "2026-02-02", end: "2026-02-08", indoor: true,
      ...(opts.drawOrder ? { drawOrder: opts.drawOrder } : {}),
    },
    players, matches, rounds: roundsArr,
  };
}
