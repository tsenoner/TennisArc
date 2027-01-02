// The tournament browser, opened from the draw's title in the header. Like Help and the search it lives in a
// host of its own OUTSIDE the app root, so a redraw behind it (a live score) can't take its scroll position
// or its focus. What is chosen inside it (view, tour, season, tiers) is its own; picking a draw is the app's.
import type { Tour } from "../model";
import { buildRoute } from "../route";
import { availableYears, pickDefaultSlam } from "../slams";
import { renderBrowser, type BrowserView, type TierFilter } from "../render/browser";
import type { AppState, DrawRef } from "./state";

export interface TournamentBrowser {
  /** Open it on the season of the draw on screen, or close it (and hand focus back to the title) if it is open. */
  toggle(): void;
}

const FOCUSABLE = 'a[href], button:not([disabled]):not([tabindex="-1"])';

export function createBrowser(
  { root, state, signal, drawHeader, go }:
    { root: HTMLElement; state: AppState; signal: AbortSignal; drawHeader: () => void; go: (draw: DrawRef) => void },
): TournamentBrowser {
  const host = document.createElement("div"); // in the page only while the browser is open
  let view: BrowserView = "season", tour: Tour = "ATP", year = 0, tier: TierFilter = "all";
  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => host.querySelector<T>(sel);

  /** Keep the chosen year in view on a rail that is full of years: in the middle while there are years on
   *  both sides to fill it, and against the end it belongs to when it is the latest or the oldest (the rail
   *  never scrolls past its years, so no half of it stands empty). At once: the rail is drawn anew with
   *  every choice, and a smooth scroll on a new element starts from its beginning in WebKit, sweeping the
   *  whole history past. */
  function placeYear(): void {
    const rail = $(".tb-rail"), on = $('.tb-year[aria-checked="true"]');
    if (!rail || !on) return;
    const middle = on.offsetLeft - (rail.clientWidth - on.offsetWidth) / 2; // the rail is the years' offset parent
    rail.scrollLeft = Math.max(0, Math.min(rail.scrollWidth - rail.clientWidth, middle));
    markEdges(rail);
  }
  /** Which ends of the rail have years out of sight: those fade out (browser.css), an end that is reached
   *  does not, so the latest year is never dimmed for a year that does not exist. */
  function markEdges(rail: HTMLElement): void {
    rail.classList.toggle("more-before", rail.scrollLeft > 1);
    rail.classList.toggle("more-after", rail.scrollLeft < rail.scrollWidth - rail.clientWidth - 1);
  }

  /** Draw it again after a choice, with focus on the control that made it: `focusKey` names it (Safari does
   *  not focus a button it is told to press, so what has the focus is not always what was pressed). A step
   *  that has reached the end of the rail can't be pressed again: focus goes to the year it brought. */
  function render(focusKey?: string): void {
    if (!state.index) return;
    const held = focusKey ?? (document.activeElement as HTMLElement | null)?.dataset?.fk;
    host.innerHTML = renderBrowser({
      index: state.index, view, tour, year, tier, here: state,
      href: (d) => buildRoute({ ...d, view: state.colorDim, sub: state.seedSort }),
    });
    placeYear();
    const to = (held && $(`[data-fk="${held}"]:not([disabled])`)) || $('[data-fk="year"]') || $(".tb-body");
    to?.focus({ preventScroll: true });
  }

  /** The season on show follows the tour: a year the other tour has no draw for gives way to its latest. */
  function settleYear(): void {
    if (!state.index) return;
    const years = availableYears(state.index, tour);
    if (!years.includes(year)) year = pickDefaultSlam(state.index, tour)?.year ?? years[0] ?? year;
  }

  function open(): void {
    if (state.browserOpen || !state.index) return;
    state.browserOpen = true;
    view = "season"; tour = state.tour; year = state.year; tier = "all";
    settleYear();
    drawHeader(); // the title says it is open
    // The page behind can't be focused, pressed or read while this is up; a press on it only closes.
    root.setAttribute("inert", "");
    document.body.appendChild(host);
    render("year");
    // the draw on screen, in view and under the keyboard
    const here = $('[aria-current="page"]');
    here?.scrollIntoView?.({ block: "center" });
    here?.focus({ preventScroll: true });
  }

  function close(refocus = true): void {
    if (!state.browserOpen) return;
    state.browserOpen = false;
    root.removeAttribute("inert");
    host.remove();
    host.replaceChildren();
    drawHeader();
    if (refocus) root.querySelector<HTMLElement>('[data-action="browse"]')?.focus({ preventScroll: true });
  }

  signal.addEventListener("abort", () => close(false));

  host.addEventListener("click", (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-tb]");
    if (!el || el.hasAttribute("disabled")) return;
    const d = el.dataset;
    switch (d.tb) {
      case "close": close(); break;
      case "view": view = d.view as BrowserView; render(d.fk); break;
      case "tour": tour = d.tour as Tour; settleYear(); render(d.fk); break;
      case "tier": tier = d.tier as TierFilter; render(d.fk); break;
      case "year":
        if (!Number(d.year)) break;
        year = Number(d.year);
        render(d.fk ?? "year"); // a step names itself; a year of the rail is the chosen one once it is pressed
        break;
      case "draw": {
        // a plain press opens the draw here; anything else (a new tab, a copy) is the link's own business
        const me = e as MouseEvent;
        if (me.button || me.metaKey || me.ctrlKey || me.shiftKey || me.altKey) return;
        e.preventDefault();
        close();
        go({ tour: d.tour as Tour, year: Number(d.year), slam: d.slam! });
      }
    }
  }, { signal });

  // The page behind must not scroll under a finger or a wheel that is over the browser: only its own list
  // and its rail move, and neither hands the movement on when it reaches its end (overscroll-behavior).
  const ownScroll = (e: Event): void => {
    const box = (e.target as HTMLElement).closest?.<HTMLElement>(".tb-body, .tb-rail");
    const moves = box && (box.scrollHeight > box.clientHeight || box.scrollWidth > box.clientWidth);
    if (!moves && e.cancelable) e.preventDefault();
  };
  host.addEventListener("wheel", ownScroll, { passive: false, signal });
  host.addEventListener("touchmove", ownScroll, { passive: false, signal });

  // the rail moved by hand (a scroll does not bubble: it is caught on its way down)
  host.addEventListener("scroll", (e) => {
    if (e.target instanceof HTMLElement && e.target.matches(".tb-rail")) markEdges(e.target);
  }, { capture: true, passive: true, signal });
  // a rail that changes width (a phone turned) holds another number of years: the chosen one is placed again
  window.addEventListener("resize", () => { if (state.browserOpen) placeYear(); }, { signal });

  host.addEventListener("keydown", (e) => {
    if (!state.browserOpen) return;
    const at = document.activeElement as HTMLElement | null;
    if (e.key === "Tab") {
      // Every Tab is walked here, round and round inside the dialog: Safari's own Tab passes links by, and
      // this dialog is made of links.
      e.preventDefault();
      const stops = [...host.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const i = at ? stops.indexOf(at) : -1;
      const next = i < 0 ? (e.shiftKey ? stops.length - 1 : 0) : (i + (e.shiftKey ? stops.length - 1 : 1)) % stops.length;
      stops[next]?.focus();
      return;
    }
    // The rail is a radio group: the arrows step a year, Home and End go to the first and the last.
    if (at?.matches(".tb-year") && state.index) {
      const years = availableYears(state.index, tour).reverse();
      const i = years.indexOf(year);
      const to = { ArrowLeft: i - 1, ArrowUp: i - 1, ArrowRight: i + 1, ArrowDown: i + 1, Home: 0, End: years.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      if (years[to] != null && years[to] !== year) { year = years[to]; render("year"); }
    }
  }, { signal });

  // Before anything else sees the key (capture): Escape is the browser's while it is open, and stops here, or
  // the app's own Escape would go on to put the card away as well.
  window.addEventListener("keydown", (e) => {
    if (!state.browserOpen || e.key !== "Escape" || e.isComposing) return;
    e.preventDefault(); e.stopPropagation();
    close();
  }, { capture: true, signal });

  // Back or Forward brings another page: the browser belongs to the one that was left.
  window.addEventListener("popstate", () => close(false), { signal });

  return { toggle: () => (state.browserOpen ? close() : open()) };
}
