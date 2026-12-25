import type { Tour } from "../src/model";
import type { EloConfig, LayoffDock } from "./historical-elo";
import { RET_ELO_ERA_START } from "./elo-rows";

// The constants of the TA-calibrated engine. Tennis Abstract (TA) publishes neither its seeds nor its code,
// so the seeds are fitted against its board and the dock follows Sackmann's published description.
// Derivation and residuals: docs/elo-investigation-findings.md.

/**
 * TA's published board ALREADY docks a currently-absent player: ~100 Elo at 8 active-season weeks out,
 * rising to ~150 at ~1 year, but ONLY for players who were rated >= 1900 (Sackmann tuned the curve on that
 * cohort). It is a display-time component that is normally on: the penalties "bring down the current Elo
 * ratings of the players who are in the middle of long breaks", and during COVID he had to explicitly
 * *suspend* "that penalty" board-wide.
 *
 * Two things not to "fix": there is ONE curve for both tours (a per-gender scale was tried and is
 * overfitting), and the >= 1900 gate must stay (without it the dock hits players TA leaves alone).
 * Judge changes by per-player residual or median, NEVER by the mean, which the absent tail dominates.
 */
export const TA_LAYOFF_DOCK: LayoffDock = {
  triggerDays: 56, // ~8 active-season weeks
  minPenalty: 100, // Elo dock at the trigger (Sackmann: "eight-week break ... drop of 100 Elo points")
  maxPenalty: 150, // Elo dock at >= maxDays (Sackmann: "not-quite-one-year break ... drop of 150 points")
  maxDays: 365, // active-season days at which the dock plateaus
  ratingFloor: 1900, // dock only players rated >= this pre-layoff (Sackmann's tuning cohort)
  recoveryMatches: 20, // boosted-K window after a return (Sackmann: "back to 1x over the next 20 matches")
  recoveryMult: 1.5, // peak K-multiplier on the first match back (Sackmann: "increase ... by a factor of 1.5")
  comebackResetYears: 2, // serial layoffs within 2yr of the last comeback combine (Sackmann's verbatim rule)
  suspendFrom: 20200301, // COVID shutdown — Sackmann suspended the absence penalty board-wide (2021-03-08)
  suspendTo: 20211231, // "until things are a bit more normal" — the disrupted 2020-2021 seasons
};

export const seedConfig = (seedTour: number, seedSub: number): EloConfig => ({
  seedFor: (level, round) => (level === "C" || /^Q/.test(round) ? seedSub : seedTour),
  dock: TA_LAYOFF_DOCK,
  retEraStart: RET_ELO_ERA_START,
});

/**
 * Entrant seeds, fitted by research/elo/calibrate.ts: a player debuting at a Challenger (level "C") or in
 * qualifying (round "Q*") starts at the lower one (TA's "low 1200s"), everyone else at the higher. The split
 * matters: a single seed fits far worse.
 */
export const ELO_CONFIG: Record<Tour, EloConfig> = {
  ATP: seedConfig(1400, 1200),
  WTA: seedConfig(1350, 1130),
};
