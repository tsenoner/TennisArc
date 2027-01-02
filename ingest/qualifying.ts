import { tierOf, type Player, type QualifyingMatch, type QualifyingSide, type SetScore, type Snapshot } from "../src/model";
import { TOURNEY, fullKey, nameTokens, sigKey } from "../src/names";
import { MAX_SANE_SEC } from "./durations";
import { qualifyingField } from "../src/derive/qualifying";

// The qualifying competition that fed a main draw (#1), from season files in Jeff Sackmann's column format
// (which files, and where: `qualifyingUrl` in sources.ts). Both key a Grand Slam's qualifying like its main
// draw (the same `tourney_id` and `tourney_name`) and tell it apart by `round` alone: Q1, Q2, Q3. A tour
// event plays two rounds, Q1 and Q2.
// Neither source may be redistributed raw, so the files are read and never stored in the repo or published;
// what is written into a snapshot is the derived list of results.

/** The files write a country as the Olympic movement does, the draw as ISO 3166 does (SofaScore's alpha-3).
 *  These are the codes that differ, among the nations that play tour-level qualifying. */
const IOC_TO_ISO3: Record<string, string> = {
  ALG: "DZA", BAH: "BHS", BAR: "BRB", BUL: "BGR", CHI: "CHL", CRC: "CRI", CRO: "HRV", DEN: "DNK", ESA: "SLV",
  GER: "DEU", GRE: "GRC", GUA: "GTM", HAI: "HTI", INA: "IDN", IRI: "IRN", KSA: "SAU", LAT: "LVA", LIB: "LBN",
  MAS: "MYS", MON: "MCO", NED: "NLD", NGR: "NGA", PAR: "PRY", PHI: "PHL", POR: "PRT", PUR: "PRI", RSA: "ZAF",
  SLO: "SVN", SUI: "CHE", TPE: "TWN", URU: "URY", VIE: "VNM", ZIM: "ZWE",
};
/** An IOC country code as ISO alpha-3; a code that is the same in both, or unknown, comes back as written.
 *  The tour-events ingest (#246) has this function, with a fuller table, as `iocToIso3` in ingest/ioc.ts:
 *  once that is on main, this and the table above give way to `import { iocToIso3 } from "./ioc"`. */
const iocToIso3 = (ioc: string): string => {
  const code = ioc.trim().toUpperCase();
  return IOC_TO_ISO3[code] ?? code;
};

/** A qualifying row of a season file, as the file has it. */
export interface QualifyingRow {
  tourney: string;   // tourney_name, lowercased
  round: number;     // 1 for Q1 …
  winner: QualifyingSide; loser: QualifyingSide; // `id` is null here: the file doesn't know the draw; `country` is ISO
  score: string;     // "6-4 3-6 7-6(5)", "6-3 4-1 RET", "W/O"
  minutes: number | null;
}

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

  const read = (cols: string[], s: typeof w): QualifyingSide => {
    const seed = cols[s.seed] ?? "";
    return { id: null, name: (cols[s.name] ?? "").trim(), country: iocToIso3(cols[s.ioc] ?? ""), seed: /^\d+$/.test(seed) ? Number(seed) : null };
  };
  const out: QualifyingRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",");
    const round = /^Q(\d)$/.exec(cols[iRound] ?? "")?.[1];
    if (!round) continue;
    const min = Number(cols[iMin]);
    const winner = read(cols, w), loser = read(cols, l);
    if (!winner.name || !loser.name) continue;
    out.push({
      tourney: (cols[iName] ?? "").toLowerCase(), round: Number(round), winner, loser,
      score: (cols[iScore] ?? "").trim(),
      // the ceiling the main draw's minutes have (durations.ts): anything past twelve hours is a fault in the file
      minutes: cols[iMin] && Number.isFinite(min) && min > 0 && min * 60 <= MAX_SANE_SEC ? min : null,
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

/** The name's words in any order: "Yunchaokete Bu" and "Bu Yunchaokete" are one player. */
const wordsKey = (name: string): string => nameTokens(name).sort().join(" ");

/** The name's words without what one source adds and another leaves off: "Martin Damm Jr" is "Martin Damm". */
const coreWords = (name: string): string[] => nameTokens(name).filter((t) => !/^(jr|sr)$/.test(t));

/** `key(item)` → the one item with that key; a key two of them share finds nobody. */
function uniqueBy<T>(items: Iterable<T>, key: (item: T) => string): Map<string, T | null> {
  const out = new Map<string, T | null>();
  for (const item of items) {
    const k = key(item);
    if (k) out.set(k, out.has(k) ? null : item);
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
  // How many rounds the event plays is not the highest round the file has so far: while a qualifying is
  // being played that would call its first round the final one, and its winners qualifiers. A Grand Slam
  // plays three, so what has been played is kept under that number, and only a winner of the third round
  // has qualified. Any other event is kept once the file shows it is over (two rounds or more, and every
  // winner of a round in the next one), and not at all before: its number of rounds is only known then.
  const played = Math.max(...own.map((r) => r.round));
  const inRound = (n: number): Set<string> => new Set(own.filter((r) => r.round === n).flatMap((r) => [r.winner.name, r.loser.name]));
  const over = played >= 2 && own.every((r) => r.round === played || inRound(r.round + 1).has(r.winner.name));
  const slam = tierOf(snapshot.tournament) === "slam";
  if (!slam && !over) return undefined;
  const rounds = slam ? Math.max(3, played) : played;

  const { players } = snapshot;
  const field = new Map<string, { qualified: boolean; country: string }>();
  for (const r of own) {
    for (const side of [r.winner, r.loser]) if (!field.has(side.name)) field.set(side.name, { qualified: false, country: side.country });
    if (r.round === rounds) field.get(r.winner.name)!.qualified = true;
  }
  const ids = new Map<string, string>(); // a name of the field → that player's id in the draw
  const taken = new Set<string>();
  const give = (name: string, id: string): void => { ids.set(name, id); taken.add(id); };

  const exact = uniqueBy(Object.values(players), (p) => fullKey(p.name));
  for (const name of field.keys()) { // the whole name first, so a looser match can't take a player it names
    const p = exact.get(fullKey(name));
    if (p) give(name, p.id);
  }
  const coded = Object.values(players).some((p) => p.entry);
  const loose = [wordsKey, sigKey].map((key) =>
    ({ key, draw: uniqueBy(Object.values(players), (p) => key(p.name)), field: uniqueBy(field.keys(), key) }));
  for (const [name, { qualified }] of field) {
    if (ids.has(name)) continue;
    for (const { key, draw, field: named } of loose) {
      const p = draw.get(key(name));
      if (!p || taken.has(p.id) || named.get(key(name)) !== name) continue;
      // Only someone the draw has reason to hold: a player it marks as a qualifier or a lucky loser. A draw
      // that marks nobody at all (no entry codes) can still give a qualifier an unseeded player: a seed
      // never came through qualifying, so a seeded namesake ("K. Pliskova") is never the one.
      const marked = p.entry === "Q" || p.entry === "LL";
      if (!marked && !(qualified && !coded && p.seed == null)) continue;
      give(name, p.id);
      break;
    }
  }
  // Last, the players the draw marks as qualifiers (or lucky losers) whom no name has found: the sources
  // spell some people differently ("Martin Damm" and "Martin Damm Jr", "Soboleva" and "Sobolieva"). One is
  // given to the one person left of the field who can be them: a qualifier for a qualifier, a loser for a
  // lucky loser, whose name is theirs with words added or dropped, or, for a qualifier, who has their
  // country and first initial. Two people who could be the same player find nobody.
  const couldBe = (p: Player, name: string, f: { qualified: boolean; country: string }): boolean => {
    if (f.qualified !== (p.entry === "Q")) return false;
    const mine = coreWords(p.name), theirs = coreWords(name);
    const [short, long] = mine.length <= theirs.length ? [mine, theirs] : [theirs, mine];
    const within = short.length >= 2 && short.every((t) => long.includes(t));
    return within || (p.entry === "Q" && !!p.country && f.country === p.country && theirs[0]?.[0] === mine[0]?.[0]);
  };
  const pairs: [id: string, name: string][] = [];
  for (const p of Object.values(players)) {
    if (taken.has(p.id) || (p.entry !== "Q" && p.entry !== "LL")) continue;
    for (const [name, f] of field) if (!ids.has(name) && couldBe(p, name, f)) pairs.push([p.id, name]);
  }
  const once = (at: 0 | 1, value: string): boolean => pairs.filter((pair) => pair[at] === value).length === 1;
  for (const [id, name] of pairs.filter(([id, name]) => once(0, id) && once(1, name))) ids.set(name, id);

  // A country is written the way the draw writes it, and for someone in the draw it is the draw's own: a
  // player who has changed nation is listed under the one they entered this event for.
  const side = (s: QualifyingSide): QualifyingSide => {
    const id = ids.get(s.name) ?? null;
    return { ...s, id, country: (id && players[id].country) || s.country };
  };
  return own.map((r) => {
    const status = statusOf(r.score), sets = parseScore(r.score); // a walkover's score has no set in it
    return {
      round: r.round, rounds, winner: side(r.winner), loser: side(r.loser), status,
      score: sets.length ? sets : null,
      durationSec: status !== "walkover" && r.minutes != null ? Math.round(r.minutes * 60) : null,
    };
  });
}

/**
 * Give a player with no entry mark the one their qualifying proves: Q for who won a place, LL for someone who
 * lost in qualifying and is in the draw all the same. A mark the draw has is never changed, even where the two
 * disagree. Nothing is filled while places are still being played for: `qualifyingFor` reads a mark as the
 * draw's own word, and would then refuse the looser matches the later qualifiers may need. Returns how many
 * were filled.
 */
export function fillEntries(snap: Snapshot): number {
  const field = qualifyingField(snap);
  if (!field || field.qualifiers.length < field.places) return 0;
  let filled = 0;
  for (const [entrants, entry] of [[field.qualifiers, "Q"], [field.luckyLosers, "LL"]] as const) {
    for (const { who } of entrants) {
      const p = who.id ? snap.players[who.id] : undefined;
      if (p && !p.entry) { p.entry = entry; filled++; }
    }
  }
  return filled;
}

/** What a backfill says about one draw's qualifying. */
export function qualifyingSummary(q: QualifyingMatch[]): string {
  const finals = q.filter((m) => m.round === m.rounds);
  const lucky = new Set(q.filter((m) => m.loser.id).map((m) => m.loser.id));
  return `${q.length} matches over ${q[0]?.rounds ?? 0} rounds, ${finals.length} qualifiers ` +
    `(${finals.filter((m) => m.winner.id).length} found in the draw), ${lucky.size} lucky losers`;
}
