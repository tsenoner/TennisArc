// Small HTML building blocks shared by every renderer.
import { flagAssetUrl, flagEmoji } from "../flags";

/** Escape text that may contain user/player data before embedding in HTML. */
export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string),
  );
}

/** Seconds → "45m" or "2h41" (hours + zero-padded minutes). */
export function formatDuration(sec: number): string {
  const m = Math.round(sec / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`;
}

/** Inline flag <img> from the bundled flag-icons set (identical on every platform);
 *  falls back to the emoji pair for codes outside the asset set. flag-icons are 4:3.
 *  Pass `alt` where no country text sits beside the flag (e.g. the match card) —
 *  everywhere else the adjacent ISO code carries the meaning and alt stays empty. */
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
