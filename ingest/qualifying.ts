import type { QualifyingMatch, QualifyingSide, SetScore, Snapshot, Tour } from "../src/model";
import { TOURNEY, fullKey, nameTokens, sigKey } from "../src/names";
import { fetchText } from "./sources";

// The qualifying competition that fed a main draw (#1), from season files in Jeff Sackmann's column format.
// Men: TennisMyLife's `atp_quali` files (2007 on). Women: the frozen mirror of Sackmann's archive, whose
// `qual_itf` files hold tour-level qualifying beside the ITF circuit and end in spring 2026. Both files
// key a Grand Slam's qualifying like its main draw (the same `tourney_id` and `tourney_name`) and tell it
// apart by `round` alone: Q1, Q2, Q3. A tour event plays two rounds, Q1 and Q2.
// Neither source may be redistributed raw, so the files are read and never stored in the repo or published;
// what is written into a snapshot is the derived list of results.

const TML_BASE = "https://stats.tennismylife.org/data";
const ARCHIVE_BASE = "https://raw.githubusercontent.com/Aneeshers/tennis-sackmann-archive/main";

/** One tour-year's file with qualifying rows in it. */
export const qualifyingUrl = (tour: Tour, year: number): string => (tour === "ATP"
  ? `${TML_BASE}/atp_quali/${year}_atp_quali.csv`
  : `${ARCHIVE_BASE}/wta/wta_matches_qual_itf_${year}.csv`);

export const fetchQualifyingCsv = (tour: Tour, year: number): Promise<string> =>
  fetchText(qualifyingUrl(tour, year), "qualifying CSV", `${tour} ${year}`);

/** A qualifying row of a season file, as the file has it. */
export interface QualifyingRow {
  tourney: string;   // tourney_name, lowercased
  round: number;     // 1 for Q1 …
  winner: QualifyingSide; loser: QualifyingSide; // `id` is null here: the file doesn't know the draw
  score: string;     // "6-4 3-6 7-6(5)", "6-3 4-1 RET", "W/O"
  minutes: number | null;
}

/** The longest real match took 665 minutes: anything past twelve hours is a fault in the file. */
const MAX_SANE_MIN = 720;

/** Every qualifying row (round Q1, Q2 …) of a season file, whatever the event. Columns are found by the
 *  header, so the two sources' different column orders read alike; the bare `,` split is safe for this
 *  quote-free format (see durations.ts). */
export function parseQualifyingCsv(csv: string): QualifyingRow[] {
  const lines = csv.split(/\r?\n/);
  const header = lines[0]?.split(",") ?? [];
  const col = (n: string): number => header.indexOf(n);
  const iName = col("tourney_name"), iRound = col("round"), iScore = col("score"), iMin = col("minutes");
  const side = (who: "winner" | "loser") =>
    ({ name: col(`${who}_name`), seed: col(`${who}_seed`), ioc: col(`${who}_ioc`) });
  const w = side("winner"), l = side("loser");
  if ([iName, iRound, iScore, w.name, l.name].includes(-1)) return [];

  const out: QualifyingRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",");
    const round = /^Q(\d)$/.exec(cols[iRound] ?? "")?.[1];
    if (!round) continue;
    const read = (s: typeof w): QualifyingSide => {
      const seed = cols[s.seed] ?? "";
      return { id: null, name: (cols[s.name] ?? "").trim(), country: cols[s.ioc] ?? "", seed: /^\d+$/.test(seed) ? Number(seed) : null };
    };
    const min = Number(cols[iMin]);
    const winner = read(w), loser = read(l);
    if (!winner.name || !loser.name) continue;
    out.push({
      tourney: (cols[iName] ?? "").toLowerCase(), round: Number(round), winner, loser,
      score: (cols[iScore] ?? "").trim(),
      minutes: cols[iMin] && Number.isFinite(min) && min > 0 && min <= MAX_SANE_MIN ? min : null,
    });
  }
  return out;
}

/** A score as the files write it, read from the winner's side. The bracketed number is the points of
 *  whoever lost that tiebreak. Whatever isn't a set ("RET", "W/O", "DEF") is left out. */
export function parseScore(score: string): SetScore[] {
  const sets: SetScore[] = [];
  for (const word of score.split(/\s+/)) {
    const m = /^(\d+)-(\d+)(?:\((\d+)\))?$/.exec(word);
    if (!m) continue;
    const set: SetScore = { p1: Number(m[1]), p2: Number(m[2]) };
    if (m[3] != null) set[set.p1 > set.p2 ? "tb2" : "tb"] = Number(m[3]);
    sets.push(set);
  }
  return sets;
}

const statusOf = (score: string): QualifyingMatch["status"] =>
  /\b(RET|DEF|ABD)\b/i.test(score) ? "retired" : /\d/.test(score) ? "finished" : "walkover";

const SUFFIX = /^(jr|sr)$/;

/** The files write a country as the Olympic movement does, the draw as ISO 3166 does (SofaScore's alpha-3).
 *  These are the codes that differ, among the nations that play tour-level qualifying. */
const IOC_TO_ISO: Record<string, string> = {
  ALG: "DZA", BAH: "BHS", BAR: "BRB", BUL: "BGR", CHI: "CHL", CRC: "CRI", CRO: "HRV", DEN: "DNK", ESA: "SLV",
  GER: "DEU", GRE: "GRC", GUA: "GTM", HAI: "HTI", INA: "IDN", IRI: "IRN", KSA: "SAU", LAT: "LVA", LIB: "LBN",
  MAS: "MYS", MON: "MCO", NED: "NLD", NGR: "NGA", PAR: "PRY", PHI: "PHL", POR: "PRT", PUR: "PRI", RSA: "ZAF",
  SLO: "SVN", SUI: "CHE", TPE: "TWN", URU: "URY", VIE: "VNM", ZIM: "ZWE",
};

/** The name's words in any order: "Yunchaokete Bu" and "Bu Yunchaokete" are one player. */
const wordsKey = (name: string): string => nameTokens(name).sort().join(" ");

/** `key(name)` → the one player of the draw with that key; a key two players share finds nobody. */
function uniqueBy(players: Snapshot["players"], key: (name: string) => string): Map<string, string | null> {
  const out = new Map<string, string | null>();
  for (const p of Object.values(players)) {
    const k = key(p.name);
    if (k) out.set(k, out.has(k) ? null : p.id);
  }
  return out;
}

/** The names the files give this draw's event, lowercased. */
const eventNames = (s: Snapshot): Set<string> =>
  new Set([...(TOURNEY[s.tournament.slam] ?? []), s.tournament.name.toLowerCase()]);

/**
 * The qualifying matches of a snapshot's event among a season's rows, first round first and in the file's
 * order within a round, or undefined when the rows hold none of it.
 *
 * A side who reached the main draw gets its `id` there. The whole name decides that for anybody. A looser
 * match (the words in another order, or family name and initial) is trusted only for someone the draw has
 * reason to hold: a winner of the final qualifying round, or a player the draw itself marks as a qualifier
 * or a lucky loser; and only when it finds one player of the draw and one of the qualifying field. A lucky
 * loser is known by reaching the draw after a defeat, whatever round that was in.
 */
export function qualifyingFor(rows: QualifyingRow[], snapshot: Snapshot): QualifyingMatch[] | undefined {
  const names = eventNames(snapshot);
  const own = rows.filter((r) => names.has(r.tourney)).sort((a, b) => a.round - b.round);
  if (!own.length) return undefined;
  const rounds = Math.max(...own.map((r) => r.round));

  const { players } = snapshot;
  const field = new Map<string, { qualified: boolean; country: string }>();
  for (const r of own) {
    for (const side of [r.winner, r.loser]) if (!field.has(side.name)) field.set(side.name, { qualified: false, country: side.country });
    if (r.round === rounds) field.get(r.winner.name)!.qualified = true;
  }
  const fieldCount = (key: (name: string) => string): Map<string, number> => {
    const n = new Map<string, number>();
    for (const name of field.keys()) n.set(key(name), (n.get(key(name)) ?? 0) + 1);
    return n;
  };
  const exact = uniqueBy(players, fullKey);
  const loose = [wordsKey, sigKey].map((key) => ({ key, draw: uniqueBy(players, key), field: fieldCount(key) }));
  const taken = new Set<string>();
  const ids = new Map<string, string | null>();
  for (const name of field.keys()) { // the whole name first, so a looser match can't take a player it names
    const id = exact.get(fullKey(name)) ?? null;
    ids.set(name, id);
    if (id) taken.add(id);
  }
  for (const [name, { qualified }] of field) {
    if (ids.get(name)) continue;
    for (const { key, draw, field: seen } of loose) {
      const id = draw.get(key(name));
      if (!id || taken.has(id) || seen.get(key(name)) !== 1) continue;
      const entry = players[id].entry;
      if (!qualified && entry !== "Q" && entry !== "LL") continue;
      ids.set(name, id); taken.add(id);
      break;
    }
  }
  // Last, the players the draw marks as qualifiers (or lucky losers) whom no name has found: the sources
  // spell some people differently ("Martin Damm" and "Martin Damm Jr", "Soboleva" and "Sobolieva"). One is
  // given to the one person left of the field who can be them: a qualifier for a qualifier, a loser for a
  // lucky loser, whose name is theirs with words added or dropped, or, for a qualifier, who has their
  // country and first initial. Two people who could be the same player find nobody.
  const iso = (country: string): string => IOC_TO_ISO[country] ?? country;
  const open = Object.values(players).filter((p) => !taken.has(p.id) && (p.entry === "Q" || p.entry === "LL"));
  const could = new Map(open.map((p) => {
    const mine = nameTokens(p.name).filter((t) => !SUFFIX.test(t));
    return [p.id, [...field].filter(([name, f]) => {
      if (ids.get(name) || f.qualified !== (p.entry === "Q")) return false;
      const theirs = nameTokens(name).filter((t) => !SUFFIX.test(t));
      const [short, long] = mine.length <= theirs.length ? [mine, theirs] : [theirs, mine];
      const within = short.length >= 2 && short.every((t) => long.includes(t));
      return within || (p.entry === "Q" && !!p.country && iso(f.country) === p.country && theirs[0]?.[0] === mine[0]?.[0]);
    }).map(([name]) => name)] as const;
  }));
  const wanted = new Map<string, number>();
  for (const found of could.values()) for (const name of found) wanted.set(name, (wanted.get(name) ?? 0) + 1);
  for (const [id, found] of could) if (found.length === 1 && wanted.get(found[0]) === 1) ids.set(found[0], id);

  // A country is written the way the draw writes it, and for someone in the draw it is the draw's own: a
  // player who has changed nation is listed under the one they entered this event for.
  const side = (s: QualifyingSide): QualifyingSide => {
    const id = ids.get(s.name) ?? null;
    return { ...s, id, country: (id && players[id].country) || iso(s.country) };
  };
  return own.map((r) => {
    const status = statusOf(r.score);
    const sets = status === "walkover" ? [] : parseScore(r.score);
    return {
      round: r.round, rounds, winner: side(r.winner), loser: side(r.loser), status,
      score: sets.length ? sets : null,
      durationSec: status !== "walkover" && r.minutes != null ? Math.round(r.minutes * 60) : null,
    };
  });
}

/** What a backfill says about one draw's qualifying. */
export function qualifyingSummary(q: QualifyingMatch[]): string {
  const finals = q.filter((m) => m.round === m.rounds);
  const lucky = new Set(q.filter((m) => m.loser.id).map((m) => m.loser.id));
  return `${q.length} matches over ${q[0]?.rounds ?? 0} rounds, ${finals.length} qualifiers ` +
    `(${finals.filter((m) => m.winner.id).length} found in the draw), ${lucky.size} lucky losers`;
}
