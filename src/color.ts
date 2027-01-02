import { bestOfSets, type Snapshot, type Tour } from "./model";
import type { Theme } from "./theme";
import { opensBye } from "./derive/bracket";
import { nationOf } from "./derive/player";
import { cumulativeOnCourt, eloRank, eloTop, type SeedSort, type TimeMode } from "./derive/standings";

export type ColorDim = "time" | "seed" | "country";
export const COLOR_DIMS: ColorDim[] = ["time", "seed", "country"];

// Arc fills are SVG presentation attributes, which can't hold var(), so every colour the wheel paints
// lives here, once per theme. The key and the panels need the same colours in CSS: base.css repeats them
// as tokens (--neutral, --time-1..5, --seed-1..4, --country) and theme-sync.test.ts holds the copies together.

/** Unseeded, unknown and not-yet-played arcs: a step off the page, so they recede in either theme. */
export const NEUTRAL = { dark: "#20262e", light: "#ebe8e1" } as const;

/** Court time: five fixed steps of one clay family, least to most. Lightness moves one way only, so the
 *  order survives greyscale and colour blindness, and it runs the opposite way in each theme: the most
 *  hours are the lightest step on the dark page and the darkest on the light one, the furthest from
 *  the page either way. */
export const TIME_STEPS = {
  dark: ["#492e22", "#753a22", "#ac4921", "#dc702f", "#f3ae5f"],
  light: ["#f1e2cf", "#e8bf93", "#e09457", "#d16022", "#993613"],
} as const;
/** The hour on court (summed through the arc's round) at which each further step starts. Fixed, so a
 *  colour means the same hours in every draw of a tour; per tour, because women play best of three and
 *  the men's bands would leave most of their draw in the lowest step. The key prints the hours. */
export const TIME_BANDS: Record<Tour, readonly number[]> = { ATP: [3, 6, 10, 15], WTA: [2, 4, 6, 9] };
/** Whose bands a draw is read by. What sets the hours is how many sets a match runs to, not who plays it:
 *  the two sets of bands are named for the tour that plays that many at a Grand Slam, and the men's
 *  best-of-three events read by the other one. */
export const timeBandsOf = (s: Pick<Snapshot, "tour" | "tournament">): Tour => (bestOfSets(s) === 5 ? "ATP" : "WTA");
/** The same five steps when the lens shows the length of each single match (TimeMode "match"): the hour
 *  at which each further step starts. One match is a fraction of a tournament's hours, so on the bands
 *  above every arc would sit in the lowest step; per tour for the same reason as there. */
export const MATCH_TIME_BANDS: Record<Tour, readonly number[]> = { ATP: [1.5, 2.5, 3.5, 4.5], WTA: [1, 1.5, 2, 2.5] };
const timeBands = (tour: Tour, mode: TimeMode): readonly number[] => (mode === "match" ? MATCH_TIME_BANDS : TIME_BANDS)[tour];
/** Which of the five steps a court time falls in, 0 (least) to 4. */
export const timeStep = (sec: number, tour: Tour, mode: TimeMode = "total"): number =>
  timeBands(tour, mode).filter((hours) => sec >= hours * 3600).length;
/** Hours as the lists write a time: "3h", "1h30". */
const clock = (hours: number): string => {
  const min = Math.round(hours * 60);
  return `${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, "0") : ""}`;
};
/** The five steps in words, least to most: "under 3h", "3 to 6h", … "15h+"; where a band starts on a half
 *  hour both ends are written out: "under 1h30", "1h30 to 2h30", … "4h30+". */
export function timeBandLabels(tour: Tour, mode: TimeMode = "total"): string[] {
  const b = timeBands(tour, mode);
  const whole = b.every(Number.isInteger);
  const range = (from: number, to: number): string => (whole ? `${from} to ${to}h` : `${clock(from)} to ${clock(to)}`);
  return [`under ${clock(b[0])}`, ...b.slice(1).map((to, i) => range(b[i], to)), `${clock(b[b.length - 1])}+`];
}

/** Seeds: four fixed steps of one violet family (a different hue from the clay of court time, so the two
 *  lenses never read alike), from the 17–32 band up to the top four. Per theme for the same reason as
 *  TIME_STEPS: the top seeds are the step furthest from the page. */
export const SEED_STEPS = {
  dark: ["#3f2f64", "#663cbc", "#a077eb", "#dac0fe"],
  light: ["#e3d7fb", "#c0a2f5", "#9665e7", "#5329aa"],
} as const;
const SEED_BAND_MAX = [4, 8, 16, 32] as const;   // inclusive upper rank of each band, best band first
/** The four seeding bands in words, best first, each with its step in SEED_STEPS. */
export const SEED_BANDS = [
  { label: "1–4", step: 3 }, { label: "5–8", step: 2 }, { label: "9–16", step: 1 }, { label: "17–32", step: 0 },
] as const;
/** Which step of SEED_STEPS a 1..32 rank (seed number or Elo position) takes: 3 for the top four down to
 *  0 for 17–32; null when there is no rank (unseeded, no Elo) or it is past the top 32. */
export function seedStep(rank: number | null | undefined): number | null {
  if (rank == null) return null;
  const band = SEED_BAND_MAX.findIndex((max) => rank <= max);
  return band < 0 ? null : SEED_BANDS[band].step;
}
/** The seeding-band colour for a rank in a theme; null where seedStep is. */
export function seedTierColor(rank: number | null | undefined, theme: Theme = "dark"): string | null {
  const step = seedStep(rank);
  return step == null ? null : SEED_STEPS[theme][step];
}
const COUNTRY_MUTED = { dark: "#2c3744", light: "#e2ded4" } as const;
export const COUNTRY_HL = { dark: "#4ea1ff", light: "#1b63b4" } as const;

/** Text on an arc is one of two inks, whichever reads better on that arc's fill. */
export type Ink = "light" | "dark";
export const INK = { light: "#f4f8fc", dark: "#0c1218" } as const;
/** WCAG relative luminance of a "#rrggbb" colour, 0 (black) to 1 (white). */
export function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** WCAG contrast ratio of two "#rrggbb" colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const inkCache = new Map<string, Ink>();
/** The ink with the stronger contrast on a fill. On every fill the wheel paints that is at least 4.5:1
 *  (color.test.ts walks them all). */
export function inkOn(fill: string): Ink {
  let ink = inkCache.get(fill);
  if (!ink) inkCache.set(fill, ink = contrast(fill, INK.light) >= contrast(fill, INK.dark) ? "light" : "dark");
  return ink;
}

/** The per-arc inputs a colour function reads: who occupies the arc, which ring (depth) it is,
 *  and whether the arc is a projection (no decided result feeding it yet). */
export interface ArcColorInput { occupant: string | null; depth: number; projected: boolean; live?: boolean; suspended?: boolean; opens?: string; }
/** Maps an arc to a fill. Every lens exposes `pending`: arcs with nothing DECIDED to colour
 *  (unknown occupant, pure projection, or zero court time on the Time lens). They get the NEUTRAL grey,
 *  and the legend names it. A projection is a guess, so it never carries a
 *  lens hue forward — the one exception is an in-play (live/suspended) arc, which is happening,
 *  not forecast. A bye's two lines (the empty one, and the first-round arc of the player beside it) are
 *  never pending: nothing is to be decided on them, so the key must not call them "not played yet".
 *  `ink` says which of the two INK colours text on that arc's fill should use. */
export interface ColorFn {
  (arc: ArcColorInput): string;
  pending(arc: ArcColorInput): boolean;
  ink(arc: ArcColorInput): Ink;
}

/** In play is happening, not forecast — a live match, or one paused mid-play. */
const inPlay = (a: ArcColorInput): boolean => !!(a.live || a.suspended);
/** Nothing decided to colour yet: an unknown occupant, or a projection that isn't in play. */
const undecided = (a: ArcColorInput): boolean => !a.occupant || (a.projected && !inPlay(a));

export function colorScale(
  dim: ColorDim, s: Snapshot, selectedCountry?: string, seedSort: SeedSort = "seed", theme: Theme = "dark", timeMode: TimeMode = "total",
): ColorFn {
  const neutral = NEUTRAL[theme];
  // Pending arcs are neutral scaffold in every lens, so `paint` only ever sees a non-null occupant.
  const byeLine = (a: ArcColorInput): boolean => a.opens != null && opensBye(s, { opens: a.opens });
  const lens = (paint: (a: ArcColorInput) => string, pending = undecided): ColorFn => {
    const fill = (a: ArcColorInput): string => (pending(a) ? neutral : paint(a));
    return Object.assign(fill, { pending: (a: ArcColorInput) => pending(a) && !byeLine(a), ink: (a: ArcColorInput) => inkOn(fill(a)) });
  };

  if (dim === "time") {
    // Each arc is coloured by its occupant's cumulative court time *through that ring's round* —
    // the outer ring (R128) is their first match and the hours build inward — rather than one
    // flat per-player total. Ring → round: the outer leaf ring is round 0, the centre the final.
    // "match" mode reads the same ring as the one match its occupant played in that round: the match the
    // arc stands for. Same steps, its own bands (MATCH_TIME_BANDS).
    const cum = cumulativeOnCourt(s);
    const steps = TIME_STEPS[theme];
    // A match in play hatches the arc its winner will hold, a ring further in than the two who are playing
    // it, and that ring's own match is still to come. So in "match" mode the hatched arc reads the round
    // being played: the running length of the match it is drawn for, the same step as its two players'.
    const byMatch = timeMode === "match";
    const read = byMatch ? cum.inRound : cum.through;
    const courtTime = (a: ArcColorInput): number =>
      read(a.occupant!, s.rounds.length - a.depth - (byMatch && inPlay(a) ? 1 : 0));
    // Time is a measured fact, so this lens also holds back a DECIDED occupant still on zero minutes
    // (a walkover advance, or the unplayed entrant leaves of round 0): they read as the NEUTRAL grey,
    // never the lowest step — that is a real low value, and painting the unplayed half with it makes
    // it look like a dead zone. An in-play match keeps its step even at zero recorded time: it is
    // real, current play that simply has no duration logged yet.
    const bands = timeBandsOf(s);
    return lens((a) => steps[timeStep(courtTime(a), bands, timeMode)], (a) => undecided(a) || (!inPlay(a) && courtTime(a) <= 0));
  }
  if (dim === "seed") {
    // Both sub-modes read a 1..32 ranking — tournament seed, or strongest-by-surface-ELO — and
    // paint it in the four seeding bands (seedTierColor); anything past the top 32 goes neutral.
    // By Elo a smaller sheet lights as many as it seeds (eloTop), not 32 of its 32.
    const eloRanks = seedSort === "elo" ? eloRank(s, eloTop(s)) : null;
    return lens((a) =>
      seedTierColor(eloRanks ? eloRanks.get(a.occupant!) : s.players[a.occupant!]?.seed, theme) ?? neutral);
  }
  // country — neutral wheel; the selected nation lights up (flags carry identity)
  return lens((a) => {
    const p = s.players[a.occupant!];
    if (!p) return neutral;
    const c = nationOf(p.country); // blank countries group under "—", matching their panel row
    return selectedCountry && c === selectedCountry ? COUNTRY_HL[theme] : COUNTRY_MUTED[theme];
  });
}
