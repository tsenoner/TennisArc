// Order of play for matches not yet finished: when a slot is worth showing, and how it reads.
import type { Match, Snapshot } from "../model";
import { showsScheduledSlot } from "../model";

/** `resume` marks a slot that is a RESUME time, not a start: the match is suspended, paused
 *  mid-play and held over. Set where the decision is already made (scheduledInfo's suspended
 *  tier), so consumers read the value's own meaning instead of each re-deriving it from status —
 *  the detail panel's wording and the chart's accessible name both hang off this. */
export interface ScheduledInfo { start: number; court: string | null; resume?: true; }

// The precise/nominal split governs HIDE RULES ONLY — display is uniform (formatScheduled shows
// date + provisional time for every tier, viewer-local). PRECISE = the per-event startTimestamp
// override (scheduledPrecise, set at ingest): a real published slot, trusted at any distance —
// SofaScore publishes provisional showpiece slots (semis/final) a week out, and nominal placeholders
// are never flagged (their events carry no fetched startTimestamp — a SofaScore data-shape property;
// see enrich.ts). A precise slot >6h past is stale (the match surely started) and hides. A nominal
// round-day stamp instead survives until its VENUE calendar day (SLAM_TZ) is fully over — a
// rain-slipped round keeps its tag while the feed catches up; an unknown slam uses the UTC day.
const SCHED_STALE_BEHIND_SEC = 6 * 3600;

/** Venue time zone per slam — the nominal tier's hide rule runs on the VENUE calendar day.
 *  Display stays viewer-local by design (see formatScheduled): a converted instant is
 *  always correct; only "is this round's day over" is a venue question. */
const SLAM_TZ: Record<string, string> = {
  "australian-open": "Australia/Melbourne",
  "roland-garros": "Europe/Paris",
  "wimbledon": "Europe/London",
  "us-open": "America/New_York",
};

// One formatter per venue zone, built on first use and kept: Intl.DateTimeFormat construction is
// costly and the caller is per-arc, per-draw, while format() still resolves each date's offset, DST
// included. There are four zones, so the cache is bounded by construction.
const zoneFmt = new Map<string, Intl.DateTimeFormat>();

/** `zone`'s UTC offset (seconds) at epoch-seconds `sec`, via Intl — DST resolves per date. */
function zoneOffsetSec(sec: number, zone: string): number {
  let fmt = zoneFmt.get(zone);
  if (fmt === undefined) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: zone, hourCycle: "h23",
      year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
    });
    zoneFmt.set(zone, fmt);
  }
  const parts = fmt.formatToParts(new Date(sec * 1000));
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) / 1000 - sec;
}

/** Epoch seconds of the venue-local midnight FOLLOWING `sec` — when `sec`'s venue day ends. The
 *  second offset query corrects for a DST transition between `sec` and that midnight (none falls
 *  inside a slam fortnight at the four venues today, but the maths shouldn't rely on it). */
function venueDayEnd(sec: number, zone: string): number {
  const off = zoneOffsetSec(sec, zone);
  const nextLocalMidnight = (Math.floor((sec + off) / 86400) + 1) * 86400; // venue wall-clock as pseudo-UTC
  return nextLocalMidnight - zoneOffsetSec(nextLocalMidnight - off, zone);
}

/** Ms from `nowMs` to the venue's next midnight, when the nominal hide gate flips — or null when the
 *  slam has no zone entry (the UTC fallback applies). */
export function msToVenueMidnight(nowMs: number, slam: string): number | null {
  const zone = SLAM_TZ[slam];
  return zone ? venueDayEnd(Math.floor(nowMs / 1000), zone) * 1000 - nowMs : null;
}

/** A PUBLISHED slot — a real order-of-play time rather than a round-day default: a
 *  `scheduledPrecise` start, or a SUSPENDED match's stamp, which is its resume slot. Both hide by
 *  the same rule (6h past); the nominal tier hides at its venue day-end instead. One predicate, two
 *  readers — scheduledInfo's hide rule and msToNextSchedFlip, whose whole contract is to fire when
 *  that rule flips. Written twice they drift silently: the arc keeps a retired tag and no test fails.
 *  A suspended stamp must NOT vanish the moment it passes — a rain hold slips routinely and the arc
 *  has nothing else to say, so blanking it there recreates the "reads as a withdrawal" cell this
 *  path exists to prevent; what it MEANS travels on ScheduledInfo.resume instead. */
const isPublishedSlot = (m: Match): boolean => m.status === "suspended" || m.scheduledPrecise === true;

/** Ms from `nowMs` until the next PUBLISHED slot (precise or resume) goes stale — the moment
 *  `scheduledInfo` starts returning null for it, 6h past its start. Null when none is pending.
 *  The nominal tier needs no entry here: it flips at the venue midnight (msToVenueMidnight).
 *  Without this the flip has nothing to redraw it — the live poll skips an unchanged patch, and a
 *  still-paused match produces an identical one every tick — so a long-lived tab keeps showing a
 *  slot the hide rule has already retired. */
export function msToNextSchedFlip(snap: Snapshot, nowMs: number): number | null {
  const nowSec = Math.floor(nowMs / 1000);
  let earliest = Infinity;
  for (const m of Object.values(snap.matches)) {
    // nominal slots are skipped: the venue-midnight timer owns their flip
    if (m.scheduledStart == null || !showsScheduledSlot(m.status) || !isPublishedSlot(m)) continue;
    const stale = m.scheduledStart + SCHED_STALE_BEHIND_SEC;
    if (stale > nowSec) earliest = Math.min(earliest, stale);
  }
  return earliest === Infinity ? null : earliest * 1000 - nowMs;
}

/** The order-of-play info to display for a not-yet-played match, or null when there is nothing
 *  trustworthy to show. `nowSec` is the WALL-CLOCK reference (Unix seconds) — never derive it from
 *  the snapshot's generatedAt, which can lag hours when the refresh wedges. `slam` (the snapshot's
 *  slam key) selects the venue zone for the nominal tier's day-end; omitted/unknown → UTC proxy. */
export function scheduledInfo(m: Match, nowSec: number, slam?: string): ScheduledInfo | null {
  if (!showsScheduledSlot(m.status) || m.scheduledStart == null) return null; // walkover/retired never leak a time
  if (isPublishedSlot(m)) {
    if (m.scheduledStart < nowSec - SCHED_STALE_BEHIND_SEC) return null; // lingers 6h past, then stale
  } else if (nowSec >= m.scheduledStart) { // a slot still ahead can't have outlived its venue day
    const zone = slam ? SLAM_TZ[slam] : undefined;
    const dayEnd = zone ? venueDayEnd(m.scheduledStart, zone)
      : (Math.floor(m.scheduledStart / 86400) + 1) * 86400;
    if (nowSec >= dayEnd) return null; // nominal: its venue day is over
  }
  const info: ScheduledInfo = { start: m.scheduledStart, court: m.scheduledCourt ?? null };
  if (m.status === "suspended") info.resume = true;
  return info;
}

/** Ms from `nowMs` until any displayed slot can next change on the clock alone, so a long-lived tab
 *  knows when to redraw: the viewer's LOCAL midnight rolls "Today"/"Tmrw" over, the VENUE's midnight
 *  retires nominal slots, and a published slot goes stale at its own time. */
export function msToNextSchedChange(snap: Snapshot | undefined, slam: string, nowMs: number): number {
  const utcMidnight = (Math.floor(nowMs / 86_400_000) + 1) * 86_400_000;
  return Math.min(
    startOfLocalDay(new Date(nowMs), 1) - nowMs,
    msToVenueMidnight(nowMs, slam) ?? utcMidnight - nowMs, // unknown slam: UTC fallback
    (snap && msToNextSchedFlip(snap, nowMs)) ?? Infinity,
  );
}

// Order-of-play formatters, built once at module load (Intl.DateTimeFormat construction is costly;
// the zone is fixed per session, and each date's UTC offset — incl. DST — is still resolved at
// format() time). All viewer-local: see formatScheduled for the one-coherent-timestamp rationale.
const SCHED_TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
const SCHED_DAY = new Intl.DateTimeFormat("en-GB", { weekday: "short" });
const SCHED_DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

/** Local-midnight epoch ms for `d`, shifted by `dayOffset` calendar days. The Date constructor
 *  normalises the day overflow, so the result is DST-correct where naive ±86 400 000 arithmetic
 *  is not. */
function startOfLocalDay(d: Date, dayOffset = 0): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + dayOffset).getTime();
}

/** Whole viewer-local calendar-day difference (compares local midnights — DST-safe, no 24h buckets). */
function localDayDiff(start: number, nowSec: number): number {
  return Math.round((startOfLocalDay(new Date(start * 1000)) - startOfLocalDay(new Date(nowSec * 1000))) / 86_400_000);
}

/** Relative-day word for a slot, or null when none applies (past day or >6 days out — a bare
 *  weekday for yesterday would read as NEXT week, so those fall through to the absolute date). */
function relativeDay(start: number, nowSec: number, full: boolean): string | null {
  const d = localDayDiff(start, nowSec);
  if (d === 0) return "Today";
  if (d === 1) return full ? "Tomorrow" : "Tmrw";
  if (d >= 2 && d <= 6) return SCHED_DAY.format(new Date(start * 1000));
  return null;
}

/** The space-adaptive forms of one order-of-play tag, richest to shortest: `full` carries the
 *  calendar date ("Mon 6 Jul 12:00"), `base` is the compact shape ("Mon 12:00" / "12 Jul 17:00"),
 *  `short` the day/date alone ("Mon" / "12 Jul") — the fit ladder's last resort. Built by
 *  formatScheduledArc so renderers never parse tag strings back apart. */
export interface ArcSched {
  base: string; full: string; short: string;
  /** The slot is a RESUME time, not a start (a suspended match, held over) — carried from
   *  ScheduledInfo.resume. It tints the tag amber to match its arc's outline and adds
   *  the word "resumes" to the chart's accessible name; the on-arc TEXT stays compact either way. */
  resume?: true;
}

/** The arc-tag forms for one slot (see ArcSched): `base` IS formatScheduled's compact shape —
 *  delegated so the arc tags and the strip/detail tags can never drift apart — with `full`
 *  adding the calendar date and `short` keeping the day/date word alone. */
export function formatScheduledArc(start: number, nowSec: number): ArcSched {
  const date = new Date(start * 1000);
  const word = relativeDay(start, nowSec, false);
  const dateStr = SCHED_DATE.format(date);
  return {
    base: formatScheduled(start, null, { nowSec }),
    full: `${word ?? SCHED_DAY.format(date)} ${dateStr} ${SCHED_TIME.format(date)}`,
    short: word ?? dateStr,
  };
}

/** An order-of-play slot for a not-yet-played match — ONE format for every tier, chosen by
 *  temporal distance alone (precise vs nominal stamps differ only in scheduledInfo's hide
 *  rules, never in shape): compact "Today 15:40" / "Tmrw 13:40" / "Sun 13:40" within the
 *  relative-word week, "12 Jul 17:00" beyond it; full adds the calendar date — "Tomorrow
 *  3 Jul, 13:40". Everything renders in the VIEWER's zone: with a clock time always shown,
 *  the whole tag is one coherent local timestamp. Nominal times are SofaScore's round-day
 *  defaults until the real order of play lands — provisional, but exactly what SofaScore
 *  itself displays. `nowSec` is the wall-clock reference. Returns plain text with the court
 *  unescaped — escape at the HTML boundary. */
export function formatScheduled(start: number, court: string | null, opts: { nowSec: number; full?: boolean }): string {
  const date = new Date(start * 1000);
  const word = relativeDay(start, opts.nowSec, opts.full ?? false);
  const time = SCHED_TIME.format(date);
  const when = opts.full
    ? `${word ? `${word} ` : ""}${SCHED_DATE.format(date)}, ${time}`
    : `${word ?? SCHED_DATE.format(date)} ${time}`;
  return court ? `${when} · ${court}` : when;
}
