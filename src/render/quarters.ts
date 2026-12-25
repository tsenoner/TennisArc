// The wheel's four corners. A circle in a square leaves them empty, so they hold the zoom controls, always
// in the same place: the full draw names its four quarters there; a zoomed section, the ways out of it.
import { escapeHtml, flagImg, icon } from "./html";

/** A quarter named for its owner (view.ts fills it from derive/bracket.ts's QuarterOwner). Order matters:
 *  index 0-3 → top-right, bottom-right, bottom-left, top-left, as the wheel draws them. */
export interface QuarterLabel {
  nodeId: string;          // r.0.0 (TR), r.0.1 (BR), r.1.0 (BL), r.1.1 (TL)
  playerId: string | null; // null = all-TBD quarter → numbered label, still a control
  surname: string;         // "" when there is no owner
  country: string;
  seed: number | null;
  out: boolean;            // eliminated owner: the name dims, and the accessible name says so
}

const PLACE = ["tr", "br", "bl", "tl"] as const;

export function renderQuarterCorners(quarters: QuarterLabel[]): string {
  return quarters.map((q, i) => {
    const name = q.surname || `Quarter ${i + 1}`;
    const sub = q.surname && q.seed != null ? `Seed ${q.seed}` : "";
    const label = `Zoom to ${q.surname ? `${q.surname}'s quarter` : `quarter ${i + 1}`}` +
      (sub ? `, seed ${q.seed}` : "") + (q.out ? ", out" : "");
    return `<button class="corner ${PLACE[i]}${q.out ? " is-out" : ""}" data-action="focus" data-id="${escapeHtml(q.nodeId)}" ` +
      `data-occupant="${escapeHtml(q.playerId ?? "")}" aria-label="${escapeHtml(label)}">` +
      `<span class="corner-name">${flagImg(q.country, 10)}${escapeHtml(name)}</span>` +
      (sub ? `<span class="corner-sub">${sub}</span>` : "") + `</button>`;
  }).join("");
}

export interface SectionLink { id: string; label: string; }

/** The corners of a zoomed section: out to the full draw, out one level, and the sections either side. */
export function renderZoomCorners(
  { title, up, prev, next }: { title: string; up: SectionLink | null; prev: SectionLink; next: SectionLink },
): string {
  const btn = (place: string, id: string, aria: string, body: string) =>
    `<button class="corner ${place}" data-action="focus" data-id="${escapeHtml(id)}" aria-label="${escapeHtml(aria)}"><span class="corner-name">${body}</span></button>`;
  // A corner has room for a name, not for "Auger-Aliassime's quarter": the full title is the accessible name.
  const short = (l: SectionLink) => escapeHtml(l.label.replace(/'s \w+$/, ""));
  return `<nav aria-label="Zoomed to ${escapeHtml(title)}">` +
    btn("tl", "", "Full draw", `${icon("left")}Full draw`) +
    (up ? btn("tr", up.id, `Zoom out to ${up.label}`, `${icon("zoomOut")}Zoom out`) : "") +
    btn("bl", prev.id, `Previous: ${prev.label}`, `${icon("left")}${short(prev)}`) +
    btn("br", next.id, `Next: ${next.label}`, `${short(next)}${icon("right")}`) +
    `</nav>`;
}
