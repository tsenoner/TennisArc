export interface SofaSeason { id: number; year?: string }

/**
 * The SofaScore seasonId for `year`.
 *
 * Returns `null` — rather than throwing — when the list simply doesn't have that year. That is not a
 * failure: during a Slam's lead-in the edition genuinely does not exist upstream yet, and the caller
 * decides whether that is expected (before `drawBy`) or an alarm (after it). An EMPTY list is different and still throws: a uniqueTournament id that returns
 * no seasons at all has rotted, and nothing about the calendar makes that benign.
 */
export function pickSeasonId(seasons: SofaSeason[], year: number): number | null {
  if (!seasons.length) throw new Error("no seasons");
  return seasons.find((s) => Number(s.year) === year)?.id ?? null;
}
