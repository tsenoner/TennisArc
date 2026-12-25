// Who or what the wheel is naming: the float card, the centre pill and the zoom breadcrumbs.
import type { BirthFacts } from "../derive/player";
import type { NationRow } from "../derive/standings";
import { escapeHtml, flagImg, formatDuration } from "./html";

export interface ReadoutInfo extends BirthFacts {
  name: string;
  country: string;
  ranking: number | null;
  seed: number | null;
  eloLabel: string;        // e.g. "Clay ELO 2107" or "" when unknown
  roundLabel: string;      // e.g. "Quarter-final" / "out · R32" / "champion"
  sec: number;             // cumulative on-court seconds (0 if none)
  provisional: boolean;
  projected: boolean;      // subject is a projection (e.g. projected champion)
}

// The readout card's country line — shared so the player and nation cards can't drift apart.
const roCtryLine = (country: string): string =>
  `<div class="ro-ctry">${flagImg(country, 11)} ${escapeHtml(country)}</div>`;

/** The legible frosted card naming the hovered/pinned/focused player. The app renders one
 *  instance with cls "ro-float": the chart's top-left corner card on desktop, the docked
 *  strip above the chart on narrow viewports. Append "ro-idle" when it would only
 *  duplicate the centre finalist pill (desktop blanks it then). */
export function renderReadout(info: ReadoutInfo | null, cls = ""): string {
  const c = cls ? ` ${cls}` : "";
  if (!info) return `<div class="readout${c}" aria-hidden="true"></div>`;
  const rank = info.ranking != null ? `#${info.ranking}` : "";
  const seed = info.seed != null ? `seed ${info.seed}` : "";
  const meta1 = [rank, seed].filter(Boolean).join(" · ");
  // `*` (not "(live)") because a player's aggregate can be provisional from an in-progress match OR a
  // suspension-healed estimate — the same neutral marker the time leaderboard uses.
  const time = info.sec > 0 ? `${formatDuration(info.sec)}${info.provisional ? "*" : ""} on court` : "";
  const meta2 = [info.roundLabel, time].filter(Boolean).join(" · ");
  return (
    `<div class="readout filled${info.projected ? " projected" : ""}${c}">` +
    roCtryLine(info.country) +
    `<div class="ro-name">${escapeHtml(info.name)}</div>` +
    (meta1 ? `<div class="ro-meta">${escapeHtml(meta1)}</div>` : "") +
    (info.eloLabel ? `<div class="ro-elo">${escapeHtml(info.eloLabel)}</div>` : "") +
    (info.age != null
      ? `<div class="ro-meta">${info.age}y${info.birthdayNear ? ` · 🎂 ${escapeHtml(info.birthday)}` : ""}</div>`
      : "") +
    (meta2 ? `<div class="ro-meta">${escapeHtml(meta2)}</div>` : "") +
    `</div>`
  );
}

/** Nation-summary variant of the readout card: owns the float slot while a nation is
 *  selected on the Country lens (#7) — flag + ISO3 code and the still-in count. Same
 *  .readout chrome so the CSS and updateReadout's outerHTML swap treat both cards alike. */
export function renderNationReadout(
  info: Pick<NationRow, "country" | "entrants" | "stillIn">, cls = "",
): string {
  const c = cls ? ` ${cls}` : "";
  // Single-entrant nations are the MODAL nation size at a slam — "all 1 out" would be their card.
  const line = info.stillIn > 0 ? `${info.stillIn} of ${info.entrants} still in`
    : info.entrants === 1 ? "out" : `all ${info.entrants} out`;
  return (
    `<div class="readout filled ro-nation${c}">` +
    roCtryLine(info.country) +
    `<div class="ro-name">${escapeHtml(line)}</div>` +
    `</div>`
  );
}

/** Minimal finalist identity (flag + surname) holding the chart centre on every viewport
 *  — the constant anchor while the float readout names whoever is hovered/pinned (and the
 *  champion's only name when the readout idles or shows someone else, so it stays in the
 *  accessibility tree). Pointer-events pass through to the centre disc beneath. */
export function renderCenterId(iso3: string, name: string): string {
  if (!name) return "";
  return `<div class="center-id">${flagImg(iso3, 12)}<span>${escapeHtml(name)}</span></div>`;
}

/** Breadcrumb chips for a focused section: "‹ Full draw" (data-id="" on purpose — the
 *  focus branch accepts the empty id as "clear"), one tappable chip per ancestor section,
 *  then the current section's name as inert text. Rendered only while a focus is active. */
export function renderCrumbs(trail: { id: string; label: string }[], current: string): string {
  const chips = trail
    .map((t) => `<button class="crumb" data-action="focus" data-id="${escapeHtml(t.id)}">${escapeHtml(t.label)}</button>`)
    .join("");
  return (
    `<nav class="crumbs" aria-label="Zoom breadcrumbs">` +
    `<button class="crumb" data-action="focus" data-id="">‹ Full draw</button>` +
    chips +
    `<span class="crumb cur" aria-current="true">${escapeHtml(current)}</span></nav>`
  );
}

/** Centre-pill fallback while a focused section has no known occupant yet: names the
 *  section instead of a player (same pill chrome, no flag). */
export function renderCenterSection(title: string): string {
  if (!title) return "";
  return `<div class="center-id center-sec"><span>${escapeHtml(title)}</span></div>`;
}
