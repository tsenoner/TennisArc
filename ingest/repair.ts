// Repairs for faults already written into snapshots: a result recorded the wrong way round (#204) and
// rounds named in another season's vocabulary (#205). Pure: the script beside this (repair-snapshots.ts)
// does the reading, the fetching and the writing.
import {
  loserId, otherSide, roundNames, winnerId,
  type Match, type MatchStats, type Player, type Round, type SetScore, type Side, type Snapshot,
} from "../src/model";
import { fullKey, sigKey } from "../src/names";
import { slamCsvRows } from "./durations";

// ── Round names ──────────────────────────────────────────────────────────────────────────────────

const roundLine = (rounds: Round[]): string => rounds.map((r) => r.name).join(" · ");

/** The rounds under the one set of names (model.ts `roundNames`), or the same array when they already are. */
export function renameRounds(rounds: Round[]): Round[] {
  const named = roundNames(rounds);
  return named.every((r, i) => r.name === rounds[i].name) ? rounds : named;
}

// ── Results the next round contradicts ───────────────────────────────────────────────────────────

export interface Contradiction {
  matchId: string;
  nextMatchId: string;
  /** `loser-advanced`: the player recorded as beaten plays the next round, so the result is the wrong way
   *  round. `stranger-advanced`: the next match is full and holds neither player — nothing here says who won. */
  kind: "loser-advanced" | "stranger-advanced";
}

/** Every decided match whose recorded winner is not in the match it feeds. A next match still waiting for
 *  this result (the loser isn't there either, and a side is open) is not a contradiction: it is just early. */
export function contradictions(snap: Snapshot): Contradiction[] {
  const out: Contradiction[] = [];
  for (const m of Object.values(snap.matches)) {
    const winner = winnerId(m);
    const next = m.nextMatchId ? snap.matches[m.nextMatchId] : undefined;
    if (!winner || !next) continue;
    const advanced = [next.p1, next.p2];
    if (advanced.includes(winner)) continue;
    const loser = loserId(m);
    if (loser && advanced.includes(loser)) out.push({ matchId: m.id, nextMatchId: next.id, kind: "loser-advanced" });
    else if (next.p1 && next.p2) out.push({ matchId: m.id, nextMatchId: next.id, kind: "stranger-advanced" });
  }
  return out;
}

/** What a snapshot still has wrong, one line each: `--check` fails on any, and the corpus test expects none. */
export function faults(snap: Snapshot): string[] {
  const out = contradictions(snap).map((c) => `${c.matchId}: ${c.kind} (next round ${c.nextMatchId})`);
  if (renameRounds(snap.rounds) !== snap.rounds) out.push(`rounds named ${roundLine(snap.rounds)}`);
  return out;
}

// ── The independent record ───────────────────────────────────────────────────────────────────────

/** One main-draw result from a Sackmann-schema matches CSV. `games` are [winner, loser] per set. */
export interface ResultRow {
  roundIndex: number;
  winnerName: string;
  loserName: string;
  winnerIoc: string;
  loserIoc: string;
  score: string;
  games: [number, number][];
}

/** The sets of a Sackmann score ("6-7(5) 6-3 4-0 RET") as [winner, loser] games; "W/O" and the like have none. */
export function parseGames(score: string): [number, number][] {
  const games: [number, number][] = [];
  for (const token of score.trim().split(/\s+/)) {
    const set = /^(\d+)-(\d+)(?:\([\d-]+\))?$/.exec(token);
    if (set) games.push([Number(set[1]), Number(set[2])]);
  }
  return games;
}

/** One slam's main-draw results from a yearly matches CSV. Only a Grand Slam row counts (`tourney_level` G). */
export function parseResultsCsv(csv: string, slam: string): ResultRow[] {
  return slamCsvRows(csv, slam, ["tourney_level", "winner_name", "loser_name", "score"])
    .filter(({ get }) => get("tourney_level") === "G")
    .map(({ roundIndex, get }) => ({
      roundIndex, score: get("score"), games: parseGames(get("score")),
      winnerName: get("winner_name"), loserName: get("loser_name"),
      winnerIoc: get("winner_ioc"), loserIoc: get("loser_ioc"),
    }));
}

/** Whether a record holds the whole of the snapshot's slam: its final is in it. One fetched before that —
 *  the season's file grows as the year goes — has not seen every result, and is not one to keep. */
export const coversSlam = (rows: ResultRow[], snap: Snapshot): boolean =>
  rows.some((r) => r.roundIndex === snap.rounds.length - 1);

/** The record's country codes are the IOC's, a snapshot's are ISO 3166 alpha-3: the ones that differ, among
 *  nations with players in slam draws. A code missing here only keeps a flag from being changed. */
const ISO_OF_IOC: Record<string, string> = {
  ALG: "DZA", BAH: "BHS", BAR: "BRB", BUL: "BGR", CHI: "CHL", CRC: "CRI", CRO: "HRV", DEN: "DNK", ESA: "SLV",
  GER: "DEU", GRE: "GRC", GUA: "GTM", HAI: "HTI", INA: "IDN", IRI: "IRN", LAT: "LVA", LIB: "LBN", MAD: "MDG",
  MAS: "MYS", MON: "MCO", NED: "NLD", NGR: "NGA", PAR: "PRY", PHI: "PHL", POR: "PRT", PUR: "PRI", RSA: "ZAF",
  SLO: "SVN", SUI: "CHE", TPE: "TWN", URU: "URY", VIE: "VNM", ZIM: "ZWE",
};
const isoOfIoc = (ioc: string): string => ISO_OF_IOC[ioc] ?? ioc;

const sameName = (a: string, b: string): boolean => fullKey(a) === fullKey(b) || sigKey(a) === sigKey(b);

export type Confirmation =
  /** `mirrored`: the record has the other player winning AND the sets the other way round — the whole match
   *  faces the wrong way. `winner-only`: the sets already face the right way; only the winner is wrong. */
  | { verdict: "mirrored" | "winner-only"; row: ResultRow }
  | { verdict: "unconfirmed"; reason: string };

const sameGames = (a: [number, number][], b: [number, number][]): boolean =>
  a.length === b.length && a.every(([x, y], i) => x === b[i][0] && y === b[i][1]);

/**
 * Whether the record agrees that a match's result should be turned round, and how much of it. The record has
 * to name the same two players in the same round, give the win to the one the snapshot has losing, and carry
 * this match's sets in one orientation or the other. Anything less is `unconfirmed`, and is left alone.
 */
export function confirmFlip(snap: Snapshot, m: Match, rows: ResultRow[]): Confirmation {
  const no = (reason: string): Confirmation => ({ verdict: "unconfirmed", reason });
  if (!m.winner) return no("the match is undecided");
  const recordedWinner = snap.players[winnerId(m) ?? ""]?.name;
  const recordedLoser = snap.players[loserId(m) ?? ""]?.name;
  if (!recordedWinner || !recordedLoser) return no("a player of the match is unknown");

  const inRound = rows.filter((r) => r.roundIndex === m.roundIndex);
  const agree = inRound.find((r) => sameName(r.winnerName, recordedWinner) && sameName(r.loserName, recordedLoser));
  if (agree) return no(`the record agrees with the snapshot: ${agree.winnerName} d. ${agree.loserName}`);
  const turned = inRound.filter((r) => sameName(r.winnerName, recordedLoser) && sameName(r.loserName, recordedWinner));
  if (turned.length !== 1) return no(turned.length ? "more than one record fits the pair" : "no record of this pair in the round");
  const row = turned[0];

  // The sets as the TRUE winner would quote them, read off the snapshot as it stands and as its mirror.
  const winner = otherSide(m.winner), loser = m.winner;
  const score = m.score ?? [];
  const asWritten = score.map((s): [number, number] => [s[winner], s[loser]]);
  const mirrored = score.map((s): [number, number] => [s[loser], s[winner]]);
  const fitsWritten = sameGames(row.games, asWritten), fitsMirrored = sameGames(row.games, mirrored);
  if (fitsWritten) {
    // Fitting both ways means no sets (a walkover), or sets that read the same either way: the score has
    // nothing to turn, but stats would.
    return fitsMirrored && m.stats
      ? no("the sets read the same both ways, so the record cannot say which way the stats face")
      : { verdict: "winner-only", row };
  }
  if (fitsMirrored) return { verdict: "mirrored", row };
  return no(`the record's score (${row.score}) is not this match's in either orientation`);
}

// ── The flip ─────────────────────────────────────────────────────────────────────────────────────

/** A set seen from the other side: games and tiebreak points change hands (`tb` is player 1's, `tb2` player 2's). */
const mirrorSet = (s: SetScore): SetScore => ({
  p1: s.p2, p2: s.p1,
  ...(s.tb2 != null && { tb: s.tb2 }),
  ...(s.tb != null && { tb2: s.tb }),
});

const mirrorStats = (stats: MatchStats): MatchStats =>
  Object.fromEntries(Object.entries(stats).map(([k, [a, b]]) => [k, [b, a]])) as MatchStats;

/**
 * The match with its result turned round. `mirrored` turns everything recorded per side with it — sets,
 * tiebreak points, stats, the server — for a match written facing the wrong way; without it only the winner
 * changes. Keys keep their order, so a rewritten file differs in these fields alone.
 */
export function flipResult(m: Match, mirrored: boolean): Match {
  if (!m.winner) return m;
  const winner: Side = otherSide(m.winner);
  if (!mirrored) return { ...m, winner };
  return {
    ...m, winner,
    score: m.score && m.score.map(mirrorSet),
    live: m.live && { ...m.live, server: otherSide(m.live.server) },
    stats: m.stats && mirrorStats(m.stats),
  };
}

// ── The repair ───────────────────────────────────────────────────────────────────────────────────

/** `base` with `over`'s records in place of its own — each key where it was — or `base` itself when there are none. */
const overlay = <T>(base: Record<string, T>, over: Record<string, T>): Record<string, T> =>
  Object.keys(over).length ? { ...base, ...over } : base;

export interface Evidence {
  /** The slam's results from an independent record; empty when there is none to be had. */
  rows: ResultRow[];
  /** A player's country as the OTHER snapshots have it, or null when they don't say. They can be wrong the
   *  same way, so it is written only when the record's own country for the player is the same one. */
  countryElsewhere: (playerId: string) => string | null;
}

export interface Repair {
  /** The repaired snapshot — the very same object when nothing changed. */
  snap: Snapshot;
  /** What was changed, one line each. */
  changed: string[];
  /** What is wrong and was left as it is, with why. */
  left: string[];
}

/**
 * Repair what can be repaired: rounds get the one set of names; a result the next round contradicts is
 * turned round when — and only when — the independent record confirms it. A mirrored match also wrote its
 * two countries mirrored, and the next round then corrected the player who advanced, so the beaten player
 * is left wearing the winner's flag: that is put right when the other snapshots and the record name one
 * country for him, and reported as left when they don't. Idempotent.
 */
export function repairSnapshot(snap: Snapshot, evidence: Evidence): Repair {
  const changed: string[] = [], left: string[] = [];
  const name = (id: string | null): string => (id && snap.players[id]?.name) || "?";

  const rounds = renameRounds(snap.rounds);
  if (rounds !== snap.rounds) changed.push(`rounds: ${roundLine(snap.rounds)} → ${roundLine(rounds)}`);

  // What changes, by id: laid over the snapshot's own records at the end, so every key keeps its place.
  const matches: Record<string, Match> = {}, players: Record<string, Player> = {};
  for (const c of contradictions(snap)) {
    const m = snap.matches[c.matchId];
    const pair = `${c.matchId} ${name(m.p1)} v ${name(m.p2)}`;
    if (c.kind !== "loser-advanced") { left.push(`${pair}: ${c.kind}, nothing says who won`); continue; }
    const confirmed = confirmFlip(snap, m, evidence.rows);
    if (confirmed.verdict === "unconfirmed") { left.push(`${pair}: loser advanced, not turned — ${confirmed.reason}`); continue; }

    const mirrored = confirmed.verdict === "mirrored";
    const flipped = flipResult(m, mirrored);
    matches[m.id] = flipped;
    const { row } = confirmed;
    let line = `${pair}: winner ${m.winner} → ${flipped.winner}` +
      (mirrored ? ", sides mirrored" : ", sets already the right way") +
      ` [record: ${row.winnerName} (${row.winnerIoc}) d. ${row.loserName} (${row.loserIoc}) ${row.score}]`;

    const winner = winnerId(flipped), loser = loserId(flipped);
    const worn = loser ? snap.players[loser].country : "";
    // The mirror's mark: the beaten player has the winner's country — unless the record says it is his own too.
    if (mirrored && winner && loser && worn === snap.players[winner].country && worn !== isoOfIoc(row.loserIoc)) {
      const elsewhere = evidence.countryElsewhere(loser);
      if (elsewhere && elsewhere === isoOfIoc(row.loserIoc)) {
        players[loser] = { ...snap.players[loser], country: elsewhere };
        line += `; ${name(loser)} ${worn} → ${elsewhere}`;
      } else {
        left.push(`${pair}: ${name(loser)} still has ${worn}, the winner's country — ` +
          `the other snapshots say ${elsewhere ?? "nothing"}, the record ${row.loserIoc || "nothing"}`);
      }
    }
    changed.push(line);
  }

  if (!changed.length) return { snap, changed, left };
  return { snap: { ...snap, players: overlay(snap.players, players), matches: overlay(snap.matches, matches), rounds }, changed, left };
}

/**
 * Each player's country as the other snapshots have it: the one most of them give, leaving out the snapshot
 * being repaired (its own entry is the one in doubt). Null when no other snapshot has the player, or they tie.
 */
export function countriesElsewhere(snaps: Map<string, Snapshot>): (file: string, playerId: string) => string | null {
  const seen = new Map<string, Map<string, Set<string>>>(); // player → country → files
  for (const [file, snap] of snaps) {
    for (const p of Object.values(snap.players)) {
      if (!p.country) continue;
      const byCountry = seen.get(p.id) ?? new Map<string, Set<string>>();
      seen.set(p.id, byCountry);
      byCountry.set(p.country, (byCountry.get(p.country) ?? new Set()).add(file));
    }
  }
  return (file, playerId) => {
    const counts = [...(seen.get(playerId) ?? [])]
      .map(([country, files]) => ({ country, n: files.size - (files.has(file) ? 1 : 0) }))
      .filter((c) => c.n > 0)
      .sort((a, b) => b.n - a.n);
    return counts.length && counts[0].n > (counts[1]?.n ?? 0) ? counts[0].country : null;
  };
}
