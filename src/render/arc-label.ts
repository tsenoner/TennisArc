// Fitting text onto one arc: along the ring where the arc is wider than it is deep, else outwards along a
// spoke. Never smaller than can be read, never cut: a text that doesn't fit gives way to its next shorter form,
// and in the end to nothing.
import { AXIS, TAU, type Box } from "../layout";
import { escapeHtml } from "./html";
import { STRETCHES, textWidth, type Stretch } from "./text-width";

/** What an SVG label needs in two places: a curved one's path in <defs>, and the text. */
export interface LabelSink { defs: string[]; texts: string[]; }

/** The ways to write one label, best first; each is one line or two. */
export type Forms = readonly (readonly string[])[];

export const MIN_FONT = 11;
const COMFORTABLE = 12.5;  // narrow letters are worth it up to here, not beyond
const LINE = 1.12;         // line height
const MARGIN = 4;         // kept clear at the two ends of a line, together

export interface Fit { lines: readonly string[]; size: number; stretch: Stretch; }

/** The first form that is readable in `along` × `across` px, and how to set it. */
export function fitText(forms: Forms, along: number, across: number, max: number): Fit | null {
  for (const lines of forms) {
    const cap = Math.min(max, across / (lines.length === 1 ? 1.02 : lines.length * LINE));
    if (cap < MIN_FONT || lines.some((l) => !l)) continue;
    let best: Fit | null = null;
    for (const stretch of STRETCHES) {
      const size = Math.min(cap, along / Math.max(...lines.map((l) => textWidth(l, stretch))));
      if (size >= MIN_FONT && size > (best?.size ?? 0) + 0.1) best = { lines, size, stretch };
      if (best && best.size >= Math.min(cap, COMFORTABLE)) break;
    }
    if (best) return best;
  }
  return null;
}

/** Polar → SVG coordinates around the chart centre; angle 0 is 12 o'clock, clockwise. */
const pt = (r: number, ang: number): string =>
  `${(r * Math.sin(ang)).toFixed(2)},${(-r * Math.cos(ang)).toFixed(2)}`;

export const fontAttrs = ({ size, stretch }: Fit): string =>
  `font-size="${size.toFixed(1)}"` + (stretch === 100 ? "" : ` style="font-stretch:${stretch}%"`);

/** Fit a label onto arc `a` and emit it into `out`; nothing when no form of it fits. */
export function emitArcLabel(out: LabelSink, a: Box & { id: string; occupant?: string | null }, forms: Forms, cls = ""): void {
  const rc = (a.y0 + a.y1) / 2;
  // near the centre the opening at 12 o'clock is narrower than the round's name in it: keep off that
  const x0 = Math.max(a.x0, AXIS / rc), x1 = Math.min(a.x1, TAU - AXIS / rc);
  const width = rc * (x1 - x0), depth = a.y1 - a.y0, mid = (x0 + x1) / 2;
  const spoke = depth > rc * (a.x1 - a.x0);
  const fit = spoke ? fitText(forms, depth - MARGIN, width, 13) : fitText(forms, width - MARGIN, depth - 2, 15);
  if (!fit) return;
  const { lines, size } = fit;
  // whose arc it is on, so the lit path can take its names with it (controllers/hover.ts)
  const who = a.occupant ? ` data-occupant="${escapeHtml(a.occupant)}"` : "";
  const attrs = `class="arc-label${cls}"${who} ${fontAttrs(fit)} text-anchor="middle"`;
  const step = size * LINE;
  lines.forEach((line, i) => {
    const shift = (i - (lines.length - 1) / 2) * step; // across the line, downwards as it is read
    if (spoke) {
      const left = mid > Math.PI;  // read outwards on the right half, inwards on the left
      const deg = (mid * 180) / Math.PI - 90 + (left ? 180 : 0);
      out.texts.push(`<text ${attrs} transform="rotate(${deg.toFixed(2)})" x="${(left ? -rc : rc).toFixed(1)}" y="${shift.toFixed(1)}">${escapeHtml(line)}</text>`);
      return;
    }
    const under = mid > Math.PI / 2 && mid < 1.5 * Math.PI; // the bottom half runs the other way round, to stay upright
    const r = under ? rc + shift : rc - shift, big = x1 - x0 > Math.PI ? 1 : 0;
    const id = `l${i}-${a.id.replace(/\W/g, "")}`;
    out.defs.push(`<path id="${id}" d="M${pt(r, under ? x1 : x0)} A${r.toFixed(1)},${r.toFixed(1)} 0 ${big} ${under ? 0 : 1} ${pt(r, under ? x0 : x1)}"></path>`);
    out.texts.push(`<text ${attrs}><textPath href="#${id}" startOffset="50%">${escapeHtml(line)}</textPath></text>`);
  });
}
