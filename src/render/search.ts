// Finding a player in the draw on screen: who matches what was typed, and the search with its suggestions.
import type { SunNode } from "../derive/bracket";
import { countryBreakdown } from "../derive/standings";
import { iso3to2 } from "../flags";
import type { EntryType, Match, Snapshot } from "../model";
import { nameTokens } from "../names";
import { escapeHtml, flagImg, icon, seedTag } from "./html";

/** One suggestion. */
export interface Hit {
  id: string; name: string; country: string; seed: number | null; entry: EntryType;
  alive: boolean;                 // still in the draw
  reached: number;                // the deepest round they got to, by index; one past the last = champion
  marks: Array<[number, number]>; // the [from, to) stretches of `name` that were typed
}
/** What a search found: `total` players, of whom `hits` are the ones to show. */
export interface Found { total: number; hits: Hit[]; }

export const NOTHING: Found = { total: 0, hits: [] };

/** Every typed part starts one of the words. */
const startsWords = (typed: string[], words: string[]): boolean =>
  typed.length > 0 && typed.every((t) => words.some((w) => w.startsWith(t)));

// What the common names leave out, as fans say it.
const ALSO: Record<string, string> = { GB: "Great Britain", US: "America" };
let regionNames: Intl.DisplayNames | null | undefined;
const wordsByCountry = new Map<string, string[]>();
/** A country's name as search words ("south", "korea"); none for a code we can't name. */
function countryWords(iso3: string): string[] {
  let words = wordsByCountry.get(iso3);
  if (words) return words;
  const a2 = iso3to2(iso3);
  let name = "";
  try { // an engine without the names still searches by code
    regionNames ??= typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["en"], { type: "region" }) : null;
    name = (a2 && regionNames?.of(a2)) || "";
  } catch { regionNames = null; }
  wordsByCountry.set(iso3, words = nameTokens(`${name} ${ALSO[a2 ?? ""] ?? ""}`));
  return words;
}

/** Where the typed parts sit in a name as it is written: in each word, the longest typed part it starts with. */
function marksIn(name: string, typed: string[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const word of name.matchAll(/[^\s-]+/g)) {
    const key = nameTokens(word[0])[0] ?? "";
    const want = Math.max(0, ...typed.filter((t) => key.startsWith(t)).map((t) => t.length));
    if (!want) continue;
    // Walk the written word until it has given that many letters: an accent or an apostrophe gives none.
    const chars = [...word[0]];
    let letters = 0, i = 0, end = 0;
    for (; i < chars.length && letters < want; i++) { letters += nameTokens(chars[i]).join("").length; end += chars[i].length; }
    for (; i < chars.length && /\p{M}/u.test(chars[i]); i++) end += chars[i].length; // keep a split-off accent with its letter
    out.push([word.index!, word.index! + end]);
  }
  return out;
}

/**
 * The players of a draw that match what was typed: the START of any part of the name ("cob" finds
 * Cobolli, not Jacob), ignoring accents and case; a seed number; or the start of a country's code or name.
 * A name comes before a seed or a country; then whoever is still in, then by seed, then by name.
 */
export function findPlayers(snap: Snapshot, typed: string, limit: number): Found {
  const text = typed.trim();
  const parts = nameTokens(text);
  const seed = /^\d{1,3}$/.test(text) ? Number(text) : null;
  if (!parts.length && seed == null) return NOTHING;
  const code = parts.join("");
  const all: Array<Hit & { byName: boolean }> = [];
  for (const nation of countryBreakdown(snap)) { // the draw's real entrants, each with how far they got
    const byCountry = parts.length > 0 && !/\d/.test(text) &&
      (nation.country.toLowerCase().startsWith(code) || startsWords(parts, countryWords(nation.country)));
    for (const { id, name, alive, roundReached } of nation.players) {
      const p = snap.players[id];
      const byName = startsWords(parts, nameTokens(name));
      if (!byName && !byCountry && !(seed != null && p.seed === seed)) continue;
      all.push({ id, name, country: p.country, seed: p.seed, entry: p.entry, alive, reached: roundReached, marks: [], byName });
    }
  }
  const last = (n: number | null): number => n ?? 1e9; // the unseeded after every seed
  all.sort((a, b) => Number(b.byName) - Number(a.byName) || Number(b.alive) - Number(a.alive) ||
    last(a.seed) - last(b.seed) || a.name.localeCompare(b.name));
  return { total: all.length, hits: all.slice(0, limit).map(({ byName, ...hit }) => ({ ...hit, marks: byName ? marksIn(hit.name, parts) : [] })) }; // marked only if shown
}

/** The match a player was last in: the latest round they played, are playing or are due to play. */
export function latestMatch(snap: Snapshot, id: string): Match | undefined {
  let latest: Match | undefined;
  for (const m of Object.values(snap.matches)) {
    if ((m.p1 === id || m.p2 === id) && (!latest || m.roundIndex > latest.roundIndex)) latest = m;
  }
  return latest;
}

/** Whether a player was drawn into this part of the wheel. */
export const drawnIn = (section: SunNode, id: string): boolean =>
  section.children.length ? section.children.some((c) => drawnIn(c, id)) : section.occupant === id;

const NUMBERED = ["first", "second", "third", "fourth", "fifth", "sixth"];
const CLOSING = ["final", "semifinal", "quarterfinal"];
/** A round as fans say it: the last three by name, the ones before by their number. By position, because
 *  the snapshots spell a round many ways ("Round of 64", "R64", "1/32"). */
export const roundInWords = (index: number, rounds: number): string =>
  CLOSING[rounds - 1 - index] ?? `${NUMBERED[index] ?? `${index + 1}th`} round`;

/** Where a player stands, in a few plain words. */
export function standing({ alive, reached }: Pick<Hit, "alive" | "reached">, rounds: number): string {
  if (reached >= rounds) return "Champion";
  if (!alive && reached === rounds - 1) return "Runner-up";
  return `${alive ? "In" : "Out in"} the ${roundInWords(reached, rounds)}`;
}

/** The line under the field: what to type, or how many were found. Plain text. */
export function searchStatus(typed: string, found: Found): string {
  const text = typed.trim();
  if (!text) return "Type a name, a seed or a country";
  if (!found.total) return `No player in this draw matches “${text}”`;
  const players = found.total === 1 ? "1 player" : `${found.total} players`;
  return found.hits.length < found.total ? `${players} found, showing the first ${found.hits.length}` : `${players} found`;
}

export const SEARCH_LIST_ID = "find-list";
const STATUS_ID = "find-status";

/** The search's fixed frame: the field, the list its suggestions go in, and the line that says how many
 *  there are. A dialog holding a combobox: focus stays in the field while the arrow keys walk the list. */
export const renderSearch = (): string =>
  `<div class="find-scrim" data-find="close"></div>` +
  `<div class="find" role="dialog" aria-modal="true" aria-label="Find a player">` +
  `<div class="find-field">${icon("search")}` +
  `<input class="find-input" type="text" role="combobox" aria-label="Find a player" aria-autocomplete="list" ` +
  `aria-expanded="false" aria-controls="${SEARCH_LIST_ID}" aria-describedby="${STATUS_ID}" placeholder="Find a player" ` +
  `autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go" />` +
  `<button class="icon-btn find-close" data-find="close" aria-label="Close search">${icon("close")}</button></div>` +
  `<ul class="find-list" id="${SEARCH_LIST_ID}" role="listbox" aria-label="Players" hidden></ul>` +
  `<p class="find-status" id="${STATUS_ID}" role="status"></p></div>`;

const markName = (name: string, marks: Array<[number, number]>): string => {
  let out = "", at = 0;
  for (const [from, to] of marks) {
    out += `${escapeHtml(name.slice(at, from))}<b>${escapeHtml(name.slice(from, to))}</b>`;
    at = to;
  }
  return out + escapeHtml(name.slice(at));
};

export const optionId = (i: number): string => `find-opt-${i}`;

/** The suggestions: flag, name with what was typed in bold, seed, and where they stand. `active` is the one
 *  Enter picks. */
export const renderOptions = (hits: Hit[], rounds: number, active: number): string =>
  hits.map((h, i) =>
    `<li class="find-opt${h.alive ? " in" : ""}" id="${optionId(i)}" role="option" aria-selected="${i === active}" data-player="${escapeHtml(h.id)}">` +
    `<span class="find-flag">${flagImg(h.country, 13, h.country)}</span>` +
    `<span class="find-name"><span class="nm">${markName(h.name, h.marks)}</span>` +
    (h.seed != null ? ` <span class="seed"><span class="sr-only">seed </span>${h.seed}</span>` : seedTag(null, h.entry)) + `</span>` +
    `<span class="find-where">${escapeHtml(standing(h, rounds))}</span></li>`).join("");
