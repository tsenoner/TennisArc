// How wide text will be on the wheel, so that a label is only drawn where it fits.
/** The system's own face. Apple's has narrow widths, which is what lets a long name fit; where a system has
 *  none, the narrow ones measure the same as the normal one and the shorter forms of a name step in. */
export const WHEEL_FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
/** The weight the labels are measured at and drawn at: the two have to agree. */
export const WHEEL_WEIGHT = "600";

/** The widths to try, widest first, in percent (font-stretch). */
export const STRETCHES = [100, 87.5, 75, 62.5] as const;
export type Stretch = (typeof STRETCHES)[number];

const PX = 12; // measured at a size the wheel uses: system fonts space their letters by size
const widths = new Map<string, number>();
let probe: SVGTextElement | null | undefined;
let narrows = true; // whether the face has narrow widths at all; where it has none, there is nothing to measure

/** An SVG text of the wheel's own kind, off screen: measured the way the labels are drawn. (A canvas would
 *  be cheaper, but Safari's ignores the font's width.) Null where text can't be measured (tests). */
function measurer(): SVGTextElement | null {
  if (typeof document === "undefined") return null;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
  if (typeof text.getComputedTextLength !== "function") return null;
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("style", "position:absolute;width:0;height:0;visibility:hidden");
  for (const [k, v] of [["font-family", WHEEL_FONT], ["font-weight", WHEEL_WEIGHT], ["font-size", String(PX)]]) text.setAttribute(k, v);
  svg.appendChild(text);
  document.body.appendChild(svg);
  const sample = (stretch: Stretch): number => { text.style.fontStretch = `${stretch}%`; return text.getComputedTextLength(); };
  text.textContent = "Mochizuki";
  narrows = sample(62.5) < sample(100) - 0.5;
  return text;
}

/** The width of `text` in ems. Measured once per text; an estimate where it can't be measured. */
export function textWidth(text: string, stretch: Stretch): number {
  if (probe === undefined || (probe && !probe.isConnected)) probe = measurer();
  if (probe && !narrows) stretch = 100;
  const key = stretch + text;
  let w = widths.get(key);
  if (w === undefined) {
    if (probe) {
      probe.style.fontStretch = `${stretch}%`;
      probe.textContent = text;
      w = probe.getComputedTextLength() / PX;
    } else w = text.length * 0.6 * (1 - (100 - stretch) * 0.0045);
    widths.set(key, w);
  }
  return w;
}
