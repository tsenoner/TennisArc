// Facts about one player: age, ratings, display name, nation.
import type { Player, Side, Snapshot } from "../model";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Integer age of a player (ISO birthdate) as of an ISO date. */
export function ageOn(birthdate: string | null, onISO: string): number | null {
  if (!birthdate) return null;
  const b = new Date(birthdate + "T00:00:00Z"), on = new Date(onISO);
  if (Number.isNaN(b.getTime()) || Number.isNaN(on.getTime())) return null;
  let age = on.getUTCFullYear() - b.getUTCFullYear();
  const m = on.getUTCMonth() - b.getUTCMonth();
  if (m < 0 || (m === 0 && on.getUTCDate() < b.getUTCDate())) age--;
  return age;
}

/** True if the player's birthday falls within `days` before (or on) the reference date — i.e. during the slam. */
export function birthdayInWindow(birthdate: string | null, refISO: string, days = 16): boolean {
  if (!birthdate) return false;
  const b = new Date(birthdate + "T00:00:00Z"), ref = new Date(refISO);
  if (Number.isNaN(b.getTime()) || Number.isNaN(ref.getTime())) return false;
  const bday = Date.UTC(ref.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate());
  const diffDays = (ref.getTime() - bday) / 86400000;
  return diffDays >= 0 && diffDays <= days;
}

/** Short "22 May" label from an ISO birthdate. */
export function formatBirthday(birthdate: string | null): string {
  if (!birthdate) return "";
  const b = new Date(birthdate + "T00:00:00Z");
  if (Number.isNaN(b.getTime())) return "";
  return `${b.getUTCDate()} ${MONTHS[b.getUTCMonth()]}`;
}

/** The three birth-derived fields every player card shows, as of `refISO`. */
export interface BirthFacts { age: number | null; birthday: string; birthdayNear: boolean; }
export function birthFacts(birthdate: string | null, refISO: string): BirthFacts {
  return {
    age: ageOn(birthdate, refISO),
    birthday: formatBirthday(birthdate),
    birthdayNear: birthdayInWindow(birthdate, refISO),
  };
}

/** The last word of a full name — the form every space-starved label uses. */
export const surname = (name: string): string => name.split(" ").pop() || name;
/** The same for a player id; "" for an open slot. */
export const surnameOf = (s: Snapshot, id: string | null | undefined): string => surname(s.players[id ?? ""]?.name ?? "");

/** Display bucket for a player's nation: blank/unknown countries group under "—". ONE policy
 *  shared by the panel rows (countryBreakdown), the wheel spotlight (colorScale) and the
 *  Country-lens arc-tap grammar — so selecting the "—" row lights its players like any nation. */
export const nationOf = (country: string): string => country || "—";

const surfaceKey = (surface: string): "hard" | "clay" | "grass" => {
  const s = surface.toLowerCase();
  if (s.includes("clay")) return "clay";
  if (s.includes("grass")) return "grass";
  return "hard";
};

/** A player's ELO for the slam surface, falling back to overall, then null. */
export function surfaceElo(p: Player, surface: string): number | null {
  if (!p.elo) return null;
  return p.elo[surfaceKey(surface)] ?? p.elo.overall ?? null;
}

/** ELO win-probability of A over B (standard logistic, base 10 / 400). */
export function winProbability(eloA: number, eloB: number): number {
  return 1 / (1 + Math.pow(10, (eloB - eloA) / 400));
}

/** Who the surface ratings expect to win, and how strongly; null when either is unrated or they are level. */
export function eloFavourite(p1: Player | undefined, p2: Player | undefined, surface: string): { side: Side; pct: number } | null {
  const a = p1 ? surfaceElo(p1, surface) : null, b = p2 ? surfaceElo(p2, surface) : null;
  if (a == null || b == null || a === b) return null;
  return { side: a > b ? "p1" : "p2", pct: Math.round(winProbability(Math.max(a, b), Math.min(a, b)) * 100) };
}

/**
 * The projected winner of a matchup: higher surface-ELO wins; falls back to
 * lower ranking, then lower seed, then A. Used for unplayed (TBD) matches.
 */
export function projectFavorite(
  players: Record<string, Player>, a: string | null, b: string | null, surface: string,
): string | null {
  if (!a) return b;
  if (!b) return a;
  const pa = players[a], pb = players[b];
  if (!pa) return pb ? b : null;
  if (!pb) return a;
  const ea = surfaceElo(pa, surface), eb = surfaceElo(pb, surface);
  if (ea != null && eb != null && ea !== eb) return ea > eb ? a : b;
  const ra = pa.ranking ?? Infinity, rb = pb.ranking ?? Infinity;
  if (ra !== rb) return ra < rb ? a : b;
  const sa = pa.seed ?? Infinity, sb = pb.seed ?? Infinity;
  if (sa !== sb) return sa < sb ? a : b;
  return a;
}
