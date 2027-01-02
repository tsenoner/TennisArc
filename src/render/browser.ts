// The tournament browser: every draw the app holds, as a season's calendar and as the Grand Slams' roll of
// champions. Pure: a model in, the dialog's HTML out (controllers/browser.ts owns what is open and chosen).
import { formatBirthday, shortSurname, nameCode, surname } from "../derive/player";
import { lazyFormat } from "../derive/schedule";
import { tierOf, type AvailableSlam, type SlamIndex, type Tier, type Tour } from "../model";
import { availableYears, missingSlam, slamsForYear, startDay, tourEventsForYear, type SlamSlot } from "../slams";
import { escapeHtml, fitName, icon, mark } from "./html";

export type BrowserView = "season" | "champions";
/** Which tiers the season's list shows. */
export const TIER_FILTERS = ["all", "1000", "500", "250"] as const;
export type TierFilter = (typeof TIER_FILTERS)[number];
interface Draw { tour: Tour; year: number; slam: string; }

export interface BrowserModel {
  index: SlamIndex;
  view: BrowserView;
  tour: Tour;          // the tour being browsed, which need not be the one on screen
  year: number;        // the season on show
  tier: TierFilter;
  here: Draw;          // the draw on screen: its link is the marked one
  href(draw: Draw): string;
}

// Days and months as the rest of the app writes them (en-GB: "12 Jan"). A manifest's days are calendar days
// at the venue, so they are read in UTC and never move with the viewer's zone.
// The short month is the app's own table, not the engine's: "Sept" in Chromium is "Sep" in WebKit.
const MONTH = lazyFormat({ month: "long", timeZone: "UTC" });
const utc = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
const day = formatBirthday; // "12 Jan" from an ISO day, read in UTC
const monthName = (iso: string): string => MONTH.format(utc(iso));

/** "12–18 Jan", or "29 Jun – 12 Jul" across two months; the first day alone when the last isn't known. */
export function dateRange(start: string, end?: string): string {
  if (!end || end === start) return day(start);
  return start.slice(0, 7) === end.slice(0, 7) ? `${utc(start).getUTCDate()}–${day(end)}` : `${day(start)} – ${day(end)}`;
}

/** A champion's family name in the forms a narrow cell may need: whole, the scoreboard's short form where it
 *  has one, then its three letters. Never cut. A name of four letters or fewer has no shorter form: three
 *  capitals are no narrower than it ("DAR" is wider than "Dart" in Liberation Sans, the CI runner's font). */
function champion(full: string): string {
  const family = surname(full), short = shortSurname(family), code = nameCode(family);
  return family.length <= 4 ? escapeHtml(family) : short ? fitName(family, short, code) : fitName(family, code);
}

/** What an edition says for itself: who won it, or where it stands. `words` is the same for a screen reader. */
function standing(e: AvailableSlam): { html: string; words: string } {
  if (e.status === "live") return { html: `<span class="tb-live"><span class="live-dot" aria-hidden="true"></span>In play</span>`, words: "in play" };
  if (e.status === "upcoming") return e.start
    ? { html: `From ${day(e.start)}`, words: `from ${day(e.start)}` } : { html: "Upcoming", words: "upcoming" };
  return e.champion ? { html: champion(e.champion), words: `won by ${e.champion}` } : { html: `<span class="tb-view">View</span>`, words: "view the draw" };
}

const isHere = (m: BrowserModel, e: Draw): boolean => m.here.tour === e.tour && m.here.year === e.year && m.here.slam === e.slam;
const linkAttrs = (m: BrowserModel, e: AvailableSlam, label: string): string =>
  `href="${escapeHtml(m.href(e))}" data-tb="draw" data-tour="${e.tour}" data-year="${e.year}" data-slam="${escapeHtml(e.slam)}"` +
  `${isHere(m, e) ? ' aria-current="page"' : ""} aria-label="${escapeHtml(label)}"`;

/** One choice of a `.seg` in the dialog: `what` names the choice and its data attribute, `value` what it picks. */
const press = (what: string, value: string, label: string, on: boolean): string =>
  `<button class="ctrl${on ? " active" : ""}" data-tb="${what}" data-${what}="${value}" data-fk="${what}-${value}" aria-pressed="${on}">${label}</button>`;

// ---- the season ----

/** The year rail: every year with a draw on one line, oldest first, as many as the line holds, the chosen
 *  one kept in view (controllers/browser.ts scrolls it there). One tab stop: the arrow keys, Home and End
 *  move the choice. */
function yearRail(years: number[], year: number): string {
  const at = years.indexOf(year);
  const step = (dir: "left" | "right", to: number | undefined) =>
    `<button class="icon-btn tb-step" data-tb="year" data-year="${to ?? ""}" data-fk="step-${dir}"${to == null ? " disabled" : ""} ` +
    `aria-label="${dir === "left" ? "Previous" : "Next"} year">${icon(dir)}</button>`;
  return `<div class="tb-years">${step("left", years[at - 1])}` +
    `<div class="tb-rail" role="radiogroup" aria-label="Year">` +
    years.map((y) =>
      `<button class="tb-year${y % 10 === 0 ? " decade" : ""}" role="radio" aria-checked="${y === year}" tabindex="${y === year ? 0 : -1}" ` +
      `data-tb="year" data-year="${y}"${y === year ? ' data-fk="year"' : ""}>${y}</button>`).join("") +
    `</div>${step("right", years[at + 1])}</div>`;
}

function slamCell(m: BrowserModel, s: SlamSlot): string {
  const name = `<span class="tb-slam-name">${fitName(s.name, s.abbr)}</span>`;
  if (!s.entry) return `<li><span class="tb-slam none">${name}<span class="tb-state">${missingSlam(m.index, m.tour, m.year, s.slam)}</span></span></li>`;
  const st = standing(s.entry);
  return `<li><a class="tb-slam" ${linkAttrs(m, s.entry, `${s.name} ${m.year}, ${st.words}`)}>${name}<span class="tb-state">${st.html}</span></a></li>`;
}

const TIER_WORD: Record<Tier, string> = { slam: "Grand Slam", finals: "Finals", "1000": "1000", "500": "500", "250": "250" };

function eventRow(m: BrowserModel, e: AvailableSlam): string {
  const st = standing(e), tier = TIER_WORD[tierOf(e)];
  const when = e.start ? dateRange(e.start, e.end) : "";
  return `<li><a class="tb-ev" ${linkAttrs(m, e, `${e.name} ${e.year}, ${e.tour} ${tier}, ${e.surface}${when && `, ${when}`}, ${st.words}`)}>` +
    `<span class="tb-when">${when}</span><span class="tb-name">${escapeHtml(e.name)}</span>` +
    `<span class="tb-tier">${tier}</span><span class="tb-surface">${escapeHtml(e.surface)}</span>` +
    `<span class="tb-state">${st.html}</span></a></li>`;
}

function season(m: BrowserModel, years: number[]): string {
  const all = tourEventsForYear(m.index, m.year, m.tour);
  const shown = m.tier === "all" ? all : all.filter((e) => tierOf(e) === m.tier);
  const months = new Map<string, AvailableSlam[]>();
  for (const e of shown) {
    const key = monthName(startDay(e));
    months.set(key, [...(months.get(key) ?? []), e]);
  }
  const chips = all.length
    ? `<div class="seg tb-tiers" role="group" aria-label="Tournaments shown">` +
      TIER_FILTERS.map((t) => press("tier", t, t === "all" ? "All" : t, m.tier === t)).join("") + `</div>` : "";
  const list = !all.length ? `<p class="tb-none">No other tournaments for ${m.year} yet.</p>`
    : !shown.length ? `<p class="tb-none">No ${m.tier} tournaments in ${m.year}.</p>`
      : [...months].map(([name, events]) =>
        `<section class="tb-month"><h3>${name}</h3><ul>${events.map((e) => eventRow(m, e)).join("")}</ul></section>`).join("");
  return yearRail(years, m.year) +
    `<div class="tb-body" tabindex="-1"><ul class="tb-slams" aria-label="Grand Slams, ${m.year}">` +
    slamsForYear(m.index, m.year, m.tour).map((s) => slamCell(m, s)).join("") + `</ul>${chips}${list}</div>`;
}

// ---- the Grand Slam champions ----

function boardCell(m: BrowserModel, year: number, s: SlamSlot): string {
  if (!s.entry) return `<td>${mark("tb-gap", missingSlam(m.index, m.tour, year, s.slam), "–")}</td>`;
  const st = standing(s.entry);
  return `<td><a class="tb-cell" ${linkAttrs(m, s.entry, `${s.name} ${year}, ${st.words}`)}>${st.html}</a></td>`;
}

function champions(m: BrowserModel, years: number[]): string {
  const head = slamsForYear(m.index, m.year, m.tour)
    .map((s) => `<th scope="col"><span class="tb-col">${fitName(s.name, s.abbr)}</span></th>`).join("");
  const rows = [...years].reverse().map((y) =>
    `<tr><th scope="row">${y}</th>${slamsForYear(m.index, y, m.tour).map((s) => boardCell(m, y, s)).join("")}</tr>`).join("");
  return `<div class="tb-body" tabindex="-1"><table class="tb-board"><caption class="sr-only">Grand Slam champions, ${m.tour === "WTA" ? "women" : "men"}, newest first</caption>` +
    `<thead><tr><th scope="col">Year</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

/** The dialog. Every draw in it is a real link (middle-click and copy work); the draw on screen is marked. */
export function renderBrowser(m: BrowserModel): string {
  const years = availableYears(m.index, m.tour).reverse(); // oldest first
  return `<div class="tb-scrim" data-tb="close"></div>` +
    `<div class="tb" role="dialog" aria-modal="true" aria-label="Tournaments">` +
    `<div class="tb-head">` +
    `<div class="seg tb-views" role="group" aria-label="Show">` +
    press("view", "season", "Season", m.view === "season") +
    press("view", "champions", "Grand Slam champions", m.view === "champions") + `</div>` +
    `<div class="seg tb-tour" role="group" aria-label="Tour">${press("tour", "ATP", "ATP", m.tour === "ATP")}${press("tour", "WTA", "WTA", m.tour === "WTA")}</div>` +
    `<button class="icon-btn tb-close" data-tb="close" data-fk="close" aria-label="Close">${icon("close")}</button></div>` +
    (years.length ? (m.view === "season" ? season(m, years) : champions(m, years))
      : `<div class="tb-body"><p class="tb-none">No ${m.tour === "WTA" ? "women’s" : "men’s"} draws yet.</p></div>`) +
    `</div>`;
}
