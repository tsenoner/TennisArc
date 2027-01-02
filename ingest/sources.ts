import type { Tour } from "../src/model";

/** Which upstream provides a tour's player + match CSVs. */
export type Provider = "sackmann" | "tml";

/**
 * Whose PLAYER file a tour reads, which decides its schema. Jeff Sackmann's tennis_atp / tennis_wta repos
 * were taken down in July 2026 (#41, #65) and are not coming back. What replaced them:
 *
 * - TML (stats.tennismylife.org): maintained, in Sackmann's column format. Men's tour seasons, Challengers
 *   and (2007 on) tour-level qualifying; women's tour seasons from 1990, with Sackmann's WTA player ids and
 *   `minutes`. No women's qualifying or ITF. Terms: non-commercial, and the raw files may not be
 *   redistributed, so a cached copy is never committed.
 * - A frozen mirror of Sackmann's repos (github.com/Aneeshers/tennis-sackmann-archive, CC BY-NC-SA, last
 *   updated June 2026), under the original file names: the women's seasons before 1990, the women's
 *   qualifying/ITF files and `wta_players.csv`.
 */
export const PROVIDER: Record<Tour, Provider> = {
  ATP: "tml",
  WTA: "sackmann",
};

export const TML_BASE = "https://stats.tennismylife.org/data";
/** TML's list of its files with their modification times: one small request says what is new. */
export const TML_INDEX_URL = "https://stats.tennismylife.org/api/data-files";
const archiveBase = (tour: Tour): string =>
  `https://raw.githubusercontent.com/Aneeshers/tennis-sackmann-archive/main/${tour.toLowerCase()}`;

/** TML's first women's season, its first men's Challenger and qualifying files, and the archive's last year. */
export const TML_WTA_FROM = 1990;
export const TML_CHALLENGER_FROM = 1978;
export const TML_ATP_QUALI_FROM = 2007;
export const ARCHIVE_LAST_YEAR = 2026;

/** Player metadata CSV (carries birthdate) for a tour. */
export function playersUrl(tour: Tour): string {
  return tour === "ATP" ? `${TML_BASE}/ATP_Database.csv` : `${archiveBase(tour)}/wta_players.csv`;
}

/** Yearly main-draw matches CSV (carries official `minutes` on-court durations). */
export function matchesUrl(tour: Tour, year: number): string {
  if (tour === "ATP") return `${TML_BASE}/${year}.csv`;
  return year >= TML_WTA_FROM ? `${TML_BASE}/${year}_wta.csv` : `${archiveBase(tour)}/wta_matches_${year}.csv`;
}

/**
 * The lower-level files of a tour-season, which the Elo replay reads beside the main draw: none, one or
 * two. Sackmann bundled qualifying and Challengers in one file per season (`qual_chall` for the men,
 * `qual_itf` for the women). For the men TML splits them: `<year>_challenger.csv`, and tour-level
 * qualifying in `atp_quali/<year>_atp_quali.csv`. The women's come from the frozen archive, which ends in
 * 2026: nobody publishes women's qualifying or ITF results after it.
 */
export function qualChallUrls(tour: Tour, year: number): string[] {
  if (tour === "WTA") return year <= ARCHIVE_LAST_YEAR ? [`${archiveBase(tour)}/wta_matches_qual_itf_${year}.csv`] : [];
  return [
    ...(year >= TML_CHALLENGER_FROM ? [`${TML_BASE}/${year}_challenger.csv`] : []),
    ...(year >= TML_ATP_QUALI_FROM ? [`${TML_BASE}/atp_quali/${year}_atp_quali.csv`] : []),
  ];
}

const ARCHIVE_BASE = "https://raw.githubusercontent.com/Aneeshers/tennis-sackmann-archive/main";
/**
 * One tour-year's file with the qualifying of its tour-level events in it (#1). Men: TennisMyLife's
 * `atp_quali` files (2007 on). Women: the frozen mirror of Sackmann's archive, whose `qual_itf` files hold
 * tour-level qualifying beside the ITF circuit and end in spring 2026. Not `qualChallUrl`: that one follows
 * PROVIDER, and the repo it names for the women is gone.
 */
export const qualifyingUrl = (tour: Tour, year: number): string => (tour === "ATP"
  ? `${TML_BASE}/atp_quali/${year}_atp_quali.csv`
  : `${ARCHIVE_BASE}/wta/wta_matches_qual_itf_${year}.csv`);

export class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

/** A tour-season's results CSV on TML, both tours: the file the tour events (1000/500/250) are built from.
 *  Not `matchesUrl`: that one follows PROVIDER, which keeps the women on Sackmann for the slam backfills. */
export const tourResultsUrl = (tour: Tour, year: number): string =>
  `${TML_BASE}/${year}${tour === "WTA" ? "_wta" : ""}.csv`;
/** The events still being played, which the season file may not hold yet. */
export const tourOngoingUrl = (tour: Tour): string =>
  `${TML_BASE}/${tour === "WTA" ? "wta_" : ""}ongoing_tourneys.csv`;

/** GET a text file, throwing an HttpError (`<what> HTTP <status> for <who>`) on any non-2xx answer.
 *  `timeoutMs` bounds the whole request: a server that accepts the connection and then says nothing must
 *  not hold the refresh for ever. */
export async function fetchText(url: string, what: string, who: string, timeoutMs = 30_000): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 TennisArc/1.0" }, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new HttpError(res.status, `${what} HTTP ${res.status} for ${who}`);
  // TML's women's files open with a byte-order mark, which would hide the first column's name.
  return (await res.text()).replace(/^\uFEFF/, "");
}

/** One tour-year's main-draw matches CSV. */
export const fetchMatchesCsv = (tour: Tour, year: number): Promise<string> =>
  fetchText(matchesUrl(tour, year), "matches CSV", `${tour} ${year}`);

/** One tour-year's qualifying CSV. */
export const fetchQualifyingCsv = (tour: Tour, year: number): Promise<string> =>
  fetchText(qualifyingUrl(tour, year), "qualifying CSV", `${tour} ${year}`);
