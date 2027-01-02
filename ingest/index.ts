import { type Snapshot, type Tour, isUpcoming, snapshotPath } from "../src/model";
import { DRAW_SIZE, SLAMS, activeSlam, backfillTargets, drawDueAt, inEventWindow, slamConfig, type SlamConfig } from "./config";
import { drawGap, entrantIds, isOverdue } from "./draw-ready";
import { openContext, fetchTournament, resolveSeasonId, fetchTeamCountry } from "./sofascore";
import { normalizeCuptrees } from "./normalize";
import { enrichMatch, carryForwardCountries, carryForwardSuspended, fillMissingCountries } from "./enrich";
import { fetchElo, freezeElo } from "./elo";
import { liveReplay, replayAttempts, toppedUpSince } from "./elo-live";
import { fetchPlayers, applyBirthdates } from "./players";
import { writeManifest } from "./reindex";
import { readSnapshot, writeSnapshot } from "./snapshots";

type Page = Awaited<ReturnType<typeof openContext>>["page"];

/** A tour that produced nothing to publish because the draw simply isn't up yet — the expected
 *  outcome of the window opening ahead of the draw release, and NOT a failure. Returned rather than
 *  thrown so the caller reads a discriminant instead of sniffing an error class: `drawGap` already
 *  decides benign-vs-real, and re-encoding that as an Error subclass only risks losing it (the
 *  `{ cause: err }` wrap below would erase it, turning every pre-draw cycle into a red ping). */
interface DrawNotReady { notReady: string }

/** Scrape one tour of one edition into a complete snapshot, or say why there is nothing to publish. */
async function ingestTour(cfg: SlamConfig, tour: Tour, now: Date): Promise<Snapshot | DrawNotReady> {
  const label = `${cfg.slam} ${tour}`;
  const utId = cfg.unitournament[tour];
  const nowSec = Math.floor(now.getTime() / 1000);
  const clock = { nowSec, drawDueSec: Math.floor(drawDueAt(cfg) / 1000) };
  const { browser, page } = await openContext();
  try {
    let seasonId: number | null;
    try {
      seasonId = await resolveSeasonId(page, utId, cfg.year);
    } catch (err) {
      // Name the edition being asked for before the stack: after a season rollover the likeliest
      // cause is that the id has rotted under this tour, and that is invisible in `pickSeasonId`'s
      // message alone. The original error rides along as the cause — it may equally be a Cloudflare
      // block. A season that merely isn't published YET does not come through here; it returns null.
      throw new Error(
        `${label}: could not resolve the SofaScore ${cfg.year} season for uniqueTournament ${utId}`,
        { cause: err },
      );
    }
    // No season for this year, on a list that loaded fine: the edition isn't up yet. The window
    // opens well before SofaScore creates it, so for the lead-in this is the expected state and the
    // cycle is a benign no-op. Past `drawBy` the edition is overdue and this becomes a real failure
    // — without that split, a wide `from` would mean either days of false alarms every season, or a
    // blind spot exactly as wide as the lead-in.
    if (seasonId === null) {
      const msg = `${label}: SofaScore has no ${cfg.year} season for uniqueTournament ${utId}`;
      if (isOverdue(clock)) {
        throw new Error(`${msg} — overdue (the draw was due ${new Date(drawDueAt(cfg)).toISOString().slice(0, 10)})`);
      }
      return { notReady: `${msg} yet — still in the lead-in, keeping last-good` };
    }
    const raw = await fetchTournament(page, utId, seasonId);
    const snap = normalizeCuptrees(raw.cuptrees, {
      tour, slam: cfg.slam, name: cfg.name, year: cfg.year, surface: cfg.surface,
      sofaUniqueTournamentId: utId, sofaSeasonId: seasonId, drawSize: DRAW_SIZE,
    });
    // Is there a draw at all? Checked here, before the enrichment fetches (Elo, birthdates, every
    // not-yet-played entrant's country) and before anything is written. The window deliberately
    // opens ahead of the draw release, so an unpublished bracket is the normal state for the first
    // cycles of a Slam and publishSlam counts it as "nothing to do"; the same shape once the
    // edition is under way is a real regression and is thrown as an ordinary failure.
    const gap = drawGap(snap, DRAW_SIZE, clock);
    if (gap) {
      const msg = `${label}: ${gap.reason} — keeping last-good`;
      if (!gap.benign) throw new Error(msg);
      return { notReady: msg };
    }
    for (const match of Object.values(snap.matches)) {
      const event = match.sofaEventId == null ? undefined : raw.events.get(match.sofaEventId);
      if (event) snap.matches[match.id] = enrichMatch(match, event.detail, event.stats, snap.players, nowSec);
    }
    // The snapshot this one replaces, read once for both passes that build on it. Missing on the first
    // run of an edition, and anything unreadable is as good as missing.
    const prior = await readSnapshot(snapshotPath(tour, cfg.year, cfg.slam)).catch(() => null);
    await attachElo(snap, prior, label, now);
    await attachBirthdates(snap, label);
    await carryForward(snap, prior, label, page);
    snap.generatedAt = now.toISOString();
    return snap;
  } finally {
    await browser.close();
  }
}

/** Give the snapshot its ratings: the ones already published, then our own replay of the match history
 *  (elo-live.ts) before the first ball, and Tennis Abstract's board only where `freezeElo` still lets it in
 *  as the last resort. Replay and board are *current* ratings, so they are offered to an edition only
 *  while `now` is inside that edition's own window — the calendar year is not enough, since a backfill of
 *  January's slam in September would be stamped with September's ratings. */
async function attachElo(snap: Snapshot, prior: Snapshot | null, label: string, now: Date): Promise<void> {
  const inWindow = inEventWindow(snap.tournament.slam, snap.tournament.year, now);
  const tried = replayAttempts(snap);
  const { carried, board, reason, matched, unmatched, replay, replayReason, replayMatched } = await freezeElo(snap, prior, {
    now,
    inWindow,
    loadBoard: () => fetchElo(snap.tour),
    loadReplay: (cutoff) => liveReplay(snap, now, cutoff),
    tried,
    newRows: () => toppedUpSince(snap.tour, now, tried.at()),
  });
  const kept = `${carried} rating(s) kept from the last snapshot`;
  const meta = snap.tournament.eloMeta;
  if (replay === "applied" || replay === "filled") {
    console.log(`${label}: ELO ${replay} ${replayMatched} from our own replay as of ${meta?.asOf} — ${kept}`);
    return;
  }
  if (replay === "fresh") { console.log(`${label}: ELO already replayed today (as of ${meta?.asOf}) — ${kept}`); return; }
  // One warning that says why there is no replay and what stands in for it; the line after it is the
  // fallback's own account, as it was before there was a replay.
  if (replay === "unusable") {
    const fallback = board === "applied" || board === "filled" ? "Tennis Abstract's board" : "the ratings already published";
    console.warn(`${label}: ELO replay not used (${replayReason}) — falling back to ${fallback}`);
  }
  if (board === "rejected") console.warn(`${label}: ELO board not used (${reason}) — ${kept}`);
  else if (board === "skipped") console.log(`${label}: ELO board not read (${reason}) — ${kept}`);
  else console.log(`${label}: ELO ${board} ${matched}/${matched + unmatched} from the board (${unmatched} unmatched) — ${kept}`);
}

async function attachBirthdates(snap: Snapshot, label: string): Promise<void> {
  try {
    const { matched, unmatched } = applyBirthdates(snap.players, await fetchPlayers(snap.tour));
    console.log(`${label}: birthdates matched ${matched} (${unmatched} unmatched)`);
  } catch (err) {
    console.warn(`${label}: birthdate enrichment skipped:`, err);
  }
}

/** Fill in what this scrape can't know from the snapshot it replaces — countries of entrants yet to
 *  play, and which matches were once suspended — then look the remaining countries up off the team
 *  (see enrich.ts for the rules of each). Runs after the matches are enriched, so fresh detail wins,
 *  and after the draw gate, so a refresh that gets discarded doesn't pay for the lookups; those are
 *  paced like fetchTournament's to avoid provoking 429s. */
async function carryForward(snap: Snapshot, prior: Snapshot | null, label: string, page: Page): Promise<void> {
  const { all: entrants, unplayed } = entrantIds(snap);
  const carried = carryForwardCountries(snap.players, prior?.players ?? null, unplayed);
  const suspended = carryForwardSuspended(snap.matches, prior?.matches ?? null);
  if (suspended) console.log(`${label}: ${suspended} suspension flag(s) carried forward`);
  if (prior?.qualifying) snap.qualifying = prior.qualifying; // written by backfill-qualifying.ts: a scrape has none, so the prior one is kept
  const { filled, missing } = await fillMissingCountries(
    snap.players,
    async (teamId) => { const c = await fetchTeamCountry(page, teamId); await page.waitForTimeout(60); return c; },
    entrants,
  );
  if (carried || missing) console.log(`${label}: countries ${carried} reused, ${filled}/${missing} fetched`);
}

/**
 * Ingest both tours of one edition into snapshot files; return how many were published plus how many
 * failed for a reason OTHER than "the draw isn't published yet". The two must stay distinguishable
 * because they mean opposite things about the system: a window that opened ahead of the draw release is
 * it working as designed, while a missing season, a rotted id or a dead network is the failure the
 * dead-man ping exists to surface. The caller reads `broken` only when NOTHING published — a tour that
 * fails while the other succeeds still exits 0, as it always has (partial-failure exit codes are issue
 * #207).
 */
async function publishSlam(cfg: SlamConfig, now: Date): Promise<{ published: number; broken: number }> {
  let published = 0, broken = 0;
  for (const tour of ["ATP", "WTA"] as const) {
    try {
      const snap = await ingestTour(cfg, tour, now);
      if ("notReady" in snap) { console.log(`ingest ${cfg.slam} ${tour} skipped: ${snap.notReady}`); continue; }
      const file = snapshotPath(tour, cfg.year, cfg.slam);
      await writeSnapshot(file, snap);
      published++;
      const played = Object.values(snap.matches).filter((m) => !isUpcoming(m.status)).length;
      console.log(`wrote ${file}: ${Object.keys(snap.matches).length} matches (${played} played)`);
    } catch (err) {
      broken++;
      console.error(`ingest ${cfg.slam} ${tour} failed (keeping last-good):`, err);
    }
  }
  return { published, broken };
}

/** Re-scrape past editions. Ignores failures on purpose: a sweep tolerates editions SofaScore has no
 *  usable draw for (e.g. the missing 2011 ATP US Open) and keeps going. */
async function backfill(years: string, slams: string | undefined): Promise<void> {
  const editions = backfillTargets(years, slams);
  if (!editions.length) {
    // A backfill was asked for and expanded to nothing — a mistyped year or slam key, both of which
    // `backfillTargets` drops silently. Falling through would run the LIVE path instead: a request
    // to re-fetch 2019 would quietly scrape and republish whatever slam is on right now.
    console.error(
      `BACKFILL_YEARS="${years}"` + (slams ? ` BACKFILL_SLAMS="${slams}"` : "") +
      ` matched no edition (known slams: ${Object.keys(SLAMS).join(", ")}) — refusing to fall through to the live refresh`,
    );
    process.exitCode = 1;
    return;
  }
  const now = new Date();
  for (const { year, slam } of editions) {
    console.log(`backfill: ${slam} (${year})`);
    await publishSlam(slamConfig(slam, year), now);
  }
  await writeManifest();
}

async function main(): Promise<void> {
  const { BACKFILL_YEARS, BACKFILL_SLAMS } = process.env;
  if (BACKFILL_YEARS) return backfill(BACKFILL_YEARS, BACKFILL_SLAMS);

  const active = activeSlam();
  if (!active) {
    console.log("no Slam in progress — skipping refresh (between tournaments, data unchanged)");
    return;
  }
  const cfg = slamConfig(active.slam, active.year);
  console.log(`tracking slam: ${cfg.slam} (${cfg.year})`);
  const { published, broken } = await publishSlam(cfg, new Date());
  if (published) return writeManifest();
  if (!broken) {
    // Both tours reported an unpublished draw. The window opens ahead of the draw release on
    // purpose, so this is a normal pre-tournament cycle: exit 0, leaving the dead-man ping green
    // and letting publish-data.sh carry forward and reindex as usual.
    console.log(`${cfg.slam} ${cfg.year}: no published draw yet — nothing to refresh this cycle`);
    return;
  }
  // Inside an open window with nothing publishable and a real error: fail loudly so the runner
  // pings /fail. The likeliest cause after a season rollover is that SofaScore has no season for
  // this year under these ids, which is invisible from the alert alone — so name them.
  console.error(
    `no tour published for ${cfg.slam} ${cfg.year} inside its active window (${broken} failed). ` +
    `If this persists, check that SofaScore publishes a ${cfg.year} season for uniqueTournament ` +
    `${cfg.unitournament.ATP} (ATP) / ${cfg.unitournament.WTA} (WTA).`,
  );
  process.exitCode = 1;
}

main().catch((err) => { console.error("ingest failed:", err); process.exitCode = 1; });
