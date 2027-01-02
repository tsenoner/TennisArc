import type { Tour } from "../src/model";

/** Which upstream provides a tour's player + match CSVs. */
export type Provider = "sackmann" | "tml";

/**
 * Player/match data provider per tour. Jeff Sackmann's tennis_atp / tennis_wta repos went 404
 * ~2026-07-02 (#41), silently killing birthdate enrichment (every live ingest) plus the duration /
 * seed / finals / Elo-calibration backfills. TML (stats.tennismylife.org) is a near-live ATP mirror
 * that reuses Sackmann's column names, so ATP is repointed there. WTA has no equivalent mirror, so
 * it stays on Sackmann and degrades gracefully — fetchPlayers' 404 is caught and birthdates stay
 * null — until tennis_wta returns. When the Sackmann repos come back, flip a tour to "sackmann" here.
 */
export const PROVIDER: Record<Tour, Provider> = {
  ATP: "tml",
  WTA: "sackmann",
};

const sackmannBase = (tour: Tour): string =>
  `https://raw.githubusercontent.com/JeffSackmann/tennis_${tour.toLowerCase()}/master`;
const TML_BASE = "https://stats.tennismylife.org/data";

/** Player metadata CSV (carries birthdate) for a tour. */
export function playersUrl(tour: Tour): string {
  return PROVIDER[tour] === "tml"
    ? `${TML_BASE}/ATP_Database.csv`
    : `${sackmannBase(tour)}/${tour.toLowerCase()}_players.csv`;
}

/** Yearly main-draw matches CSV (carries official `minutes` on-court durations). */
export function matchesUrl(tour: Tour, year: number): string {
  return PROVIDER[tour] === "tml"
    ? `${TML_BASE}/${year}.csv`
    : `${sackmannBase(tour)}/${tour.toLowerCase()}_matches_${year}.csv`;
}

/**
 * Qualifying + challenger matches CSV — used only by the offline Elo-calibration backfills, which
 * already fail soft (404 → null / caught). Sackmann bundles quali + challenger into one file
 * (`qual_chall` for ATP, `qual_itf` for WTA); TML publishes challengers as `<year>_challenger.csv`
 * (its qualifying rows are in files of their own, `qualifyingUrl` below, which the calibration does not
 * read: TML-sourced ATP calibration omits quallies).
 */
export function qualChallUrl(tour: Tour, year: number): string {
  if (PROVIDER[tour] === "tml") return `${TML_BASE}/${year}_challenger.csv`;
  const stem = tour === "ATP" ? "qual_chall" : "qual_itf";
  return `${sackmannBase(tour)}/${tour.toLowerCase()}_matches_${stem}_${year}.csv`;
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
 *  `timeoutMs` bounds the whole request for a caller that runs unattended (the default waits as long as
 *  the host does, which is what the backfills have always done). */
export async function fetchText(url: string, what: string, who: string, timeoutMs?: number): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 TennisArc/1.0" },
    ...(timeoutMs && { signal: AbortSignal.timeout(timeoutMs) }),
  });
  if (!res.ok) throw new HttpError(res.status, `${what} HTTP ${res.status} for ${who}`);
  return res.text();
}

/** One tour-year's main-draw matches CSV. */
export const fetchMatchesCsv = (tour: Tour, year: number): Promise<string> =>
  fetchText(matchesUrl(tour, year), "matches CSV", `${tour} ${year}`);

/** One tour-year's qualifying CSV. */
export const fetchQualifyingCsv = (tour: Tour, year: number): Promise<string> =>
  fetchText(qualifyingUrl(tour, year), "qualifying CSV", `${tour} ${year}`);
