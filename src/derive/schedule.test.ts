import { describe, expect, it } from "vitest";
import { formatScheduled, msToNextSchedChange, scheduledInfo } from "./schedule";
import { match } from "../fixtures/entities";
import type { Match, Snapshot } from "../model";

const schedMatch = (o: Partial<Match> = {}): Match => match({ id: "1-0", roundIndex: 1, sofaEventId: 1, ...o });

describe("scheduledInfo", () => {
  const DAY = 86400;
  const NOW = 20_000 * DAY + 12 * 3600; // noon UTC on an arbitrary day — pure arithmetic either way

  it("suspended: a FUTURE slot is the resume time → shown, and FLAGGED as a resume", () => {
    // `resume` is what lets the detail wording and the chart's accessible name say "resumes"
    // without either of them re-deriving it from status.
    expect(scheduledInfo(schedMatch({ status: "suspended", scheduledStart: NOW + 3600, scheduledPrecise: true, scheduledCourt: "Court 12" }), NOW))
      .toEqual({ start: NOW + 3600, court: "Court 12", resume: true });
  });
  it("a start time is never flagged as a resume", () => {
    expect(scheduledInfo(schedMatch({ scheduledStart: NOW + 3600, scheduledPrecise: true }), NOW))
      .toEqual({ start: NOW + 3600, court: null });
  });
  it("suspended: a slot that has JUST PASSED still shows — a rain hold slips, and blanking the arc there is the bug", () => {
    // Real shape (US Open 2026): resume slot 18:30, still paused at 18:39. Hiding it left an amber
    // arc with no text — indistinguishable from a withdrawal, which is what this path exists to stop.
    expect(scheduledInfo(schedMatch({ status: "suspended", scheduledStart: NOW - 540, scheduledPrecise: true }), NOW))
      .toEqual({ start: NOW - 540, court: null, resume: true });
    expect(scheduledInfo(schedMatch({ status: "suspended", scheduledStart: NOW - 540 }), NOW))
      .toEqual({ start: NOW - 540, court: null, resume: true }); // a resume slot lingers whether or not it is flagged precise
  });
  it("suspended: a slot 6h stale is dropped, same rule as any published slot", () => {
    expect(scheduledInfo(schedMatch({ status: "suspended", scheduledStart: NOW - 6 * 3600 - 60 }), NOW)).toBeNull();
  });
  it("precise: flagged slot within 36h → start + court", () => {
    expect(scheduledInfo(schedMatch({ scheduledStart: NOW + 3600, scheduledPrecise: true, scheduledCourt: "Court 2" }), NOW))
      .toEqual({ start: NOW + 3600, court: "Court 2" });
  });

  it("nominal: an UNFLAGGED stamp within 36h still surfaces (hide rules differ, display does not)", () => {
    // The evening-before case: a nominal 11:00 round-day stamp sits inside any window — precision
    // must come from the data source (the per-event override), never clock distance alone.
    expect(scheduledInfo(schedMatch({ scheduledStart: NOW + 20 * 3600 }), NOW))
      .toEqual({ start: NOW + 20 * 3600, court: null });
  });

  it("precise: a flagged stamp surfaces at ANY distance (provisional showpiece slots)", () => {
    // SofaScore publishes real provisional times for semis/finals a week out (scheduledPrecise
    // comes from the data source, not clock distance) — display them instead of degrading to a
    // date-only coarse tag. Nominal placeholders stay coarse because they are never flagged.
    expect(scheduledInfo(schedMatch({ scheduledStart: NOW + 8 * DAY, scheduledPrecise: true }), NOW))
      .toEqual({ start: NOW + 8 * DAY, court: null });
  });

  it("far-future placeholder rounds are shown (coarse), not suppressed", () => {
    expect(scheduledInfo(schedMatch({ status: "notstarted", p1: null, p2: null, scheduledStart: NOW + 5 * DAY }), NOW))
      .toEqual({ start: NOW + 5 * DAY, court: null });
  });

  it("precise slot: just-overdue still shows; >6h past hides", () => {
    expect(scheduledInfo(schedMatch({ scheduledStart: NOW - 1800, scheduledPrecise: true }), NOW))
      .toEqual({ start: NOW - 1800, court: null });
    expect(scheduledInfo(schedMatch({ scheduledStart: NOW - 7 * 3600, scheduledPrecise: true }), NOW)).toBeNull();
  });

  it("coarse slot survives hours past its stamp but drops once its day is over (no slam: UTC fallback)", () => {
    expect(scheduledInfo(schedMatch({ scheduledStart: NOW - 11 * 3600 }), NOW))     // 01:00 today UTC — day not over
      .toEqual({ start: NOW - 11 * 3600, court: null });
    expect(scheduledInfo(schedMatch({ scheduledStart: NOW - 13 * 3600 }), NOW)).toBeNull(); // 23:00 yesterday UTC
  });

  it("nominal hide gate runs on the VENUE day when the slam is known — far-west venue (US Open)", () => {
    // Nominal 11:00 New York = 15:00 UTC. The stamp's UTC day ends at 20:00 NY the same evening —
    // the venue rule must keep the tag through the venue evening and drop it at venue midnight.
    const start = Date.UTC(2026, 8, 1, 15) / 1000;               // 1 Sep 2026 11:00 EDT
    const utcEve = Date.UTC(2026, 8, 2, 1) / 1000;               // 21:00 EDT 1 Sep — UTC day already over
    const pastMidnight = Date.UTC(2026, 8, 2, 5) / 1000;         // 01:00 EDT 2 Sep — venue day over
    expect(scheduledInfo(schedMatch({ scheduledStart: start }), utcEve, "us-open"))
      .toEqual({ start, court: null });
    expect(scheduledInfo(schedMatch({ scheduledStart: start }), utcEve)).toBeNull(); // UTC proxy hides early
    expect(scheduledInfo(schedMatch({ scheduledStart: start }), pastMidnight, "us-open")).toBeNull();
  });

  it("nominal hide gate runs on the VENUE day when the slam is known — far-east venue (AO)", () => {
    // Nominal 11:00 Melbourne (AEDT, UTC+11) = 00:00 UTC. The venue day ends at 13:00 UTC —
    // the UTC proxy would keep the tag lingering ~11h into the next venue morning.
    const start = Date.UTC(2027, 0, 20, 0) / 1000;               // 20 Jan 2027 11:00 AEDT
    const nextVenueMorning = Date.UTC(2027, 0, 20, 14) / 1000;   // 01:00 AEDT 21 Jan — venue day over
    expect(scheduledInfo(schedMatch({ scheduledStart: start }), nextVenueMorning, "australian-open")).toBeNull();
    expect(scheduledInfo(schedMatch({ scheduledStart: start }), nextVenueMorning)) // UTC proxy lingers
      .toEqual({ start, court: null });
    expect(scheduledInfo(schedMatch({ scheduledStart: start }), Date.UTC(2027, 0, 20, 12) / 1000, "australian-open"))
      .toEqual({ start, court: null });                          // 23:00 AEDT — venue day not over yet
  });

  it("allowlist: no other status leaks a time, even with stray fields (suspended is the one exception — its future slot is the resume time)", () => {
    for (const status of ["finished", "live", "retired", "walkover"] as const) {
      expect(scheduledInfo(schedMatch({ status, scheduledStart: NOW + 3600, scheduledPrecise: true }), NOW)).toBeNull();
    }
  });

  it("returns null when the match carries no scheduledStart", () => {
    expect(scheduledInfo(schedMatch(), NOW)).toBeNull();
  });
});

describe("formatScheduled", () => {
  const NOW = 1_782_999_600; // Thu 02 Jul 2026, 13:40 UTC (tests run TZ=UTC → viewer-local == UTC)
  const at = (h: number) => NOW + h * 3600;

  it("precise same-day → 'Today HH:MM · court'", () => {
    expect(formatScheduled(at(2), "Court 2", { nowSec: NOW })).toBe("Today 15:40 · Court 2");
  });

  it("precise next-day: compact 'Tmrw', full 'Tomorrow' + calendar date", () => {
    expect(formatScheduled(at(24), null, { nowSec: NOW })).toBe("Tmrw 13:40");
    expect(formatScheduled(at(24), null, { nowSec: NOW, full: true })).toBe("Tomorrow 3 Jul, 13:40");
  });

  it("precise 2-6 days out → weekday + time", () => {
    expect(formatScheduled(at(3 * 24), null, { nowSec: NOW })).toBe("Sun 13:40"); // 5 Jul 2026
  });

  it("precise past-day falls through to the absolute date — never a bare weekday", () => {
    expect(formatScheduled(at(-24), null, { nowSec: NOW })).toBe("1 Jul 13:40");
  });

  it("ONE shape at every distance — the relative-word week gets weekday + time, no date", () => {
    // 5 days out: nominal and precise stamps format identically (tiers differ only in hide rules)
    const s = formatScheduled(at(5 * 24), null, { nowSec: NOW });
    expect(s).toContain("Tue");
    expect(s).toMatch(/\d{2}:\d{2}/);   // provisional times show on every tag
    expect(s).not.toContain("Jul");      // within the word week the calendar date is redundant
    expect(s).not.toContain("Today");
  });

  it("beyond the relative-word week → calendar date + time", () => {
    const s = formatScheduled(at(10 * 24), null, { nowSec: NOW });
    expect(s).toMatch(/\d{1,2} \w{3} \d{2}:\d{2}/); // "12 Jul 13:40"
    expect(s).not.toMatch(/Today|Tmrw/);
  });

  it("omits the court separator (and never prints 'null') when no court is known", () => {
    const s = formatScheduled(at(2), null, { nowSec: NOW });
    expect(s).not.toContain("·");
    expect(s).not.toContain("null");
  });
});

describe("msToNextSchedChange", () => { // TZ=UTC in tests, so the viewer's midnight is UTC's
  const HOUR = 3600_000;
  const NOW_MS = Date.UTC(2026, 6, 1, 12), nowSec = NOW_MS / 1000;
  const next = (slam: string, nowMs: number, ...slots: Partial<Match>[]) => msToNextSchedChange({
    tournament: { slam }, matches: Object.fromEntries(slots.map((m, i) => [`${i}`, schedMatch(m)])),
  } as unknown as Snapshot, nowMs);
  const published = { scheduledPrecise: true };

  it("ticks at the viewer's midnight, when \"Today\" and \"Tmrw\" roll over", () => {
    expect(next("nowhere", NOW_MS, { ...published, scheduledStart: nowSec + 30 * 3600 })).toBe(12 * HOUR);
  });
  it("ticks at the end of a nominal slot's venue day when that comes first", () => {
    // Melbourne is UTC+11 in January: its midnight falls at 13:00 UTC
    const now = Date.UTC(2026, 0, 20, 10);
    expect(next("australian-open", now, { scheduledStart: now / 1000 - 3600 })).toBe(3 * HOUR);
  });
  it("ticks when the earliest published slot retires, one second after it is 6h past its start", () => {
    expect(next("nowhere", NOW_MS,
      { ...published, scheduledStart: nowSec - 3600 },
      { status: "suspended", scheduledStart: nowSec - 4 * 3600 })).toBe(2 * HOUR + 1000); // a resume slot lingers too
  });
  it("lands on the moment scheduledInfo drops the slot", () => {
    for (const m of [{ ...published, scheduledStart: nowSec - 3600 }, { scheduledStart: nowSec - 3600 }]) {
      const flip = nowSec + next("us-open", NOW_MS, m)! / 1000;
      const midnight = nowSec + 12 * 3600; // the nominal New York slot outlives the viewer's (UTC) midnight
      const shown = (sec: number) => scheduledInfo(schedMatch(m), sec, "us-open") != null;
      if (flip < midnight) expect([shown(flip - 1), shown(flip)]).toEqual([true, false]);
      else expect([flip, shown(flip)]).toEqual([midnight, true]);
    }
  });
  it("is null when no slot is on display: all finished, retired already, or none at all", () => {
    expect(next("nowhere", NOW_MS)).toBeNull();
    expect(next("nowhere", NOW_MS, { status: "finished", ...published, scheduledStart: nowSec + 600 })).toBeNull();
    expect(next("nowhere", NOW_MS, { status: "suspended", scheduledStart: nowSec - 7 * 3600 })).toBeNull();
  });
});
