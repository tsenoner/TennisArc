// Page chrome: the header (which draw, which tour), and the lens switch with the key to its colours.
import { COLOR_DIMS, SEED_BANDS, timeBandLabels, type ColorDim } from "../color";
import type { SeedSort, TimeMode } from "../derive/standings";
import type { SlamIndex, Tour } from "../model";
import { availableYears, SLAM_ORDER, slamsForYear } from "../slams";
import type { Theme } from "../theme";
import { escapeHtml, icon, segBtn } from "./html";

const DIM_LABELS: Record<ColorDim, string> = { time: "Court time", seed: "Seeds", country: "Nations" };

export function renderControls(opts: {
  tour: Tour; theme: Theme;
  index?: SlamIndex; year?: number; slam?: string;
  slamOpen?: boolean; helpOpen?: boolean;
}): string {
  const tourBtn = (t: Tour) => segBtn("tour", "tour", t, t, opts.tour === t);
  return (
    `<header class="controls">` +
    `<a class="brand" href="/" aria-label="TennisArc home">` +
    `<img class="brand-mark" src="/logo.svg" width="28" height="28" alt="" />` +
    `<span class="brand-name">TennisArc</span></a>` +
    renderSlamPicker(opts) +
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

/** Where a slam sits in the calendar of every year, so two draws can be told earlier from later. */
const calendarSlot = (year: number, slam: string): number => year * SLAM_ORDER.length + (SLAM_ORDER as readonly string[]).indexOf(slam);

/** Which draw. Wide screens show the year and all four slams in the bar; narrow ones fold the same
 *  buttons into a menu whose trigger names the draw on screen, so the page always says where it is.
 *  All four slams of the year are always there. One with no draw can't be opened, and says why: it is
 *  still to come, or it is a gap (2020 had no Wimbledon). */
function renderSlamPicker(opts: { tour: Tour; index?: SlamIndex; year?: number; slam?: string; slamOpen?: boolean }): string {
  if (!opts.index || opts.year == null) return "";
  const years = availableYears(opts.index, opts.tour);
  const i = years.indexOf(opts.year);
  const slots = slamsForYear(opts.index, opts.year, opts.tour);
  // The same controls render twice: as a plain button group in the bar, and as ARIA menu items inside
  // the role="menu" popover. Only the roles differ.
  const yearStep = (dir: "left" | "right", target: number | undefined, menu: boolean) =>
    `<button class="ctrl icon-btn"${menu ? ' role="menuitem"' : ""} data-key="year-${dir}" data-action="year" data-year="${target ?? ""}"` +
    `${target == null ? " disabled" : ""} aria-label="${dir === "left" ? "Previous" : "Next"} year">${icon(dir)}</button>`;
  // later than every draw the tour has: not a gap, just not played yet
  const latest = Math.max(...opts.index.slams.filter((s) => s.tour === opts.tour).map((s) => calendarSlot(s.year, s.slam)));
  const slamBtn = (s: (typeof slots)[number], menu: boolean) => {
    const on = opts.slam === s.slam;
    const a11y = menu ? ` role="menuitemradio" aria-checked="${on}"` : (on ? ' aria-current="true"' : "");
    const live = s.entry?.status === "live" ? `<span class="live-dot" role="img" aria-label="live"></span>` : "";
    const why = s.entry ? "" : calendarSlot(opts.year!, s.slam) > latest ? "Not played yet" : "No draw";
    // the menu has a line for the reason; the bar has not, so there it is the button's tooltip and its
    // name to a screen reader
    const note = why && `<span class="${menu ? "slam-note" : "sr-only"}">${menu ? "" : ", "}${why}</span>`;
    return `<button data-action="slam" data-slam="${s.slam}" class="ctrl slam${on ? " active" : ""}"` +
      `${s.entry ? "" : ` disabled${menu ? "" : ` title="${why}"`}`}${a11y}>${escapeHtml(s.name)}${live}${note}</button>`;
  };
  const inner = (menu: boolean) =>
    `<div class="yr-row">${yearStep("left", years[i + 1], menu)}<span class="yr">${opts.year}</span>` +
    `${yearStep("right", years[i - 1], menu)}</div>` +
    slots.map((s) => slamBtn(s, menu)).join("");
  const cur = slots.find((s) => s.slam === opts.slam);
  const title = (name: string) => `${escapeHtml(name)} ${opts.year}${icon("down")}`;
  return (
    `<div class="seg slam-switch only-wide" role="group" aria-label="Grand Slam">${inner(false)}</div>` +
    `<div class="dd only-narrow">` +
    `<button class="ctrl dd-trig" data-action="toggle-menu" aria-haspopup="true" aria-expanded="${!!opts.slamOpen}">` +
    // Both forms of the title, the short one first: the stylesheet shows the full one whenever it fits and
    // the short one only when it doesn't (.dd-now in base.css). A screen reader always hears the full one.
    `<span class="dd-now"><span class="nm-short" aria-hidden="true">${title(cur?.abbr ?? "Slam")}</span>` +
    `<span class="nm-full">${title(cur?.name ?? "Grand Slam")}</span></span></button>` +
    (opts.slamOpen ? `<div class="dd-pop" role="menu" aria-label="Grand Slam">${inner(true)}</div>` : "") +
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
const sentence = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);
