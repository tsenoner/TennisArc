// How wide text will be on the wheel, so that a label is only drawn where it fits.
/** The system's own face. Apple's has narrow widths, which is what lets a long name fit; where a system has
 *  none, the narrow ones measure the same as the normal one and the shorter forms of a name step in. */
export const WHEEL_FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

/** The widths to try, widest first, in percent (font-stretch). */
export const STRETCHES = [100, 87.5, 75, 62.5] as const;
export type Stretch = (typeof STRETCHES)[number];

const PX = 12; // measured at a size the wheel uses: system fonts space their letters by size
const widths = new Map<string, number>();
let probe: SVGTextElement | null | undefined;

/** An SVG text of the wheel's own kind, off screen: measured the way the labels are drawn. (A canvas would
 *  be cheaper, but Safari's ignores the font's width.) Null where text can't be measured (tests). */
function measurer(): SVGTextElement | null {
  if (typeof document === "undefined") return null;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
  if (typeof text.getComputedTextLength !== "function") return null;
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("style", "position:absolute;width:0;height:0;visibility:hidden");
  for (const [k, v] of [["font-family", WHEEL_FONT], ["font-weight", "600"], ["font-size", String(PX)]]) text.setAttribute(k, v);
  svg.appendChild(text);
  document.body.appendChild(svg);
  return text;
}

/** The width of `text` in ems. Measured once per text; an estimate where it can't be measured. */
export function textWidth(text: string, stretch: Stretch = 100): number {
  const key = stretch + text;
  let w = widths.get(key);
  if (w === undefined) {
    if (probe === undefined || (probe && !probe.isConnected)) probe = measurer();
    if (probe) {
      probe.style.fontStretch = `${stretch}%`;
      probe.textContent = text;
      w = probe.getComputedTextLength() / PX;
    } else w = text.length * 0.6 * (1 - (100 - stretch) * 0.0045);
    widths.set(key, w);
  }
  return w;
}
