import { TIERS, tierOf, type AvailableSlam, type SlamIndex, type SlamStatus, type Tier, type Tour } from "./model";

export const SLAM_ORDER = ["australian-open", "roland-garros", "wimbledon", "us-open"] as const;
/** The four Grand Slams: their names, their short names, and the day of the year each usually starts
 *  ("MM-DD"), which places an edition whose manifest entry has no dates. */
const SLAM_FACTS: Record<string, { name: string; abbr: string; usual: string }> = {
  "australian-open": { name: "Australian Open", abbr: "AO", usual: "01-15" },
  "roland-garros": { name: "Roland Garros", abbr: "RG", usual: "05-25" },
  wimbledon: { name: "Wimbledon", abbr: "Wim", usual: "07-01" },
  "us-open": { name: "US Open", abbr: "USO", usual: "08-28" },
};

export interface SlamSlot { slam: string; name: string; abbr: string; entry: AvailableSlam | null; }

/** The day an event starts, ISO: its own `start`, else a Grand Slam's usual day of that year. An event with
 *  neither sorts to the end of its year. */
export const startDay = (e: Pick<AvailableSlam, "year" | "slam" | "start">): string =>
  e.start ?? `${e.year}-${SLAM_FACTS[e.slam]?.usual ?? "12-31"}`;

const tierRank = (e: { tier?: Tier }): number => TIERS.indexOf(tierOf(e));
/** Latest first; of two that start the same day, the higher tier. */
const byRecency = (a: AvailableSlam, b: AvailableSlam): number =>
  startDay(b).localeCompare(startDay(a)) || tierRank(a) - tierRank(b);
/** Earliest first: the order of a season's calendar. */
const byCalendar = (a: AvailableSlam, b: AvailableSlam): number =>
  startDay(a).localeCompare(startDay(b)) || tierRank(a) - tierRank(b) || a.name.localeCompare(b.name);

/** Distinct years (descending) that have at least one draw for the tour. */
export function availableYears(index: SlamIndex, tour: Tour): number[] {
  const years = new Set(index.slams.filter((s) => s.tour === tour).map((s) => s.year));
  return [...years].sort((a, b) => b - a);
}

/** The four slam slots for a year (calendar order), each with its manifest entry or null. */
export function slamsForYear(index: SlamIndex, year: number, tour: Tour): SlamSlot[] {
  return SLAM_ORDER.map((slam) => ({
    slam,
    name: SLAM_FACTS[slam].name, abbr: SLAM_FACTS[slam].abbr,
    entry: index.slams.find((s) => s.tour === tour && s.year === year && s.slam === slam) ?? null,
  }));
}

/** A year's tournaments other than the Grand Slams, in the order they are played. */
export function tourEventsForYear(index: SlamIndex, year: number, tour: Tour): AvailableSlam[] {
  return index.slams.filter((s) => s.tour === tour && s.year === year && tierOf(s) !== "slam").sort(byCalendar);
}

/** Why a Grand Slam has no draw in a year: later than anything the tour has is still to come; the rest is a
 *  gap (2020 had no Wimbledon). */
export function missingSlam(index: SlamIndex, tour: Tour, year: number, slam: string): "Not played yet" | "No draw" {
  const latest = index.slams.filter((s) => s.tour === tour).map(startDay).sort().pop() ?? "";
  return startDay({ year, slam }) > latest ? "Not played yet" : "No draw";
}

/** One draw's manifest entry, or undefined when the manifest has none. */
export function entryFor(
  index: SlamIndex | undefined, draw: { tour: Tour; year: number; slam: string },
): AvailableSlam | undefined {
  return index?.slams.find((s) => s.tour === draw.tour && s.year === draw.year && s.slam === draw.slam);
}

/** Manifest status of one draw, or undefined when the entry is absent. */
export const statusFor = (
  index: SlamIndex | undefined, draw: { tour: Tour; year: number; slam: string },
): SlamStatus | undefined => entryFor(index, draw)?.status;

/** A draw's name, whole and short: a Grand Slam has an abbreviation, any other event only its name. */
export function eventNames(index: SlamIndex | undefined, draw: { tour: Tour; year: number; slam: string }): { name: string; abbr: string } {
  const slam = SLAM_FACTS[draw.slam];
  if (slam) return slam;
  const name = entryFor(index, draw)?.name ?? "Tournament";
  return { name, abbr: name };
}

/** Default selection for a tour. A week has several events in play at once, and a small one must not take
 *  the front page from a big one: the most recent LIVE draw of the highest tier in play, else the most
 *  recent complete Grand Slam, else the most recent of anything. */
export function pickDefaultSlam(index: SlamIndex, tour: Tour): { year: number; slam: string } | null {
  const mine = index.slams.filter((s) => s.tour === tour);
  const live = mine.filter((s) => s.status === "live");
  const top = Math.min(...live.map(tierRank));
  const pick =
    live.filter((s) => tierRank(s) === top).sort(byRecency)[0] ??
    mine.filter((s) => s.status === "complete" && tierOf(s) === "slam").sort(byRecency)[0] ??
    [...mine].sort(byRecency)[0];
  return pick ? { year: pick.year, slam: pick.slam } : null;
}

/** The wanted edition when the tour has it, else the tour's default — null only when it has none. */
export function pickSlam(
  index: SlamIndex, tour: Tour, year?: number, slam?: string,
): { year: number; slam: string } | null {
  return year != null && slam != null && statusFor(index, { tour, year, slam })
    ? { year, slam }
    : pickDefaultSlam(index, tour);
}
