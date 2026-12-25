// The wheel itself, as one self-contained SVG string.
import { arc as d3arc } from "d3-shape";
import type { ColorFn } from "../color";
import type { ArcSched } from "../derive/schedule";
import type { LayoutArc } from "../layout";
import { emitArcLabel, pt, type LabelSink } from "./arc-label";
import { escapeHtml } from "./html";
import { renderQuarterCorners, type QuarterLabel } from "./quarters";

const PAD_ANGLE = 0.004;   // radians of gap between adjacent arcs
const PAD_RADIUS = 60;     // d3 reference radius for converting padAngle → linear gap

const arcGen = d3arc<LayoutArc>()
  .startAngle((a) => a.x0)
  .endAngle((a) => a.x1)
  .innerRadius((a) => a.y0)
  .outerRadius((a) => a.y1)
  .padAngle(PAD_ANGLE)
  .padRadius(PAD_RADIUS);

// A diagonal "in-progress" hatch tiled over live-match arcs (Option A): a STATIC, non-colour,
// non-motion redundant cue (WCAG 1.4.1) — distinct from the dimmed-out tier and legible without
// colour perception or animation. Line colour/opacity is themed in CSS (.live-hatch-line).
// The line sits at the tile's mid-x (2.5), not its edge (0): a stroke on the x=0 boundary has its
// left half clipped by the tile viewport (overflow:hidden), so it would render at ~half weight.
const LIVE_HATCH =
  `<pattern id="liveHatch" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)">` +
  `<line class="live-hatch-line" x1="2.5" y1="0" x2="2.5" y2="5"></line></pattern>`;

export interface SunburstLabels {
  anchors: Set<string>;
  text: (occupant: string) => string;
  /** When set (Country lens), arcs draw this bundled SVG flag as an <image> at the arc
   *  centroid instead of a textPath label — WebKit never paints colour emoji on a
   *  textPath, and Windows has no flag emoji at all (#6). Null falls back to text. */
  image?: (occupant: string) => string | null;
  /** Always-on order-of-play tag for an UPCOMING match's arc, keyed by matchId (the anchors/text
   *  channel is occupant-keyed and only serves decided arcs). Null = no label. Mutually exclusive
   *  with the name label by construction: names need !projected, sched needs projected. */
  sched?: (matchId: string) => ArcSched | null;
}

/** The .arc-label modifiers for one order-of-play tag. Every emitter goes through here — the on-arc
 *  tag and both centre-disc forms — so a resume tag can never be amber on one and teal on another. */
const schedMods = (st: ArcSched, extra = ""): string =>
  ` arc-sched${extra}${st.resume ? " arc-resume" : ""}`;

/** A round name pinned to a ring's mid-radius, drawn as a faint axis at 12 o'clock. */
export interface RingLabel { y: number; label: string; }

/** A nation's flag at the arc's centroid, rotated tangentially like the curved labels (flipped on
 *  the bottom half so it never hangs upside-down). "" on a sub-5px arc, intentionally with no text
 *  fallback either: a code that small is as illegible as the flag, so the arc stays clean. */
function arcFlag(a: LayoutArc, url: string): string {
  const rc = (a.y0 + a.y1) / 2;
  const mid = (a.x0 + a.x1) / 2;
  const chord = rc * (a.x1 - a.x0);
  const h = Math.min((a.y1 - a.y0) * 0.62, 16, chord * 0.6);
  if (h < 5) return "";
  const w = (h * 4) / 3;
  const x = rc * Math.sin(mid), y = -rc * Math.cos(mid);
  const flip = mid > Math.PI / 2 && mid < (3 * Math.PI) / 2 ? 180 : 0;
  const deg = (mid * 180) / Math.PI - 90 + flip;
  return `<image class="arc-flag" href="${escapeHtml(url)}" x="${(x - w / 2).toFixed(1)}" y="${(y - h / 2).toFixed(1)}" ` +
    `width="${w.toFixed(1)}" height="${h.toFixed(1)}" ` +
    `transform="rotate(${deg.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)})"></image>`;
}

export interface SunburstOptions {
  labels?: SunburstLabels;
  rings?: RingLabel[];
  quarters?: QuarterLabel[];
  eliminated?: Set<string>;   // players knocked out — their decided arcs dim
}

/** Render the sunburst as a self-contained SVG string (centred), with optional write-once
 *  curved labels, a 12-o'clock round axis, and quarter-owner corner handles. */
export function renderSunburst(
  arcs: LayoutArc[], color: ColorFn, size: number,
  { labels, rings = [], quarters, eliminated }: SunburstOptions = {},
): string {
  const c = size / 2;
  const out: LabelSink = { defs: [], texts: [] };
  const liveCount = arcs.filter((a) => a.live).length;
  if (liveCount) out.defs.push(LIVE_HATCH);

  // Faint round axis at 12 o'clock so each ring reads as a round (R128 … Final), following focus/zoom.
  const ringTexts = rings
    .map((rg, i) => {
      const half = Math.min(0.42, 30 / Math.max(rg.y, 1)); // ~30px-wide tab centred on the top
      const id = `rg${i}`;
      out.defs.push(`<path id="${id}" d="M${pt(rg.y, -half)} A${rg.y},${rg.y} 0 0 1 ${pt(rg.y, half)}"></path>`);
      return `<text class="ring-label" font-size="9"><textPath href="#${id}" startOffset="50%" text-anchor="middle">${escapeHtml(rg.label)}</textPath></text>`;
    })
    .join("");

  let centerSched = "";   // the root disc's sched tag, surfaced to AT through the aria-label below
  const paths = arcs
    .map((a) => {
      const d = arcGen(a) ?? "";
      // Arc emphasis tiers (all presentation): .pending = no court time yet (grey dashed scaffold);
      // .live = match in progress (coloured by its current time, transparent + a static hatch overlay
      // below, optionally breathing); .out = a decided occupant who is eliminated, dimmed so the
      // players still in stand out. A live arc is projected (no winner) so it carries no on-arc name;
      // the hatch is what keeps live distinct from the equally-transparent .out tier.
      const cls = (a.projected ? "arc projected" : "arc")
        + (color.pending?.(a) ? " pending" : "")
        + (a.live ? " live" : "")
        + (a.suspended ? " suspended" : "")
        + (!a.projected && a.occupant && eliminated?.has(a.occupant) ? " out" : "");
      if (labels && !a.projected && a.occupant && labels.anchors.has(a.id)) {
        const flag = labels.image?.(a.occupant);
        if (flag) out.texts.push(arcFlag(a, flag));
        else emitArcLabel(out, a, { text: labels.text(a.occupant) });
      } else if (labels?.sched && a.projected && !a.live) {
        // Upcoming match: the always-on order-of-play tag, in the same label slot a winner's surname
        // will occupy once decided. A SUSPENDED arc keeps it — the sched provider hands a paused match
        // only a future slot, its resume time. Space-adaptive: the full form (day + date + time) where it
        // fits, down to the day/date alone, never a meaningless bare digit.
        const st = labels.sched(a.matchId);
        if (st) {
          if (a.y0 > 0) {
            emitArcLabel(out, a, { text: st.base, short: st.short, full: st.full, cls: schedMods(st) });
          } else if (a.depth === 0) {
            // The unfocused ROOT — the final's slot. A focused hub (y0 === 0 under zoom,
            // original depth > 0) keeps its centre pill and crumbs instead.
            out.texts.push(renderCenterSched(a, st));
            // AT-visible via the svg aria-label even when the tag can't fit. "resumes" is spelled
            // out only here: a sighted user reads the amber paused arc, an AT user has just this
            // text, and without the word a resume slot is announced as the final's start time.
            centerSched = st.resume ? `resumes ${st.full}` : st.full;
          }
        }
      }
      const path = `<path class="${cls}" d="${d}" fill="${color(a)}" ` +
        `data-action="inspect" data-id="${a.id}" data-match="${a.matchId}" data-occupant="${escapeHtml(a.occupant ?? "")}"></path>`;
      // live arcs get the hatch overlay on top; pointer-events:none so taps fall through to the
      // heat arc beneath, and it is decorative (aria-hidden) — the live count lives in the SR label.
      return a.live
        ? path + `<path class="arc-hatch" d="${d}" fill="url(#liveHatch)" pointer-events="none" aria-hidden="true"></path>`
        : path;
    })
    .join("");

  // corner handles render AFTER the arcs — their hit rects paint on top, which is safe
  // only because they never overlap the disc (the invariant documented at Q_HIT_W in quarters.ts)
  const corners = quarters ? renderQuarterCorners(quarters, c) : "";

  // Live-ness reaches screen readers as text, not styling: the chart's accessible name carries
  // the in-progress count (read on focus); per-match "live" also shows in the inspect strip. A
  // suspended (paused) match is still in progress, so it's counted here too — even though its arc
  // wears the static amber outline rather than the live hatch above.
  const inProgressCount = liveCount + arcs.filter((a) => a.suspended).length;
  const liveNote = inProgressCount ? ` — ${inProgressCount} ${inProgressCount === 1 ? "match" : "matches"} in progress` : "";
  // The final's slot reaches screen readers the same way live-ness does: as accessible-name text
  // (SVG <text> inside role="img" is presentational to AT).
  const schedNote = centerSched ? ` — final ${centerSched}` : "";
  return (
    `<svg viewBox="0 0 ${size} ${size}" preserveAspectRatio="xMidYMid meet" ` +
    `role="img" aria-label="Tournament bracket sunburst${liveNote}${schedNote}">` +
    `<g transform="translate(${c},${c})">` +
    `<defs>${out.defs.join("")}</defs>${paths}${out.texts.join("")}${ringTexts}${corners}</g></svg>`
  );
}

/** The unfocused root disc's order-of-play tag — the final's slot. The centre disc is the one
 *  arc a curved tag can't serve (a full-circle textPath draws garbage), so it gets a straight
 *  horizontal label sized to the disc, scaling with the chart like every other tag: the full
 *  form on one line, else day/date over time on two, else the short form alone. Returns ""
 *  when even that can't fit legibly. */
function renderCenterSched(a: LayoutArc, st: ArcSched): string {
  const w = 2 * a.y1 * 0.88;                       // usable width across the disc
  const fit = (txt: string) => Math.min(12, w / (txt.length * 0.58));
  // .arc-label sets dominant-baseline: central, so a vertically-centred single line sits at y=0
  const line = (txt: string, f: number) =>
    `<text class="arc-label${schedMods(st, " arc-center")}" x="0" y="0" text-anchor="middle" font-size="${f.toFixed(1)}">${escapeHtml(txt)}</text>`;
  const f1 = fit(st.full);
  if (f1 >= 8.5) return line(st.full, f1);
  for (const txt of [st.full, st.base]) {          // two lines: day/date over time
    const i = txt.lastIndexOf(" ");
    if (i < 0) continue;                           // no time part to split off
    const [l1, l2] = [txt.slice(0, i), txt.slice(i + 1)];
    const f2 = Math.min(fit(l1), fit(l2));
    if (f2 >= 7.5) {
      return `<text class="arc-label${schedMods(st, " arc-center")}" text-anchor="middle" font-size="${f2.toFixed(1)}">` +
        `<tspan x="0" y="${(-f2 * 0.6).toFixed(1)}">${escapeHtml(l1)}</tspan>` +
        `<tspan x="0" y="${(f2 * 0.6).toFixed(1)}">${escapeHtml(l2)}</tspan></text>`;
    }
  }
  const f3 = fit(st.short);                        // a tiny hub: day/date alone beats a smudge
  return f3 >= 7.5 ? line(st.short, f3) : "";
}
