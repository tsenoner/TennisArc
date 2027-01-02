// Names across sources. Every source spells players and tournaments its own way. The ingest joins
// (SofaScore ↔ Sackmann ↔ Tennis Abstract) and the api/ functions match on the KEYS below; the
// client's live join compares names instead (the Flashscore section at the end).
// Imports nothing: api/ loads this file unbundled.

/** Slam-name variants per slam key, compared lowercased (2024 Sackmann files say "Us Open"). Read by
 *  the Sackmann CSV joins AND the live Flashscore feed filter — keep the variants valid for both. */
export const TOURNEY: Record<string, string[]> = {
  "australian-open": ["australian open"],
  "roland-garros": ["roland garros", "french open"],
  wimbledon: ["wimbledon"],
  "us-open": ["us open"],
};

/** Lowercased letter-only name tokens. Hyphens split tokens (Auger-Aliassime ↔ "Auger Aliassime");
 *  apostrophes don't (O'Connell ↔ "Oconnell"). Ł/ł need an explicit map — NFD can't decompose them. */
export function nameTokens(name: string): string[] {
  return name
    .replace(/[Łł]/g, "l")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .split(/[\s-]+/)
    .map((t) => t.replace(/[^a-z]/g, ""))
    .filter(Boolean);
}

export const fullKey = (name: string): string => nameTokens(name).join("");

/** Abbreviation-tolerant signature: surname + first initial ("A. van Uytvanck" ↔ "Alison Van Uytvanck"). */
export const sigKey = (name: string): string => {
  const t = nameTokens(name);
  return t.length ? `${t[t.length - 1]}:${t[0][0]}` : "";
};

/** Order-independent key for a name pair: sorted so (a,b) and (b,a) collide. */
export const sortedPairKey = (a: string, b: string): string => [a, b].sort().join("~");

export const pairKey = (roundIndex: number, a: string, b: string): string =>
  `${roundIndex}|${sortedPairKey(a, b)}`;

// ── Flashscore short names ──────────────────────────────────────────────────────────────────────
// Flashscore lists a player surname-first with abbreviated given names: "Fritz T.", "De Minaur A.",
// "Bautista Agut R.", "Cerundolo J. M.", "Struff J-L.", "Tsitsipas St." (a longer prefix where two
// players would collide). Our Player.name is a full name whose shape we do not control ("Given
// Surname", "Given Middle Surname", "Given Surname Surname", "G. Surname", now and then
// "Surname Given"), so nothing says where its given names end. A single "surname:initial" key has to
// guess that boundary on both sides and is wrong whenever the guesses differ (issue #185). These two
// functions compare the names instead: read the short form into its parts, then grade one full name
// against it.

/** Name particles: never enough to identify a surname on their own ("De Minaur" ↔ "de Minaur"). */
export const PARTICLES: ReadonlySet<string> = new Set([
  "de", "del", "della", "di", "da", "do", "dos", "das", "du", "la", "le", "van", "von", "der", "den", "ter", "ten",
]);
/** Generational suffixes, dropped on both sides ("Damm Jr. M." ↔ "Martin Damm Jr"). */
export const SUFFIXES: ReadonlySet<string> = new Set(["jr", "sr", "ii", "iii"]);

const withoutSuffixes = (tokens: string[]): string[] => tokens.filter((t) => !SUFFIXES.has(t));
/** The tokens that can identify a name: particles dropped, unless that leaves nothing. So a surname
 *  is never matched on "de" alone, and the given names left once a surname is taken out of a full
 *  name are "alex" for "Alex de Minaur" but "di" for "Di Wu". */
const significant = (tokens: readonly string[]): readonly string[] => {
  if (!tokens.some((t) => PARTICLES.has(t))) return tokens;
  const s = tokens.filter((t) => !PARTICLES.has(t));
  return s.length ? s : tokens;
};

/** A Flashscore short name read into its parts, all folded like nameTokens. */
export interface FlashName {
  /** Surname tokens in order, particles included: "Van De Zandschulp B." → ["van","de","zandschulp"]. */
  surname: string[];
  /** Given-name PREFIXES in order — usually one letter, longer where Flashscore disambiguates:
   *  "Cerundolo J. M." → ["j","m"], "Struff J-L." → ["j","l"], "Wang Xin." → ["xin"]. May be empty. */
  given: string[];
}

/** Read a Flashscore short name. The trailing words that end in a period (or are one letter) are the
 *  abbreviated given names; everything before them is the surname. A bracketed tail ("(Usa)") is
 *  not part of the name. Null when no surname is left. */
export function parseFlashName(raw: string): FlashName | null {
  const words = raw.replace(/\([^)]*\)/g, " ").trim().split(/\s+/).filter(Boolean);
  const given: string[] = [];
  while (words.length > 1) {
    const w = words[words.length - 1];
    const parts = nameTokens(w.replace(/\./g, " "));
    if (parts.length && parts.every((t) => SUFFIXES.has(t))) { words.pop(); continue; }
    if (!(w.endsWith(".") || parts.join("").length === 1)) break;
    given.unshift(...parts);
    words.pop();
  }
  const surname = withoutSuffixes(nameTokens(words.join(" ")));
  return surname.length ? { surname, given } : null;
}

/** A full name as flashNameMatch compares it: folded tokens without a generational suffix, and the
 *  same run together. Read once per player — a draw is graded against every name of a feed. */
export interface FullName {
  tokens: string[];
  whole: string;
}

export function parseFullName(name: string): FullName {
  const tokens = withoutSuffixes(nameTokens(name));
  return { tokens, whole: tokens.join("") };
}

/** An abbreviation fits a given name when either is a prefix of the other ("st" ↔ "stefanos", and
 *  "ka" ↔ "k" for a name we only hold as "K. Pliskova"). */
const prefixFits = (abbr: string, token: string): boolean => token.startsWith(abbr) || abbr.startsWith(token);

/** Whether EVERY abbreviation can be paired with a different token of `rest`. */
const allPair = (given: readonly string[], rest: readonly string[]): boolean =>
  !given.length ||
  rest.some((t, j) => prefixFits(given[0], t) && allPair(given.slice(1), rest.filter((_, x) => x !== j)));

const anyPair = (given: readonly string[], rest: readonly string[]): boolean =>
  given.some((g) => rest.some((t) => prefixFits(g, t)));

/**
 * How well a full name answers a Flashscore short name — 0 means it is not that player:
 *
 *  - **3** the whole surname closes the name ("Given … Surname") and EVERY abbreviation pairs with a
 *    different remaining token. Any of a player's given names may be the abbreviated one, so
 *    "Vallejo D." is Adolfo Daniel Vallejo and "Cerundolo J. M." is Juan Manuel, never Francisco.
 *  - **2** the same, with the surname opening the name (held surname-first: "Lu Yen-Hsun").
 *  - **1** a weaker reading: the surnames only share a token (Flashscore's "Merida Aguilar D." for
 *    our "Daniel Merida"), or an abbreviation has nothing to pair with ("Etcheverry T. M." for a
 *    "Tomas Etcheverry") — at least one abbreviation must still fit — or the short name carries no
 *    abbreviation at all and the whole surname matches.
 *
 * Surnames compare folded and joined, so case, diacritics, hyphens, spaces and leading particles do
 * not matter ("O Connell" ↔ "O'Connell", "Auger Aliassime" ↔ "Auger-Aliassime", "Minaur" ↔ "de
 * Minaur"). A grade is a CANDIDATE, not a verdict: namesakes grade alike, and the caller settles
 * them with the other side of the match (see joinLive).
 */
export function flashNameMatch(flash: FlashName, { tokens: T, whole }: FullName): 0 | 1 | 2 | 3 {
  if (!T.length) return 0;
  const { surname: S, given: G } = flash;
  const sig = significant(S);
  // Every reading below needs a significant surname token somewhere in the folded name: most of a
  // draw leaves here, which is what keeps grading a whole draw per name cheap.
  if (!sig.some((t) => whole.includes(t))) return 0;
  const targets = [S.join(""), sig.join("")];

  let best: 0 | 1 | 2 | 3 = 0;
  /** One reading: `rest` is what the name has left once the surname is taken out, `full` the grade
   *  the reading is worth when every abbreviation pairs. */
  const grade = (rest: readonly string[], full: 1 | 2 | 3): void => {
    const R = significant(rest);
    const g = G.length === 0 ? 1 : allPair(G, R) ? full : anyPair(G, R) ? 1 : 0;
    if (g > best) best = g;
  };
  for (let k = 1; k <= T.length; k++) {
    if (targets.includes(T.slice(T.length - k).join(""))) grade(T.slice(0, T.length - k), 3);
    if (targets.includes(T.slice(0, k).join(""))) grade(T.slice(k), 2);
  }
  // the surnames only share a token
  const rest = T.filter((t) => !sig.includes(t));
  if (G.length && rest.length < T.length) grade(rest, 1);
  return best;
}
