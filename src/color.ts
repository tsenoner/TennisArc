import { interpolateRgbBasis } from "d3-interpolate";
import type { Snapshot } from "./model";
import type { Theme } from "./theme";
import { nationOf } from "./derive/player";
import { cumulativeOnCourt, eloRank, type SeedSort } from "./derive/standings";

export type ColorDim = "time" | "seed" | "country";
export const COLOR_DIMS: ColorDim[] = ["time", "seed", "country"];

// Arc fills are SVG presentation attributes, which can't hold var() — so the wheel's
// surface tones (empty/muted/highlight) carry explicit per-theme values instead, each
// recessive against its own --bg rather than a fixed dark slate. The exported ones are repeated in the
// stylesheets (legend, panels); theme-sync.test.ts holds the copies together.
export const NEUTRAL = { dark: "#3a4350", light: "#cfcbc1" } as const;
// time: cool → gold → clay
export const HEAT_STOPS = ["#2f6f8f", "#d9a441", "#e0683c"];
const HEAT = interpolateRgbBasis(HEAT_STOPS);
// seed: four DISCRETE seeding bands (1–4, 5–8, 9–16, 17–32) rather than a continuous rank ramp —
// each classic seed tier reads as one solid block on the wheel. Same violet family as before
// (a deliberately different hue from HEAT so the Seed lens never reads like the Time lens):
// brightest pale lilac = the top 1–4 band, deepest indigo = the 17–32 band.
const SEED_TIER_MAX = [4, 8, 16, 32] as const;                                  // inclusive upper rank of each band
export const SEED_TIER_STOPS = ["#e2cdff", "#a36bff", "#6d3fd4", "#352170"] as const;  // bands 1-4 → 17-32 (pale → deep)
/** The seeding-band colour for a 1..32 rank (seed# or ELO position); null when the rank is
 *  absent (unseeded / no ELO) or past the top 32. */
export function seedTierColor(rank: number | null | undefined): string | null {
  if (rank == null) return null;
  return SEED_TIER_STOPS[SEED_TIER_MAX.findIndex((max) => rank <= max)] ?? null;
}
const COUNTRY_MUTED = { dark: "#2c3744", light: "#e2ded4" } as const;
export const COUNTRY_HL = { dark: "#4ea1ff", light: "#1b63b4" } as const;

/** The per-arc inputs a colour function reads: who occupies the arc, which ring (depth) it is,
 *  and whether the arc is a projection (no decided result feeding it yet). */
export interface ArcColorInput { occupant: string | null; depth: number; projected: boolean; live?: boolean; suspended?: boolean; }
/** Maps an arc to a fill. Every lens exposes `pending`: arcs with nothing DECIDED to colour
 *  (unknown occupant, pure projection, or zero court time on the Time lens), which the renderer
 *  styles as the `.arc.pending` grey scaffold. A projection is a guess, so it never carries a
 *  lens hue forward — the one exception is an in-play (live/suspended) arc, which is happening,
 *  not forecast. */
export interface ColorFn { (arc: ArcColorInput): string; pending?(arc: ArcColorInput): boolean; }

/** In play is happening, not forecast — a live match, or one paused mid-play. */
const inPlay = (a: ArcColorInput): boolean => !!(a.live || a.suspended);
/** Nothing decided to colour yet: an unknown occupant, or a projection that isn't in play. */
const undecided = (a: ArcColorInput): boolean => !a.occupant || (a.projected && !inPlay(a));

export function colorScale(dim: ColorDim, s: Snapshot, selectedCountry?: string, seedSort: SeedSort = "seed", theme: Theme = "dark"): ColorFn {
  const neutral = NEUTRAL[theme];
  // Pending arcs are neutral scaffold in every lens, so `paint` only ever sees a non-null occupant.
  const lens = (paint: (a: ArcColorInput) => string, pending = undecided): ColorFn =>
    Object.assign((a: ArcColorInput) => (pending(a) ? neutral : paint(a)), { pending });

  if (dim === "time") {
    // Each arc is coloured by its occupant's cumulative court time *through that ring's round* —
    // the outer ring (R128) is their first match and the heat builds inward — rather than one
    // flat per-player total. Ring → round: the outer leaf ring is round 0, the centre the final.
    const cum = cumulativeOnCourt(s);
    const numRounds = s.rounds.length;
    const courtTime = (a: ArcColorInput): number =>
      cum.through(a.occupant!, Math.max(0, Math.min(numRounds - a.depth, numRounds - 1)));
    // Time is a measured fact, so this lens also holds back a DECIDED occupant still on zero minutes
    // (a walkover advance, or the unplayed entrant leaves of round 0): they read as the NEUTRAL grey,
    // never HEAT(0) — the cool "fresh" tone is a real low value, and painting the unplayed half with
    // it makes it look like a dead zone. An in-play match keeps its heat even at zero recorded time:
    // it is real, current play that simply has no duration logged yet.
    return lens((a) => HEAT(courtTime(a) / cum.max), (a) => undecided(a) || (!inPlay(a) && courtTime(a) <= 0));
  }
  if (dim === "seed") {
    // Both sub-modes read a 1..32 ranking — tournament seed, or strongest-by-surface-ELO — and
    // paint it in the four seeding bands (seedTierColor); anything past the top 32 goes neutral.
    const eloRanks = seedSort === "elo" ? eloRank(s) : null;
    return lens((a) =>
      seedTierColor(eloRanks ? eloRanks.get(a.occupant!) : s.players[a.occupant!]?.seed) ?? neutral);
  }
  // country — neutral wheel; the selected nation lights up (flags carry identity)
  return lens((a) => {
    const p = s.players[a.occupant!];
    if (!p) return neutral;
    const c = nationOf(p.country); // blank countries group under "—", matching their panel row
    return selectedCountry && c === selectedCountry ? COUNTRY_HL[theme] : COUNTRY_MUTED[theme];
  });
}
