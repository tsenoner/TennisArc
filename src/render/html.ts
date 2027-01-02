// Small HTML building blocks shared by every renderer.
import { flagAssetUrl, flagEmoji } from "../flags";
import { ENTRY_WORDS, type EntryType } from "../model";

/** Escape text that may contain user/player data before embedding in HTML. */
export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string),
  );
}

/** Words with their first letter raised, to open a line or stand alone. */
export const sentence = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

/** Seconds → "45m" or "2h41" (hours + zero-padded minutes). */
export function formatDuration(sec: number): string {
  const m = Math.round(sec / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`;
}

/** Inline flag <img> from the bundled flag-icons set (identical on every platform);
 *  falls back to the emoji pair for codes outside the asset set. flag-icons are 4:3.
 *  Pass `alt` where the flag is the only thing that says the country (the cards, the rankings); leave it
 *  empty where a code sits beside it, or where it only decorates a name. */
export function flagImg(iso3: string, h: number, alt = ""): string {
  if (!iso3) return "";
  const url = flagAssetUrl(iso3);
  if (!url) return flagEmoji(iso3);
  return `<img class="flag" src="${escapeHtml(url)}" width="${((h * 4) / 3).toFixed(1)}" height="${h}" alt="${escapeHtml(alt)}" />`;
}

// One 16-unit grid, drawn with currentColor, so an icon always takes its control's ink in either theme.
const ICONS = {
  close: "M4 4l8 8M12 4l-8 8",
  down: "M4 6l4 4 4-4",
  left: "M10 3L5 8l5 5",
  right: "M6 3l5 5-5 5",
  zoomIn: "M7 2.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9M10.3 10.3L14 14M7 5v4M5 7h4",
  zoomOut: "M7 2.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9M10.3 10.3L14 14M5 7h4",
  search: "M7 2.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9M10.3 10.3L14 14",
  share: "M8 10V2.5M5 5l3-3 3 3M3.5 8.5v5h9v-5", // an arrow leaving a tray
  refresh: "M13 8a5 5 0 1 1-1.5-3.5M13 2v3h-3",
  external: "M6 3H3v10h10v-3M9 3h4v4M13 3L7.5 8.5",
  sun: "M8 5a3 3 0 1 1 0 6 3 3 0 0 1 0-6M8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3 3l1 1M12 12l1 1M3 13l1-1M12 4l1-1",
  moon: "M13 9.5A5.5 5.5 0 1 1 6.5 3 4.5 4.5 0 0 0 13 9.5z",
  help: "M5.8 6a2.2 2.2 0 1 1 3.3 1.9C8.3 8.4 8 8.8 8 9.6M8 12v.1",
} as const;
export type IconName = keyof typeof ICONS;

/** A decorative icon: its control carries the name, in text or aria-label. */
export const icon = (name: IconName): string =>
  `<svg class="icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="${ICONS[name]}"></path></svg>`;

/** The attributes of every link out of the app. */
export const NEW_TAB = 'target="_blank" rel="noopener noreferrer"';

/** One choice in a `.seg`: `key` names its data attribute, `value` what it picks. */
export const segBtn = (action: string, key: string, value: string, label: string, on: boolean): string =>
  `<button class="ctrl${on ? " active" : ""}" data-action="${action}" data-${key}="${value}" aria-pressed="${on}">${label}</button>`;

/** A name written whole and in a shorter form; the page shows whichever fits its line (.fit in base.css).
 *  `shorter` is a third form, for a line that may not hold even the short one: the match card on a phone,
 *  where the sets and the points stand beside the name. */
export const fitName = (full: string, short: string, shorter = ""): string =>
  (shorter
    ? `<span class="nm fit"><span class="fit-less" data-short="${escapeHtml(short)}" data-shorter="${escapeHtml(shorter)}"></span>`
    : `<span class="nm fit" data-short="${escapeHtml(short)}">`) +
  `<span class="nm-full">${escapeHtml(full)}</span></span>`;

/** A word or sign that stands for a longer one, which is its accessible name (and its tooltip, given one). */
export const mark = (cls: string, name: string, text = "", title = ""): string =>
  `<span class="${cls}" role="img" aria-label="${name}"${title && ` title="${title}"`}>${text}</span>`;

/** What follows a name: the seed, or for an unseeded player how they got into the draw (Q, WC, LL…), which
 *  a draw sheet prints in the same place. "" for a direct entrant. Either way it says what it is to a screen
 *  reader: a bare number is not a seed, and the code is shorthand. */
export function seedTag(who: { seed: number | null; entry: EntryType } | null | undefined): string {
  if (!who) return "";
  if (who.seed != null) return ` <span class="seed"><span class="sr-only">seed </span>${who.seed}</span>`;
  const words = who.entry && ENTRY_WORDS[who.entry];
  return words ? ` ${mark("seed", words, who.entry!, sentence(words))}` : "";
}

/** A card's top line: what it is about (`title` and `extra` are HTML) and the ✕ that puts it away. */
export const cardHead = (title: string, about: "match" | "player", extra = ""): string =>
  `<div class="card-hd"><h2>${title}</h2>${extra}` +
  `<button class="icon-btn card-close" data-action="close-card" aria-label="Close ${about}">${icon("close")}</button></div>`;
