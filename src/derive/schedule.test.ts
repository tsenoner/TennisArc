import { describe, expect, it } from "vitest";
import { formatScheduled, msToNextSchedChange, msToNextSchedFlip, msToVenueMidnight, scheduledInfo } from "./schedule";
import type { Match, Snapshot } from "../model";

const schedMatch = (o: Partial<Match> = {}): Match => ({
  id: "1-0", roundIndex: 1, slot: 0, nextMatchId: null, p1: "a", p2: "b",
  status: "scheduled", winner: null, score: null, live: null,
  durationSec: null, durationProvisional: false, sofaEventId: 1, sofaCustomId: null, stats: null, ...o,
});

describe("msToNextSchedFlip", () => {
  const NOW_MS = 1_800_000_000_000;
  const nowSec = NOW_MS / 1000;
  const STALE = 6 * 3600; // SCHED_STALE_BEHIND_SEC
  const snapWith = (matches: Match[]) =>
    ({ matches: Object.fromEntries(matches.map((m, i) => [`${i}`, m])) }) as unknown as Parameters<typeof msToNextSchedFlip>[0];

  it("returns the EARLIEST moment a published slot goes stale (start + 6h)", () => {
    const s = snapWith([
      schedMatch({ scheduledStart: nowSec + 7200, scheduledPrecise: true }),
      schedMatch({ status: "suspended", scheduledStart: nowSec + 600 }),
    ]);
    expect(msToNextSchedFlip(s, NOW_MS)).toBe((600 + STALE) * 1000);
  });
  it("times a suspended slot that has already passed — it still shows, so it still has a flip ahead", () => {
    // The whole point of the linger: a resume time 9 min in the past is still on the arc, and the
    // moment it stops being is what needs the redraw.
    expect(msToNextSchedFlip(snapWith([schedMatch({ status: "suspended", scheduledStart: nowSec - 540 })]), NOW_MS))
      .toBe((STALE - 540) * 1000);
  });
  it("ignores a slot already stale — the gate has flipped, there is nothing left to time", () => {
    expect(msToNextSchedFlip(snapWith([schedMatch({ status: "suspended", scheduledStart: nowSec - STALE - 60 })]), NOW_MS)).toBeNull();
  });
  it("ignores NOMINAL slots: their gate is the venue midnight the day timer already owns", () => {
    expect(msToNextSchedFlip(snapWith([schedMatch({ scheduledStart: nowSec + 600 })]), NOW_MS)).toBeNull();
  });
  it("ignores statuses that never show a slot at all", () => {
    expect(msToNextSchedFlip(snapWith([schedMatch({ status: "finished", scheduledStart: nowSec + 600, scheduledPrecise: true })]), NOW_MS)).toBeNull();
  });
});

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

  it("msToVenueMidnight ticks at the venue's next midnight; null for an unknown slam", () => {
    const nowMs = Date.UTC(2026, 8, 1, 15);                       // 11:00 EDT 1 Sep
    expect(msToVenueMidnight(nowMs, "us-open")).toBe(Date.UTC(2026, 8, 2, 4) - nowMs); // 00:00 EDT = 04:00 UTC
    expect(msToVenueMidnight(nowMs, "not-a-slam")).toBeNull();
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
  const at = (iso: string) => Date.parse(iso);
  const HOUR = 3600_000;
  it("ticks at the viewer's midnight, when \"Today\" and \"Tmrw\" roll over", () => {
    expect(msToNextSchedChange(undefined, "nowhere", at("2026-07-01T20:00:00Z"))).toBe(4 * HOUR);
  });
  it("ticks at the venue's midnight when that comes first", () => {
    // Melbourne is UTC+11 in January: its midnight falls at 13:00 UTC
    expect(msToNextSchedChange(undefined, "australian-open", at("2026-01-20T10:00:00Z"))).toBe(3 * HOUR);
  });
  it("ticks when a published slot goes stale, 6h past its start", () => {
    const now = at("2026-07-01T12:00:00Z");
    const m = schedMatch({ scheduledStart: now / 1000 - 5 * 3600, scheduledPrecise: true });
    const snap = { matches: { [m.id]: m } } as unknown as Snapshot;
    const ms = msToNextSchedChange(snap, "nowhere", now);
    expect(ms).toBeGreaterThanOrEqual(HOUR);
    expect(ms).toBeLessThan(HOUR + 2000);
  });
});
