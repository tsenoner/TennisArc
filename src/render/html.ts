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
 *  Pass `alt` where no country text sits beside the flag (e.g. match insight) —
 *  everywhere else the adjacent ISO code carries the meaning and alt stays empty. */
export function flagImg(iso3: string, h: number, alt = ""): string {
  const url = flagAssetUrl(iso3);
  if (!url) return flagEmoji(iso3);
  return `<img class="flag" src="${escapeHtml(url)}" width="${((h * 4) / 3).toFixed(1)}" height="${h}" alt="${escapeHtml(alt)}" />`;
}
