import { ENTRY_WORDS, type EntryType, type Tier, type Tour } from "../src/model";
import { isSlam } from "./config";
import { isCountryCode } from "./ioc";

// The tour's other events (1000 / 500 / 250), read from the season result files in Jeff Sackmann's column
// format (TML publishes one per tour per year, see sources.ts). This file turns a CSV into rows, groups the
// rows into events and gives each event its identity; tour-bracket.ts turns one event into a Snapshot.

export interface TourSide {
  id: string; name: string; seed: number | null; entry: EntryType; ioc: string; rank: number | null;
}

/** One match of a season file. */
export interface TourRow {
  tourneyId: string;   // "2026-404": the season, then the event's number on that tour
  tourneyName: string;
  surface: string;
  drawSize: number | null; // draw_size as written: the players in the draw in some rows (28), the sheet in others (32)
  indoor: boolean | null;
  level: string;       // tourney_level as written
  date: number;        // YYYYMMDD: the day of the match where the file dates rows by day, else the event's start
  matchNum: number;    // a running number inside a round: NOT a draw position
  round: string;       // R128 … R16, QF, SF, F; RR and BR where the event is not a plain knockout
  bestOf: number;
  score: string;       // from the winner's side: "6-4 3-6 7-6(5)", "6-3 2-1 RET", "W/O"
  minutes: number | null;
  winner: TourSide; loser: TourSide;
  aces: [number, number] | null;         // winner, loser
  doubleFaults: [number, number] | null; // winner, loser
}

const int = (s: string | undefined): number | null => (s && /^\d+$/.test(s.trim()) ? Number(s.trim()) : null);

function entryOf(code: string | undefined): EntryType {
  const c = (code ?? "").trim().toUpperCase();
  return Object.hasOwn(ENTRY_WORDS, c) ? (c as EntryType) : null;
}

/** Parse a season results CSV. Columns are found by header name (the two tours' files differ in a BOM, not
 *  in names), and the bare-`,` split is safe for this quote-free schema, as in durations.ts and
 *  elo-rows.ts. A row without both player ids, a round or a date is dropped: it cannot be placed. */
export function parseTourCsv(csv: string): TourRow[] {
  const lines = csv.replace(/^\uFEFF/, "").split(/\r?\n/);
  const at = new Map((lines[0]?.split(",") ?? []).map((name, i) => [name, i]));
  const need = ["tourney_id", "tourney_name", "tourney_level", "tourney_date", "round", "winner_id", "loser_id", "winner_name", "loser_name", "score"];
  if (need.some((n) => !at.has(n))) return [];

  const out: TourRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue;
    const cols = lines[i].split(",");
    const get = (n: string): string => (cols[at.get(n) ?? -1] ?? "").trim();
    const side = (who: "winner" | "loser"): TourSide => ({
      id: get(`${who}_id`), name: get(`${who}_name`), seed: int(get(`${who}_seed`)), entry: entryOf(get(`${who}_entry`)),
      ioc: get(`${who}_ioc`), rank: int(get(`${who}_rank`)),
    });
    const winner = side("winner"), loser = side("loser");
    const date = int(get("tourney_date"));
    if (!winner.id || !loser.id || !get("round") || date === null || !get("tourney_id")) continue;
    const pair = (w: string, l: string): [number, number] | null => {
      const a = int(get(w)), b = int(get(l));
      return a !== null && b !== null ? [a, b] : null;
    };
    const minutes = Number(get("minutes"));
    out.push({
      tourneyId: get("tourney_id"), tourneyName: get("tourney_name"), surface: get("surface"),
      drawSize: int(get("draw_size")),
      indoor: get("indoor") === "I" ? true : get("indoor") === "O" ? false : null,
      level: get("tourney_level"), date, matchNum: int(get("match_num")) ?? 0, round: get("round"),
      bestOf: int(get("best_of")) ?? 3, score: get("score"),
      minutes: Number.isFinite(minutes) && minutes > 0 ? minutes : null,
      winner, loser, aces: pair("w_ace", "l_ace"), doubleFaults: pair("w_df", "l_df"),
    });
  }
  return out;
}

/** The rounds of a knockout draw, first to last, as the files write them. */
export const KNOCKOUT_ROUNDS: readonly string[] = ["R128", "R64", "R32", "R16", "QF", "SF", "F"];

export type TourTier = Exclude<Tier, "slam" | "finals">;

/** The tier a `tourney_level` stands for, or null for everything this path leaves alone: Grand Slams (`G`:
 *  they come from SofaScore and are never rebuilt from results), tour finals (`F`), Davis / BJK Cup (`D`),
 *  the Olympics (`O`), and `A`, which in the men's file is the United Cup, the Laver Cup and the Next Gen
 *  finals — and, in a file that follows Sackmann's older convention, every 250 and 500 without saying
 *  which, so such a season would build only its Masters. The women's file names the tier; the men's
 *  writes `M` for a Masters 1000. */
export function tierOfLevel(level: string): TourTier | null {
  const l = level.trim().toUpperCase();
  if (l === "M" || l === "1000") return "1000";
  if (l === "500") return "500";
  if (l === "250") return "250";
  return null;
}

/** Names that changed between seasons or between the two tours' files, as slugs → the slug the event keeps.
 *  Small on purpose: a name that slugs cleanly needs no entry. */
const ALIAS: Record<string, string> = {
  toronto: "canada", montreal: "canada",                  // one event, two cities, alternating years
  rosmalen: "s-hertogenbosch", hertogenbosch: "s-hertogenbosch",
  queens: "queens-club",
  "saint-petersburg": "st-petersburg",
  baastad: "bastad", kitzbuehel: "kitzbuhel", marrakesh: "marrakech",
};

/** The slug an event's name gives: "Indian Wells Masters" → "indian-wells", "Queen's Club" → "queens-club",
 *  "'s-Hertogenbosch" → "s-hertogenbosch". The two tours' files name one event differently ("Miami
 *  Masters", "Miami"), so "Masters" is dropped and the two meet on one slug, which is what lets the app
 *  offer the same event on the other tour. */
export function eventSlug(name: string): string {
  const slug = name
    .normalize("NFD").replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/['’`.]/g, "")
    .replace(/\bmasters\b/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return ALIAS[slug] ?? slug;
}

/** The name shown for an event: the file's, without the "Masters" the men's file appends. */
export const eventName = (name: string): string => name.replace(/\s+Masters$/i, "").trim() || name;

/** One event of one tour and season, ready for the bracket builder. */
export interface TourEvent {
  tour: Tour; year: number; slug: string; name: string; tier: TourTier; tourneyId: string; rows: TourRow[];
}

export interface SkippedEvent { tourneyId: string; name: string; why: string }

/** The season a tourney id belongs to: the number before its first hyphen ("2026-404" → 2026). */
export const seasonOf = (tourneyId: string): number | null => int(tourneyId.split("-")[0]);

/** The value most of `items` have; of two equally common, the one that sorts first, so the answer does not
 *  hang on the order of the rows. */
function commonest(items: string[]): string {
  const count = new Map<string, number>();
  for (const i of items) count.set(i, (count.get(i) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
}

/**
 * Give a side with no country code (a blank, or something that is not one) the code the same player has
 * in another row of the file: the one nearest in date, since a player can change nation mid-season. A
 * player with no code anywhere stays without one.
 */
export function fillCountries(rows: TourRow[]): TourRow[] {
  const known = new Map<string, { date: number; ioc: string }[]>();
  for (const r of rows) for (const s of [r.winner, r.loser]) {
    if (!isCountryCode(s.ioc)) continue;
    const list = known.get(s.id);
    if (list) list.push({ date: r.date, ioc: s.ioc }); else known.set(s.id, [{ date: r.date, ioc: s.ioc }]);
  }
  const fill = (s: TourSide, date: number): TourSide => {
    const seen = isCountryCode(s.ioc) ? undefined : known.get(s.id);
    if (!seen) return s;
    const nearest = seen.reduce((a, b) => (Math.abs(b.date - date) < Math.abs(a.date - date) ? b : a));
    return { ...s, ioc: nearest.ioc };
  };
  return rows.map((r) => {
    const winner = fill(r.winner, r.date), loser = fill(r.loser, r.date);
    return winner === r.winner && loser === r.loser ? r : { ...r, winner, loser };
  });
}

/**
 * Group a tour's rows into its events and give each its slug. Grouping is by `tourney_id` and never by
 * date: the files date rows by day, so one event spans several. Events outside the three tiers are left
 * out silently (they are most of the file: every Davis Cup tie is one); an event inside them that cannot
 * be a draw is returned in `skipped` with the reason.
 *
 * An event is what MOST of the rows under its id say it is: its name and level are the commonest pair,
 * never the first row's. A row that says otherwise is misfiled (the 2026 men's file holds one Munich
 * first-round row under Rome's id). It is taken out of the event it sits in, and read as a row of the
 * event it names when exactly one event of the file has that name and level — every column but the id
 * agrees it belongs there; otherwise it is dropped. Either way `notes` says so.
 *
 * Two events in one city in one season (Adelaide and Cologne in 2020-21) land on one slug. The earlier
 * one, by its first row's date and then by id, keeps the slug and the later ones take `-2`, `-3`: the
 * first is never renamed by the second turning up in the file weeks later.
 */
export function eventsOf(tour: Tour, rows: TourRow[]): { events: TourEvent[]; skipped: SkippedEvent[]; notes: string[] } {
  const what = (r: TourRow): string => `${r.tourneyName}|${r.level}`;
  const byId = new Map<string, TourRow[]>();
  for (const r of fillCountries(rows)) {
    const list = byId.get(r.tourneyId);
    if (list) list.push(r); else byId.set(r.tourneyId, [r]);
  }
  const identity = new Map([...byId].map(([id, list]) => [id, commonest(list.map(what))]));
  const idsOf = new Map<string, string[]>();
  for (const [id, key] of identity) idsOf.set(key, [...(idsOf.get(key) ?? []), id]);
  const notes: string[] = [];
  for (const [id, list] of [...byId]) {
    const misfiled = list.filter((r) => what(r) !== identity.get(id));
    if (!misfiled.length) continue;
    byId.set(id, list.filter((r) => what(r) === identity.get(id)));
    for (const r of misfiled) {
      const homes = idsOf.get(what(r)) ?? [];
      const row = `${r.tourneyName} ${r.round} row (${r.winner.name} d. ${r.loser.name}) under ${identity.get(id)!.split("|")[0]}'s id ${id}`;
      if (homes.length === 1) {
        byId.get(homes[0])!.push({ ...r, tourneyId: homes[0] });
        notes.push(`a ${row}: read as a row of ${r.tourneyName} (${homes[0]})`);
      } else notes.push(`a ${row}: left out (${homes.length ? "more than one event" : "no event"} of that name and level)`);
    }
  }
  const events: TourEvent[] = [], skipped: SkippedEvent[] = [];
  for (const [tourneyId, list] of byId) {
    const tier = tierOfLevel(list[0].level);
    if (!tier) continue;
    const name = eventName(list[0].tourneyName), year = seasonOf(tourneyId), slug = eventSlug(list[0].tourneyName);
    const skip = (why: string): void => { skipped.push({ tourneyId, name, why }); };
    if (year === null) { skip("no season in its id"); continue; }
    if (!slug) { skip("its name gives no slug"); continue; }
    if (isSlam(slug)) { skip("it has a Grand Slam's slug, and those come from SofaScore"); continue; }
    if (list.some((r) => !KNOCKOUT_ROUNDS.includes(r.round))) { skip("not a plain knockout (it has round-robin rows)"); continue; }
    events.push({ tour, year, slug, name, tier, tourneyId, rows: list });
  }
  // Code-unit order for the id, never a locale's: the numbering must be the same on every machine.
  const first = new Map(events.map((e) => [e, Math.min(...e.rows.map((r) => r.date))]));
  const taken = new Map<string, number>();
  for (const e of [...events].sort((a, b) => first.get(a)! - first.get(b)! || (a.tourneyId < b.tourneyId ? -1 : 1))) {
    const key = `${e.year}/${e.slug}`, n = (taken.get(key) ?? 0) + 1;
    taken.set(key, n);
    if (n > 1) e.slug = `${e.slug}-${n}`;
  }
  return { events, skipped, notes };
}
