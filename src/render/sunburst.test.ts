import { describe, expect, it } from "vitest";
import { colorScale } from "../color";
import { buildSunburst } from "../derive/bracket";
import { eliminatedSet } from "../derive/standings";
import { makeSyntheticSnapshot } from "../fixtures/synthetic";
import { layout, type LayoutArc } from "../layout";
import { renderSunburst } from "./sunburst";

describe("renderSunburst", () => {
  it("returns an SVG string with one path per arc and a viewBox", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    const arcs = layout(buildSunburst(s), 150);
    const svg = renderSunburst(arcs, colorScale("time", s), 340);
    expect(svg).toContain("<svg");
    expect(svg).toContain("viewBox");
    expect((svg.match(/<path class="arc[ "]/g) ?? []).length).toBe(arcs.length);
    // each arc carries its node id for click-to-inspect
    expect(svg).toContain('data-action="inspect"');
    expect(svg).toMatch(/fill="(#|rgb)/);
  });

  it("marks projected arcs with the projected class", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1, completedRounds: 0 });
    const arcs = layout(buildSunburst(s), 150);
    const svg = renderSunburst(arcs, colorScale("seed", s), 340);
    expect(svg).toContain("arc projected");
  });

  it("marks a live match arc with the live class (active, coloured, no winner name)", () => {
    const liveArc: LayoutArc = {
      id: "r.0", matchId: "1-0", opens: "1-0", occupant: "p0", projected: true, live: true,
      depth: 1, x0: 0, x1: Math.PI, y0: 40, y1: 120,
    };
    const svg = renderSunburst([liveArc], () => "rgb(200,120,60)", 700);
    expect(svg).toMatch(/class="arc[^"]*\blive\b[^"]*"/);
  });

  it("marks a suspended match arc with the suspended class (paused, still lit)", () => {
    const suspArc: LayoutArc = {
      id: "r.0", matchId: "1-0", opens: "1-0", occupant: "p0", projected: true, suspended: true,
      depth: 1, x0: 0, x1: Math.PI, y0: 40, y1: 120,
    };
    const svg = renderSunburst([suspArc], () => "rgb(200,120,60)", 700);
    expect(svg).toMatch(/class="arc[^"]*\bsuspended\b[^"]*"/);
    expect(svg).not.toMatch(/class="arc[^"]*\blive\b[^"]*"/); // suspended is its own tier, not live
    // a paused match is still in progress: it must reach screen readers via the accessible name
    expect(svg).toContain("1 match in progress");
  });

  it("hatches live arcs and announces the live count (Option A: static in-progress marker)", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1, completedRounds: 0 });
    s.matches["0-1"] = { ...s.matches["0-1"], status: "live", winner: null, durationSec: 1800, durationProvisional: true };
    const arcs = layout(buildSunburst(s), 150);
    const svg = renderSunburst(arcs, colorScale("time", s), 340);
    expect(svg).toContain('id="liveHatch"');             // hatch pattern defined once
    expect(svg).toContain('fill="url(#liveHatch)"');      // overlay drawn on the live arc
    expect(svg).toMatch(/aria-label="Tournament bracket sunburst[^"]*in progress"/); // SR live count
  });

  it("omits the hatch pattern and live count when nothing is live", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 }); // every match finished
    const arcs = layout(buildSunburst(s), 150);
    const svg = renderSunburst(arcs, colorScale("time", s), 340);
    expect(svg).not.toContain("liveHatch");
    expect(svg).toContain('aria-label="Tournament bracket sunburst"');
  });

  it("dims eliminated players' arcs with the out class (still-in players stay bright)", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 }); // whole draw played → losers exist
    const arcs = layout(buildSunburst(s), 150);
    const eliminated = eliminatedSet(s);
    const svg = renderSunburst(arcs, colorScale("time", s), 340, { eliminated });
    expect(svg).toContain("arc out");
    // no eliminated set passed → no dimming
    expect(renderSunburst(arcs, colorScale("time", s), 340)).not.toContain(' out"');
  });
});

describe("renderSunburst labels", () => {
  const bigArc: LayoutArc = { id: "r", matchId: "1-0", opens: "1-0", occupant: "p0", projected: false, depth: 0, x0: 0, x1: Math.PI, y0: 40, y1: 120 };
  const color = () => "#fff";
  const labels = { anchors: new Set(["r"]), forms: (id: string) => [[id === "p0" ? "Sinner" : id]] };

  it("emits a curved textPath label for an anchored, wide-enough arc", () => {
    const svg = renderSunburst([bigArc], color, 700, { labels });
    expect(svg).toContain("<textPath");
    expect(svg).toContain("Sinner");
    expect(svg).toContain('data-occupant="p0"');
  });

  it("omits the label when the arc is not an anchor", () => {
    const svg = renderSunburst([bigArc], color, 700, { labels: { anchors: new Set<string>(), forms: () => [["Sinner"]] } });
    expect(svg).not.toContain("<textPath");
  });

  it("omits the label on a projected arc", () => {
    const proj = { ...bigArc, projected: true };
    expect(renderSunburst([proj], color, 700, { labels })).not.toContain("<textPath");
  });

  it("draws an upright flag <image> instead of a textPath when an image url is provided (Country lens)", () => {
    const svg = renderSunburst([bigArc], color, 700, { labels: { ...labels, image: () => "/flags/it.svg" } });
    expect(svg).toMatch(/<image class="arc-flag" href="\/flags\/it\.svg"/);
    expect(svg).not.toMatch(/<image[^>]*transform=/); // a flag is recognised by its shape: never turned
    expect(svg).not.toContain("<textPath"); // the image replaces the text label
  });

  it("falls back to the text label when the image fn returns null (unmapped country)", () => {
    const svg = renderSunburst([bigArc], color, 700, { labels: { ...labels, image: () => null } });
    expect(svg).toContain("<textPath");
    expect(svg).not.toContain("arc-flag");
  });
});

describe("renderSunburst: what a small wheel leaves out", () => {
  const color = () => "#fff";
  const tick: LayoutArc = { id: "r.0.1", matchId: "1-0", opens: "2-0", occupant: "p0", projected: false, depth: 6, x0: 1, x1: 1.02, y0: 170, y1: 180 };
  const labels = { anchors: new Set(["r.0.1"]), forms: () => [["Sinner"], ["SIN"]], image: () => "/flags/it.svg" };

  it("draws an arc of a tick ring as colour only: marked, and with no name or flag", () => {
    const svg = renderSunburst([tick], color, 374, { labels });
    expect(svg).toContain('class="arc tick"');
    expect(svg).not.toContain("<text");
    expect(svg).not.toContain("arc-flag");
  });

  it("names the match an arc stands for, not the one that filled it", () => {
    expect(renderSunburst([tick], color, 374)).toContain('data-match="2-0"');
  });

  it("is drawn in real pixels: the box is the size it is given", () => {
    expect(renderSunburst([tick], color, 374)).toContain('viewBox="0 0 374 374"');
  });

  it("names the rings of names first, and a tick ring only where that crowds nothing", () => {
    const rings = [{ y: 60, label: "QF" }, { y: 100, label: "R16" }, { y: 150, label: "R32", minor: true }, { y: 158, label: "R64", minor: true }, { y: 166, label: "R128", minor: true }];
    const svg = renderSunburst([tick], color, 374, { rings });
    const named = [...svg.matchAll(/class="ring-label"[^>]*>([^<]+)</g)].map((m) => m[1]);
    expect(named).toEqual(["QF", "R16", "R128", "R32"]); // from the rim inwards: R64 would touch R128, R32 is clear of it
    expect(svg).not.toMatch(/class="ring-label"[^>]*font-size="(\d|10)(\.\d+)?"/); // never under 11px
  });
});

describe("renderSunburst — on-arc scheduled labels", () => {
  const arc = (o: Partial<LayoutArc> = {}): LayoutArc => ({
    id: "r.0", matchId: "1-0", opens: "1-0", occupant: null, projected: true, live: false, suspended: false,
    depth: 1, x0: 0, x1: 1.2, y0: 120, y1: 180, ...o,
  } as LayoutArc);
  const color = Object.assign(() => "#123456", {}) as Parameters<typeof renderSunburst>[1];
  // mirrors formatScheduledArc's shapes: short = the day/date word(s) without the clock time
  const pair = (base: string, full?: string) =>
    ({ base, full: full ?? base, short: base.replace(/ \d{2}:\d{2}$/, "") });
  const labels = (sched: (id: string) => { base: string; full: string; short: string } | null) =>
    ({ labels: { anchors: new Set<string>(), forms: () => [], sched } }) as Parameters<typeof renderSunburst>[3];

  it("emits an .arc-sched label (through the shared arc-label class) for an upcoming projected arc", () => {
    const html = renderSunburst([arc()], color, 700, labels((id) => (id === "1-0" ? pair("Tmrw 14:30", "Tmrw 5 Jul 14:30") : null)));
    expect(html).toContain("arc-label arc-sched");
    expect(html).toContain("Tmrw");
  });

  it("emits one for a SUSPENDED (paused) arc too — its slot is the resume time, the one thing worth reading there", () => {
    const html = renderSunburst([arc({ suspended: true })], color, 700, labels(() => pair("Today 19:50")));
    expect(html).toContain("arc-label arc-sched");
    expect(html).toContain("19:50");
  });

  it("never emits one for live or decided arcs, nor for a focused hub", () => {
    const sched = labels(() => pair("Tmrw 14:30"));
    expect(renderSunburst([arc({ live: true })], color, 700, sched)).not.toContain("arc-sched");
    expect(renderSunburst([arc({ projected: false, occupant: "p9" })], color, 700, sched)).not.toContain("arc-sched");
    expect(renderSunburst([arc({ depth: 2, y0: 0, y1: 120, x0: 0, x1: Math.PI * 2 })], color, 700, sched)).not.toContain("arc-sched"); // focused hub (original depth preserved, y0===0, id ≠ "r")
  });

  it("labels the unfocused ROOT disc with a straight, disc-scaled centre tag (no textPath)", () => {
    const sched = labels(() => pair("12 Jul 17:00", "Sun 12 Jul 17:00"));
    const html = renderSunburst([arc({ id: "r", depth: 0, y0: 0, y1: 42, x0: 0, x1: Math.PI * 2 })], color, 700, sched);
    expect(html).toContain("arc-center");
    expect(html).toContain("17:00");
    expect(html).not.toContain("<textPath");   // straight horizontal text — never a full-circle path
  });

  it("names a SUSPENDED final's slot as a RESUME in the chart's accessible name", () => {
    // The amber paused arc is the sighted cue; AT gets only this text, so without the word the
    // resume slot is announced as the final's start time.
    const root = arc({ id: "r", depth: 0, y0: 0, y1: 42, x0: 0, x1: Math.PI * 2, suspended: true });
    const resume = labels(() => ({ ...pair("Today 19:50", "Sun 12 Jul 19:50"), resume: true as const }));
    expect(renderSunburst([root], color, 700, resume))
      .toContain('aria-label="Tournament bracket sunburst — 1 match in progress — final resumes Sun 12 Jul 19:50"');
    // a plain upcoming final keeps the bare slot — "resumes" is not spent on every tag
    const start = labels(() => pair("Today 19:50", "Sun 12 Jul 19:50"));
    expect(renderSunburst([arc({ id: "r", depth: 0, y0: 0, y1: 42, x0: 0, x1: Math.PI * 2 })], color, 700, start))
      .toContain("— final Sun 12 Jul 19:50\"");
  });

  it("tints the ROOT DISC's resume tag amber too — one emitter decided the class, all three read it", () => {
    // The centre disc has its own two label forms; both used to hardcode their class list, so a
    // suspended final's tag stayed teal while every other resume tag went amber.
    const root = arc({ id: "r", depth: 0, y0: 0, y1: 42, x0: 0, x1: Math.PI * 2 });
    const resume = labels(() => ({ ...pair("Today 19:50", "Sun 12 Jul 19:50"), resume: true as const }));
    expect(renderSunburst([root], color, 700, resume)).toContain("arc-resume");
    // and a plain upcoming final stays teal
    expect(renderSunburst([root], color, 700, labels(() => pair("Today 19:50", "Sun 12 Jul 19:50"))))
      .not.toContain("arc-resume");
  });

  it("upgrades to the full form (with date) when the arc has one-line room, compact otherwise", () => {
    const sched = labels(() => pair("Mon 12:00", "Mon 6 Jul 12:00"));
    const wide = renderSunburst([arc({ x0: 0, x1: 1.2 })], color, 700, sched);
    expect(wide).toContain("Mon 6 Jul 12:00");
    const narrow = renderSunburst([arc({ x0: 0, x1: 0.6 })], color, 700, sched);
    expect(narrow).toContain(">Mon 12:00<");
    expect(narrow).not.toContain("6 Jul");
  });

  it("emits nothing when sched returns null (no scheduled info)", () => {
    expect(renderSunburst([arc()], color, 700, labels(() => null))).not.toContain("arc-sched");
  });

  it("shortens a cramped past-day precise tag to its date, never a bare day-of-month digit", () => {
    // A shallow, narrow arc forces the tag's `short` form: "1 Jul 13:40" must degrade to "1 Jul", not "1"
    // (the first-word rule that turns "Tmrw 14:30" into "Tmrw" would strand a meaningless digit).
    const html = renderSunburst([arc({ x0: 1, x1: 1.3, y1: 140 })], color, 700, labels(() => pair("1 Jul 13:40", "Wed 1 Jul 13:40")));
    expect(html).toContain(">1 Jul<");
    expect(html).not.toContain(">1<");
  });
});
