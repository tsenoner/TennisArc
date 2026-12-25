// Page chrome around the wheel: the header (tour / slam / lens / theme / help) and the legend.
import { COLOR_DIMS, type ColorDim } from "../color";
import type { SeedSort } from "../derive/standings";
import type { SlamIndex, Tour } from "../model";
import { availableYears, slamsForYear } from "../slams";
import type { Theme } from "../theme";
import { escapeHtml } from "./html";

const DIM_LABELS: Record<ColorDim, string> = { time: "Time", seed: "Seed", country: "Country" };

export function renderControls(opts: {
  tour: Tour; colorDim: ColorDim; theme: Theme;
  index?: SlamIndex; year?: number; slam?: string;
  open?: "slam" | "lens"; helpOpen?: boolean;
}): string {
  const tours: Tour[] = ["ATP", "WTA"];
  const tourBtn = (t: Tour) =>
    `<button class="ctrl${opts.tour === t ? " active" : ""}" data-action="tour" data-tour="${t}" aria-pressed="${opts.tour === t}">${t}</button>`;
  // `menu` switches a button from plain group semantics (aria-pressed / aria-current) to ARIA
  // menu-item semantics, used when the same control is rendered inside a role="menu" popover.
  const dimBtn = (d: ColorDim, menu = false) => {
    const sel = opts.colorDim === d;
    const a11y = menu ? ` role="menuitemradio" aria-checked="${sel}"` : ` aria-pressed="${sel}"`;
    return `<button class="ctrl${sel ? " active" : ""}"${a11y} data-action="colordim" data-dim="${d}">${DIM_LABELS[d]}</button>`;
  };

  let switcher = "";          // inline slam switcher (desktop / .only-wide)
  let slamDD = "";            // narrow dropdown wrapping the same year/slam buttons
  if (opts.index && opts.year != null) {
    const years = availableYears(opts.index, opts.tour);
    const i = years.indexOf(opts.year);
    const prevY = i >= 0 && i + 1 < years.length ? years[i + 1] : "";
    const nextY = i > 0 ? years[i - 1] : "";
    const yearStep = (delta: number, target: number | "", menu = false) =>
      `<button class="ctrl yr-step"${menu ? ' role="menuitem"' : ""} data-action="year" data-year="${target}"${target === "" ? " disabled" : ""} aria-label="${delta < 0 ? "Previous" : "Next"} year">${delta < 0 ? "◀" : "▶"}</button>`;
    const slamsHere = slamsForYear(opts.index, opts.year, opts.tour);
    const slamBtn = (s: (typeof slamsHere)[number], menu = false) => {
      const on = opts.slam === s.slam;
      const off = s.entry ? "" : " disabled";
      const live = s.entry?.status === "live" ? " live" : "";
      const a11y = menu ? ` role="menuitemradio" aria-checked="${on}"` : (on ? ' aria-current="true"' : "");
      return `<button data-action="slam" data-slam="${s.slam}" class="ctrl slam${on ? " active" : ""}${live}"${off ? " disabled" : ""}${a11y} data-surface="${s.surface}" title="${s.entry ? escapeHtml(s.entry.name) : s.slam + " — not available"}">${s.abbr}</button>`;
    };
    const inner = (menu: boolean) =>
      yearStep(-1, prevY, menu) + `<span class="yr">${opts.year}</span>` + yearStep(1, nextY, menu) +
      slamsHere.map((s) => slamBtn(s, menu)).join("");
    switcher =
      `<div class="seg slam-switch only-wide" role="group" aria-label="Grand Slam">` + inner(false) + `</div>`;
    const cur = slamsHere.find((s) => s.slam === opts.slam);
    const slamOpen = opts.open === "slam";
    slamDD =
      `<div class="dd only-narrow">` +
      `<button class="ctrl dd-trig" data-action="toggle-menu" data-menu="slam" aria-haspopup="true" aria-expanded="${slamOpen}">` +
      `${opts.year} ${escapeHtml(cur?.abbr ?? "Slam")} <span class="dd-caret" aria-hidden="true">▾</span></button>` +
      (slamOpen ? `<div class="dd-pop dd-pop-slam" role="menu"><div class="dd-slam">${inner(true)}</div></div>` : "") +
      `</div>`;
  }

  const lensOpen = opts.open === "lens";
  const lensInline = `<div class="seg lens-seg only-wide" role="group" aria-label="Colour by">${COLOR_DIMS.map((d) => dimBtn(d)).join("")}</div>`;
  const lensDD =
    `<div class="dd dd-right only-narrow">` +
    `<button class="ctrl dd-trig" data-action="toggle-menu" data-menu="lens" aria-haspopup="true" aria-expanded="${lensOpen}">` +
    `${DIM_LABELS[opts.colorDim]} <span class="dd-caret" aria-hidden="true">▾</span></button>` +
    (lensOpen ? `<div class="dd-pop" role="menu">${COLOR_DIMS.map((d) => dimBtn(d, true)).join("")}</div>` : "") +
    `</div>`;

  return (
    `<header class="controls">` +
    `<a class="brand" href="/" aria-label="TennisArc home">` +
    `<img class="brand-mark" src="/logo.svg" width="28" height="28" alt="" />` +
    `<span class="brand-name">Tennis<span>Arc</span></span></a>` +
    `<div class="seg tour-seg" role="group" aria-label="Tour">${tours.map(tourBtn).join("")}</div>` +
    switcher + slamDD +
    lensInline + lensDD +
    `<button class="ctrl theme" data-action="theme" aria-label="Toggle theme">${opts.theme === "dark" ? "☀" : "☾"}</button>` +
    // aria-expanded mirrors the dialog's open state (help-overlay.ts keeps it in sync on toggle),
    // matching the slam/lens dd-trig disclosure pattern above so SR users hear the state change.
    `<button class="ctrl help" data-action="toggle-help" aria-haspopup="dialog" aria-expanded="${!!opts.helpOpen}" aria-label="Help">?</button>` +
    // Octicon "issue-opened"; the text label hides on phones (icon-only) to free header width
    `<a class="ctrl issues-link" href="https://github.com/tsenoner/TennisArc/issues" target="_blank" rel="noopener noreferrer" aria-label="Report an issue on GitHub">` +
    `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M8 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z"/><path fill="currentColor" d="M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0ZM1.5 8a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Z"/></svg>` +
    `<span class="issues-label">Issues</span></a>` +
    `</header>`
  );
}

export function renderLegend(dim: ColorDim, seedSort: SeedSort = "seed", hasPending = false): string {
  // Early in a slam the wheel is mostly "not yet played" grey — name it so the scaffold doesn't
  // read as a gap. Every lens has the pending tier now: projections carry no hue anywhere.
  const pendingKey = hasPending
    ? `<span class="legend-key"><i class="legend-pending" aria-hidden="true"></i>not played yet</span>` : "";
  if (dim === "country") return `<div class="legend">Colour: nationality${pendingKey}</div>`;
  const label = dim === "time" ? "fresh → most court time"
    : dim === "seed" && seedSort === "elo" ? "weaker → stronger (ELO)"
    : "unseeded → top seed";
  const grad = dim === "seed" ? "legend-grad seed" : "legend-grad";
  return `<div class="legend"><span class="${grad}" aria-hidden="true"></span><span>${label}</span>${pendingKey}</div>`;
}
