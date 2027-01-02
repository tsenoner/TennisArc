// Facts about one player: age, ratings, display name, nation.
import { nameTokens } from "../names";
import { isUpcoming, type EloMeta, type Player, type Side, type Snapshot } from "../model";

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

/** Second given names seen in the draws, for a player whose slug doesn't say which words are the family's:
 *  "Alejandro Davidovich Fokina", but "Juan Manuel Cerundolo". */
const GIVEN = new Set(("agustin alberto andres carlos caterina daniel elahi hsiou ignacio john lily luca maitane manuel " +
  "maria martin martín pablo sophie").split(" "));

/** The family name, as fans say it: all of it, without a "Jr". A name alone doesn't say where the given names
 *  end; SofaScore's slug does, since it starts with the family name ("cerundolo-juan-manuel"). */
export function surname(player: string | Pick<Player, "name" | "sofaSlug">): string {
  const { name, sofaSlug } = typeof player === "string" ? { name: player, sofaSlug: null } : player;
  const words = name.replace(/\(.*?\)/g, " ").split(/\s+/).filter((w) => w && !/^(jr|sr)\.?$/i.test(w));
  const slug = sofaSlug?.split("-") ?? [];
  for (let i = 1; i < words.length; i++) { // the longest tail of the name that the slug starts with
    if (nameTokens(words.slice(i).join(" ")).every((t, k) => t === slug[k])) return words.slice(i).join(" ");
  }
  let i = words.length > 1 ? 1 : 0;
  while (i < words.length - 1 && GIVEN.has(words[i].toLowerCase())) i++;
  return words.slice(i).join(" ") || name;
}

const PARTICLE = /^(da|de|del|della|den|der|di|la|van|von)$/i;
/** A family name of several parts the way Wimbledon's scoreboards shorten it, "D-Fokina" or "A-Aliassime", with
 *  particles as their initials, "vd Zandschulp". "" when there is only one part. */
export function shortSurname(family: string): string {
  const parts = family.split(/[\s-]+/);
  const last = parts.pop()!;
  if (!parts.length) return "";
  if (!parts.every((w) => PARTICLE.test(w))) return `${parts[0][0]}-${last}`;
  return parts.length > 1 ? `${parts.map((w) => w[0].toLowerCase()).join("")} ${last}` : ""; // "de Minaur" is short as it is
}

/** The three letters a scoreboard has room for: "ALC", "DEM". */
export const nameCode = (family: string): string => family.replace(/[^\p{L}]/gu, "").slice(0, 3).toUpperCase();

/** The ways to write a family name where room is short, best first; each is one line or two. Never cut: all
 *  of it, then broken at a space or hyphen, then the scoreboard's short form, then its three letters. */
export function nameForms(family: string): string[][] {
  const forms = [[family]];
  const breaks = [...family.matchAll(/[\s-]/g)].map((m) => m.index!);
  if (breaks.length) {
    const half = family.length / 2;
    const at = breaks.reduce((best, i) => (Math.abs(i - half) < Math.abs(best - half) ? i : best));
    forms.push([family.slice(0, family[at] === "-" ? at + 1 : at), family.slice(at + 1)]);
  }
  const short = shortSurname(family);
  if (short) forms.push([short]);
  if (family.length > 3) forms.push([nameCode(family)]);
  return forms;
}

/** The same for a player id; "" for an open slot. */
export const surnameOf = (s: Snapshot, id: string | null | undefined): string => { const p = s.players[id ?? ""]; return p ? surname(p) : ""; };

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

/** Where a snapshot's ratings come from and the day they are from; null when it has none. A snapshot written
 *  before `eloMeta` existed is told apart by its numbers: our replay writes unrounded ratings, Tennis
 *  Abstract's board has one decimal — and until the board was frozen at the first match it was read again
 *  on every refresh, so such a snapshot's ratings are as old as the snapshot itself: read `afterStart`
 *  if it holds a match that has begun. */
export function eloProvenance(snap: Snapshot): EloMeta | null {
  if (snap.tournament.eloMeta) return snap.tournament.eloMeta;
  const rated = Object.values(snap.players).flatMap((p) => p.elo?.overall ?? []);
  if (!rated.length) return null;
  if (rated.some((v) => Math.round(v * 10) / 10 !== v)) return { source: "replay", asOf: null };
  const begun = Object.values(snap.matches).some((m) => !isUpcoming(m.status));
  return { source: "ta-board", asOf: snap.generatedAt.slice(0, 10), ...(begun && { afterStart: true as const }) };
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
