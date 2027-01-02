// The wheel itself, as one self-contained SVG string, drawn in real pixels: a size of 11 is 11px on screen.
import { arc as d3arc } from "d3-shape";
import type { Ink } from "../color";
import { BYE_SLOT } from "../derive/insight";
import type { ArcSched } from "../derive/schedule";
import { isTick, type LayoutArc } from "../layout";
import { emitArcLabel, fitText, fontAttrs, MIN_FONT, type Forms, type LabelSink } from "./arc-label";
import { escapeHtml } from "./html";
import { WHEEL_FONT, WHEEL_WEIGHT } from "./text-width";

const PAD_ANGLE = 0.004;   // radians of gap between adjacent arcs
const PAD_RADIUS = 60;     // d3 reference radius for converting padAngle → linear gap

const arcGen = d3arc<LayoutArc>()
  .startAngle((a) => a.x0)
  .endAngle((a) => a.x1)
  .innerRadius((a) => a.y0)
  .outerRadius((a) => a.y1)
  .padAngle(PAD_ANGLE)
  .padRadius(PAD_RADIUS);

// A diagonal "in-progress" hatch tiled over live-match arcs: a STATIC, non-colour,
// non-motion redundant cue (WCAG 1.4.1) — distinct from the dimmed-out tier and legible without
// colour perception or animation. Line colour/opacity is themed in CSS (.live-hatch-line).
// The line sits at the tile's mid-x (2.5), not its edge (0): a stroke on the x=0 boundary has its
// left half clipped by the tile viewport (overflow:hidden), so it would render at ~half weight.
const LIVE_HATCH =
  `<pattern id="liveHatch" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)">` +
  `<line class="live-hatch-line" x1="2.5" y1="0" x2="2.5" y2="5"></line></pattern>`;

// The outline of the match on the card: its own path over the others, because an arc's own stroke would sit
// half under its neighbours. Empty here. hover.ts gives it a shape, so picking a match redraws one path and
// not the wheel.
const OUTLINE = `<path class="arc-sel" aria-hidden="true"></path>`;

export interface SunburstLabels {
  anchors: Set<string>;
  /** The ways to write an occupant on their arc, best first (see arc-label.ts). */
  forms: (occupant: string) => Forms;
  /** When set (Country lens), arcs draw this bundled SVG flag as an <image> at the arc
   *  centroid instead of text — WebKit never paints colour emoji in SVG text reliably, and Windows
   *  has no flag emoji at all (#6). Null falls back to text. */
  image?: (occupant: string) => string | null;
  /** Always-on order-of-play tag for an UPCOMING match's arc, keyed by matchId (the anchors/forms
   *  channel is occupant-keyed and only serves decided arcs). Null = no label. Mutually exclusive
   *  with the name label by construction: names need !projected, sched needs projected. */
  sched?: (matchId: string) => ArcSched | null;
}

/** The .arc-label modifiers for one order-of-play tag. Every emitter goes through here — the on-arc
 *  tag and the centre disc's — so a resume tag can never be amber on one and teal on another. */
const schedMods = (st: ArcSched, extra = ""): string =>
  ` arc-sched${extra}${st.resume ? " arc-resume" : ""}`;

const lastWordApart = (t: string): string[] => {
  const i = t.lastIndexOf(" ");
  return i < 0 ? [t] : [t.slice(0, i), t.slice(i + 1)];
};
/** A tag from richest to shortest: day, date and time; day and time; the two on a line each; the day. */
const schedForms = (st: ArcSched): Forms => [[st.full], [st.base], lastWordApart(st.base), [st.short]];

/** What a bye's empty line says. One form: a word that doesn't fit is left out, never cut. */
const BYE_FORMS: Forms = [[BYE_SLOT]];

/** A round's name at 12 o'clock, where the wheel opens for it. `minor` rings are bands of ticks: they are
 *  named only where that doesn't crowd a ring of names. */
export interface RingLabel { y: number; label: string; minor?: boolean; }

/** A nation's flag at the arc's centre, upright: a flag is recognised by its shape, not read. "" where it
 *  would be too small to tell. */
function arcFlag(a: LayoutArc, url: string): string {
  const rc = (a.y0 + a.y1) / 2;
  const mid = (a.x0 + a.x1) / 2;
  const h = Math.min(16, 0.6 * Math.min(a.y1 - a.y0, rc * (a.x1 - a.x0)));
  if (h < 7) return "";
  const w = (h * 4) / 3;
  const x = rc * Math.sin(mid), y = -rc * Math.cos(mid);
  return `<image class="arc-flag" href="${escapeHtml(url)}" x="${(x - w / 2).toFixed(1)}" y="${(y - h / 2).toFixed(1)}" ` +
    `width="${w.toFixed(1)}" height="${h.toFixed(1)}"></image>`;
}

export interface SunburstOptions {
  labels?: SunburstLabels;
  rings?: RingLabel[];
  eliminated?: Set<string>;   // players knocked out — their decided arcs dim
}

/** Render the sunburst as a self-contained SVG string (centred), `size` px square, with optional
 *  write-once labels and the rounds named at 12 o'clock. */
export function renderSunburst(
  arcs: LayoutArc[], color: ((arc: LayoutArc) => string) & { ink?: (arc: LayoutArc) => Ink }, size: number,
  { labels, rings = [], eliminated }: SunburstOptions = {},
): string {
  const c = size / 2;
  const out: LabelSink = { defs: [], texts: [] };
  const liveCount = arcs.filter((a) => a.live).length;
  if (liveCount) out.defs.push(LIVE_HATCH);

  // Rings of names first, then bands of ticks from the rim inwards, each only where there is room for it.
  const named: number[] = [];
  const ringTexts = [...rings.filter((r) => !r.minor), ...rings.filter((r) => r.minor).reverse()]
    .filter((r) => named.every((y) => Math.abs(y - r.y) >= MIN_FONT + 1) && named.push(r.y))
    .map((r) => `<text class="ring-label" x="0" y="${(-r.y).toFixed(1)}" text-anchor="middle" font-size="${MIN_FONT}">${escapeHtml(r.label)}</text>`)
    .join("");

  let centerSched = "";   // the root disc's sched tag, surfaced to AT through the aria-label below
  const paths = arcs
    .map((a) => {
      const d = arcGen(a) ?? "";
      const tick = isTick(a);
      if (a.bye) {
        // The empty line of a bye. Nobody was drawn on it and nobody will be, so it is no slot to fill: no
        // colour of any lens, no name, no flag, only an outline (.arc.bye) and the word a draw sheet prints
        // there, where it fits. A press on it is a press on the player who goes through beside it (data-bye).
        if (!tick && labels) emitArcLabel(out, a, BYE_FORMS, " arc-bye-word");
        return `<path class="arc bye${tick ? " tick" : ""}" d="${d}" fill="none" data-action="inspect" data-id="${a.id}" ` +
          `data-match="${a.opens}" data-occupant="" data-bye="${escapeHtml(a.bye)}"></path>`;
      }
      const out_ = !a.projected && !!a.occupant && !!eliminated?.has(a.occupant);
      // Arc emphasis tiers (all presentation): .projected = not decided yet (dashed);
      // .live = match in progress (coloured by its current time, transparent + a static hatch overlay
      // below, optionally breathing); .out = a decided occupant who is eliminated, dimmed so the
      // players still in stand out. A live arc is projected (no winner) so it carries no on-arc name;
      // the hatch is what keeps live distinct from the equally-transparent .out tier. .tick = one of a
      // ring too thin to read or hit: no text, and a tap on it goes closer instead of opening a match.
      const cls = (a.projected ? "arc projected" : "arc")
        + (a.live ? " live" : "")
        + (a.suspended ? " suspended" : "")
        + (out_ ? " out" : "")
        + (tick ? " tick" : "");
      if (tick || !labels) {
        // nothing to write
      } else if (!a.projected && a.occupant && labels.anchors.has(a.id)) {
        const flag = labels.image?.(a.occupant);
        if (flag) out.texts.push(arcFlag(a, flag));
        // a name takes the ink that reads on its own arc's colour, not the theme's
        else emitArcLabel(out, a, labels.forms(a.occupant), (color.ink ? ` ink-${color.ink(a)}` : "") + (out_ ? " is-out" : ""));
      } else if (labels.sched && a.projected && !a.live) {
        // Upcoming match: the always-on order-of-play tag, in the same label slot a winner's surname
        // will occupy once decided. A SUSPENDED arc keeps it — the sched provider hands a paused match
        // only a future slot, its resume time. Space-adaptive: the full form (day + date + time) where it
        // fits, down to the day/date alone, never a meaningless bare digit.
        const st = labels.sched(a.matchId);
        if (st) {
          if (a.y0 > 0) {
            emitArcLabel(out, a, schedForms(st), schedMods(st));
          } else if (a.depth === 0) {
            // The unfocused ROOT — the final's slot. A focused hub (y0 === 0 under zoom,
            // original depth > 0) keeps its centre pill instead.
            out.texts.push(centreSched(a, st));
            // AT-visible via the svg aria-label even when the tag can't fit. "resumes" is spelled
            // out only here: a sighted user reads the amber paused arc, an AT user has just this
            // text, and without the word a resume slot is announced as the final's start time.
            centerSched = st.resume ? `resumes ${st.full}` : st.full;
          }
        }
      }
      // data-match is the match the arc stands for (SunNode.opens), not the one that filled it
      const path = `<path class="${cls}" d="${d}" fill="${color(a)}" ` +
        `data-action="inspect" data-id="${a.id}" data-match="${a.opens}" data-occupant="${escapeHtml(a.occupant ?? "")}"></path>`;
      // live arcs get the hatch overlay on top; pointer-events:none so taps fall through to the
      // heat arc beneath, and it is decorative (aria-hidden) — the live count lives in the SR label.
      return a.live
        ? path + `<path class="arc-hatch" d="${d}" fill="url(#liveHatch)" pointer-events="none" aria-hidden="true"></path>`
        : path;
    })
    .join("");

  // Live-ness reaches screen readers as text, not styling: the chart's accessible name carries
  // the in-progress count (read on focus); per-match "live" also shows on the match card. A
  // suspended (paused) match is still in progress, so it's counted here too — even though its arc
  // wears the static amber outline rather than the live hatch above.
  const inProgressCount = liveCount + arcs.filter((a) => a.suspended).length;
  const liveNote = inProgressCount ? ` — ${inProgressCount} ${inProgressCount === 1 ? "match" : "matches"} in progress` : "";
  // The final's slot reaches screen readers the same way live-ness does: as accessible-name text
  // (SVG <text> inside role="img" is presentational to AT).
  const schedNote = centerSched ? ` — final ${centerSched}` : "";
  // a draw smaller than its sheet: said once here, since an empty line has no text of its own for a reader
  const byes = arcs.filter((a) => a.bye).length;
  const byeNote = byes ? ` — ${byes} ${byes === 1 ? "bye" : "byes"} in the first round` : "";
  return (
    `<svg viewBox="0 0 ${size} ${size}" preserveAspectRatio="xMidYMid meet" font-family="${WHEEL_FONT}" font-weight="${WHEEL_WEIGHT}" ` +
    `role="img" aria-label="Tournament bracket sunburst${liveNote}${schedNote}${byeNote}">` +
    `<g transform="translate(${c},${c})">` +
    `<defs>${out.defs.join("")}</defs>${paths}${OUTLINE}${out.texts.join("")}${ringTexts}</g></svg>`
  );
}

/** The unfocused root disc's order-of-play tag — the final's slot — as straight text sized to the disc: on
 *  one line where that fits, else day over time, else the day alone. "" when even that can't be read. */
function centreSched(a: LayoutArc, st: ArcSched): string {
  const fit = fitText(schedForms(st), a.y1 * 1.7, a.y1 * 1.2, 13);
  if (!fit) return "";
  const step = fit.size * 1.15;
  return fit.lines.map((line, i) =>
    `<text class="arc-label${schedMods(st, " arc-center")}" ${fontAttrs(fit)} text-anchor="middle" x="0" ` +
    `y="${((i - (fit.lines.length - 1) / 2) * step).toFixed(1)}">${escapeHtml(line)}</text>`).join("");
}
