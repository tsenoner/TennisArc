// Page chrome: the header (which draw, which tour), and the lens switch with the key to its colours.
import { COLOR_DIMS, SEED_BANDS, timeBandLabels, type ColorDim } from "../color";
import type { SeedSort, TimeMode } from "../derive/standings";
import type { SlamIndex, Tour } from "../model";
import { eventNames } from "../slams";
import type { Theme } from "../theme";
import { escapeHtml, icon, segBtn, sentence } from "./html";

const DIM_LABELS: Record<ColorDim, string> = { time: "Court time", seed: "Seeds", country: "Nations" };

export function renderControls(opts: {
  tour: Tour; theme: Theme;
  index?: SlamIndex; year?: number; slam?: string;
  browserOpen?: boolean; helpOpen?: boolean;
}): string {
  const tourBtn = (t: Tour) => segBtn("tour", "tour", t, t, opts.tour === t);
  return (
    `<header class="controls">` +
    `<a class="brand" href="/" aria-label="TennisArc home">` +
    `<img class="brand-mark" src="/logo.svg" width="28" height="28" alt="" />` +
    `<span class="brand-name">TennisArc</span></a>` +
    renderDrawTitle(opts) +
    `<div class="seg tour-seg" role="group" aria-label="Tour">${tourBtn("ATP")}${tourBtn("WTA")}</div>` +
    `<div class="tools">` +
    // the words show where the bar has room for them (search.css); pressing "/" opens it too
    `<button class="ctrl icon-btn find-btn" data-action="find-player" aria-haspopup="dialog" aria-label="Find a player" title="Find a player (press /)">` +
    `${icon("search")}<span class="find-btn-words">Find a player</span></button>` +
    `<button class="ctrl icon-btn theme" data-action="theme" aria-label="Switch to ${opts.theme === "dark" ? "light" : "dark"} theme">${icon(opts.theme === "dark" ? "sun" : "moon")}</button>` +
    // aria-expanded mirrors the dialog's open state (help-overlay.ts keeps it in sync on toggle)
    `<button class="ctrl icon-btn help" data-action="toggle-help" aria-haspopup="dialog" aria-expanded="${!!opts.helpOpen}" aria-label="Help">${icon("help")}</button>` +
    `</div></header>`
  );
}

/** Which draw: the title of the one on screen, which opens the tournament browser (render/browser.ts) where
 *  every other draw is. The page always says where it is. */
function renderDrawTitle(opts: { tour: Tour; index?: SlamIndex; year?: number; slam?: string; browserOpen?: boolean }): string {
  if (!opts.index || opts.year == null || !opts.slam) return "";
  const { name, abbr } = eventNames(opts.index, { tour: opts.tour, year: opts.year, slam: opts.slam });
  const title = (words: string) => `${escapeHtml(words)} ${opts.year}${icon("down")}`;
  return (
    `<div class="dd">` +
    `<button class="ctrl dd-trig" data-action="browse" aria-haspopup="dialog" aria-expanded="${!!opts.browserOpen}" title="All tournaments">` +
    // Both forms of the title, the short one first: the stylesheet shows the full one whenever it fits and
    // the short one only when it doesn't (.dd-now in base.css). A screen reader always hears the full one.
    `<span class="dd-now"><span class="nm-short" aria-hidden="true">${title(abbr)}</span>` +
    `<span class="nm-full">${title(name)}</span></span></button>` +
    `</div>`
  );
}

/** The lens switch: one choice sets both what the wheel's colours mean and which list is below. */
export function renderLensBar(dim: ColorDim): string {
  const tab = (d: ColorDim) => segBtn("colordim", "dim", d, DIM_LABELS[d], dim === d);
  return `<div class="seg wide lens-seg" role="group" aria-label="Colour the wheel by">${COLOR_DIMS.map(tab).join("")}</div>`;
}

/** The key to the wheel's colours, heading the lens's list: every step as a swatch with its meaning in
 *  words. Court time's hours differ by tour and by what the lens shows (color.ts's TIME_BANDS and
 *  MATCH_TIME_BANDS), so the key prints the ones for the draw and the mode on screen. */
export function renderLegend(
  dim: ColorDim, seedSort: SeedSort = "seed", hasPending = false, tour: Tour = "ATP", timeMode: TimeMode = "total",
): string {
  const swatch = (cls: string, label: string) =>
    `<span class="legend-key"><i class="${cls}" aria-hidden="true"></i>${label}</span>`;
  // Early in a slam the wheel is mostly "not played yet" outlines: name them so the scaffold doesn't
  // read as a gap. Every lens has the pending tier: projections carry no hue anywhere.
  const pending = hasPending ? swatch("legend-pending", "Not played yet") : "";
  const key = dim === "time"
    ? `<span class="sr-only">${timeMode === "match" ? "Length of each match" : "Hours on court so far"}: </span>` +
      timeBandLabels(tour, timeMode).map((label, i) => swatch(`legend-step t${i + 1}`, i ? label : sentence(label))).join("")
    : dim === "seed"
      ? `<span class="legend-key">${seedSort === "elo" ? "Elo rank" : "Seed"}</span>` +
        SEED_BANDS.map((band) => swatch(`legend-step s${band.step + 1}`, band.label)).join("")
      : `<span class="legend-key">Tap a player or a nation to light it up</span>`;
  return `<div class="legend">${key}${pending}</div>`;
}
