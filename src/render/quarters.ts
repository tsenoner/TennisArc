// The wheel's four corners. A circle in a square leaves them empty, so they hold the zoom controls, always
// in the same place: the full draw names its four quarters there; a zoomed section, the ways out of it.
import type { QuarterOwner, SectionName } from "../derive/bracket";
import { escapeHtml, flagImg, icon } from "./html";

const PLACE = ["tr", "br", "bl", "tl"] as const;

/** One corner. `data-key` is its place: zooming changes what a corner does, not where it is. */
const corner = (place: (typeof PLACE)[number], id: string, aria: string, body: string, more = { cls: "", occupant: "", sub: "" }): string =>
  `<button class="corner ${place}${more.cls}" data-key="${place}" data-action="focus" data-id="${escapeHtml(id)}" ` +
  `data-occupant="${escapeHtml(more.occupant)}" aria-label="${escapeHtml(aria)}"><span class="corner-name">${body}</span>` +
  (more.sub ? `<span class="corner-sub">${more.sub}</span>` : "") + `</button>`;

/** The four quarters, in the order the wheel draws them (quarterOwners'): clockwise from the top right. */
export const renderQuarterCorners = (quarters: QuarterOwner[]): string =>
  quarters.map((q, i) => corner(
    PLACE[i], q.nodeId,
    `Zoom to ${q.title}${q.seed != null ? `, seed ${q.seed}` : ""}${q.out ? ", out" : ""}`,
    flagImg(q.country, 10) + escapeHtml(q.short),
    { cls: q.out ? " is-out" : "", occupant: q.playerId ?? "", sub: q.seed != null ? `Seed ${q.seed}` : "" },
  )).join("");

export interface SectionLink extends SectionName { id: string; }

/** The corners of a zoomed section: out to the full draw, out one level, and the sections either side.
 *  A corner has room for a name, not for "Auger-Aliassime's quarter": the full title is the accessible name. */
export const renderZoomCorners = (
  { title, up, prev, next }: { title: string; up: SectionLink | null; prev: SectionLink; next: SectionLink },
): string =>
  `<nav aria-label="Zoomed to ${escapeHtml(title)}">` +
  corner("tl", "", "Full draw", `${icon("left")}Full draw`) +
  (up ? corner("tr", up.id, `Zoom out to ${up.title}`, `${icon("zoomOut")}Zoom out`) : "") +
  corner("bl", prev.id, `Previous: ${prev.title}`, `${icon("left")}${escapeHtml(prev.short)}`) +
  corner("br", next.id, `Next: ${next.title}`, `${escapeHtml(next.short)}${icon("right")}`) +
  `</nav>`;
