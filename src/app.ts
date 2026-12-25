import type { ColorDim } from "./color";
import { createDataLoop } from "./controllers/data";
import { createHelpOverlay } from "./controllers/help-overlay";
import { createHover } from "./controllers/hover";
import { createMenus } from "./controllers/menus";
import { createNavigation } from "./controllers/navigation";
import { createPointTicker } from "./controllers/points";
import { closeMatch, currentSnap, drawKey, initialState, shownSnap, type Menu } from "./controllers/state";
import { whileVisible } from "./controllers/timers";
import { parentId } from "./derive/bracket";
import { nationOf } from "./derive/player";
import { msToNextSchedChange } from "./derive/schedule";
import type { SeedSort } from "./derive/standings";
import type { Tour } from "./model";
import { parseRoute } from "./route";
import { pickSlam, slamsForYear } from "./slams";
import { applyTheme, loadTheme, nextTheme, saveTheme } from "./theme";
import { freshnessLabel, renderHeader, renderPlaceholder, renderView } from "./view";

/** Mount the app. One mutable state, one full redraw (draw) after every change to it; controllers own
 *  the concerns that need their own listeners, timers or history. Returns a dispose function. */
export function createApp(root: HTMLElement): () => void {
  // Every listener and timer below lives until this aborts, so dispose is one call and nothing leaks
  // when the app is unmounted (e.g. across test mounts).
  const ac = new AbortController();
  const { signal } = ac;
  const theme = loadTheme();
  applyTheme(theme);
  // Seed the view from the URL so a shared/reloaded link reopens the same view.
  const wanted = parseRoute(location.pathname, location.search);
  const state = initialState(wanted, theme);

  const hover = createHover(root, signal);
  const help = createHelpOverlay({ root, state, signal, drawHeader });
  const menus = createMenus({ root, state, signal, draw, drawHeader });
  const data = createDataLoop({ state, signal, draw });
  const nav = createNavigation({ state, signal, draw, load: (d) => void data.load(d) });
  const points = createPointTicker({ root, state, signal, onGameEnd: () => void data.loadLive() });

  const focusOn = (selector: string): void => root.querySelector<HTMLElement>(selector)?.focus();

  let lastDrawMs = 0;
  function draw(): void {
    if (signal.aborted) return; // a fetch that outlived the app
    if (!state.panelOpen) state.panelExpanded = false; // invariant: a closed drawer always reopens at peek
    const snap = shownSnap(state);
    const view = snap && renderView(state, snap, Date.now());
    const title = view?.title ?? "TennisArc"; // don't keep naming a tournament the screen no longer shows
    if (document.title !== title) document.title = title;
    root.innerHTML = view?.html ?? renderPlaceholder(state);
    hover.attach(view?.card ?? null);
    if (view) {
      lastDrawMs = Date.now();
      points.apply();
    }
    armSchedTimer();
  }

  /** Repaint the top bar alone — all a dropdown needs; the wheel, panel scroll and hover stay put. */
  function drawHeader(): void {
    const header = root.querySelector("header.controls");
    if (header) header.outerHTML = renderHeader(state);
  }

  /** Repaint the status chip's text alone. */
  function drawFreshness(): void {
    const label = root.querySelector(".status-refresh .status-label");
    const snap = currentSnap(state);
    if (label && snap) label.textContent = freshnessLabel(state, snap, Date.now());
  }
  // The chip is the user's staleness signal, and polling deliberately skips redrawing identical data —
  // so tick it, or "updated 2 min ago" would freeze exactly when the upstream refresh wedges.
  whileVisible(60_000, signal, drawFreshness);

  // Scheduled times are worded against the wall clock ("Today", "Tmrw") and hide once past, so a
  // long-lived tab must redraw when one can next change. Re-armed by every draw, because the instant
  // comes from the CURRENT data: a newly suspended match (or a rewritten resume slot) must retime it.
  // It fires even while hidden: one rebuild a day is free, and keeps the tab honest when next seen.
  let schedTimer = 0;
  function armSchedTimer(): void {
    clearTimeout(schedTimer);
    schedTimer = window.setTimeout(draw, msToNextSchedChange(currentSnap(state), state.slam, Date.now()) + 1000);
  }
  signal.addEventListener("abort", () => clearTimeout(schedTimer));

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    void data.catchUp().then(points.tick);
    // Debounced: a quick tab flip must not wipe scroll/selection/focus over a display that only moves
    // in minutes.
    if (Date.now() - lastDrawMs > 60_000) draw();
  }, { signal });

  // ---- actions ----
  // One handler per data-action. Each owns its redraw; the ones that destroy the pressed control's
  // element also put keyboard focus back somewhere sensible.
  const actions: Record<string, (el: HTMLElement) => void> = {
    "toggle-menu": (el) => menus.toggle(el.dataset.menu as Menu),
    "toggle-help": () => help.set(!state.helpOpen),

    tour(el) {
      const tour = el.dataset.tour as Tour;
      if (!state.index) return;
      // keep the edition on screen when the other tour has it
      nav.switchDraw({ tour, ...(pickSlam(state.index, tour, state.year, state.slam) ?? { year: state.year, slam: state.slam }) });
    },
    slam(el) {
      state.openMenu = undefined;
      nav.switchDraw({ tour: state.tour, year: state.year, slam: el.dataset.slam! });
    },
    year(el) {
      const year = Number(el.dataset.year);
      if (!year || !state.index) return;
      const held = slamsForYear(state.index, year, state.tour).filter((s) => s.entry);
      const slot = held.find((s) => s.slam === state.slam) ?? held[0];
      state.openMenu = undefined;
      nav.switchDraw({ tour: state.tour, year, slam: slot?.slam ?? state.slam });
    },

    colordim(el) {
      state.colorDim = el.dataset.dim as ColorDim;
      state.openMenu = undefined;
      if (state.colorDim !== "country") state.selectedCountry = undefined;
      closeMatch(state);
      nav.lensChanged();
      draw();
    },
    "seed-sort"(el) { // reorders the seed panel AND recolours the wheel
      state.seedSort = el.dataset.sort as SeedSort;
      nav.lensChanged();
      draw();
    },
    country(el) { toggleCountry(el.dataset.country!); draw(); },
    theme() {
      state.theme = nextTheme(state.theme);
      applyTheme(state.theme); saveTheme(state.theme);
      draw();
    },

    panel() { state.panelOpen = !state.panelOpen; draw(); },
    "panel-expand"() { state.panelExpanded = !state.panelExpanded; draw(); },

    inspect: (el) => inspectArc(el),
    focus(el) { // data-id is "" on the "‹ Full draw" chip and the strip's "Reset zoom"
      nav.setFocus(el.dataset.id);
      draw();
    },
    "detail-expand": () => toggleDetail(),
    "close-detail"() {
      closeMatch(state);
      draw();
      focusOn(".chart"); // the ✕ left with the strip
    },

    retry() {
      state.loadFailed = false;
      draw(); // back to the spinner while we refetch
      void (state.year ? data.refresh() : bootstrap()).then(() => {
        // failed again: the swap destroyed the button mid-press, so don't strand focus on <body>
        if (state.loadFailed && document.activeElement === document.body) focusOn(".load-error .retry");
      });
    },
    refresh() {
      const key = drawKey(state);
      if (state.refreshing === key) return;
      state.refreshing = key;
      drawFreshness(); // show "updating…" immediately
      void data.refresh().then((ok) => {
        if (state.refreshing !== key) return; // superseded — a newer refresh owns the chip now
        state.refreshing = undefined;
        if (!ok) state.refreshFailed = key;   // an explicit refresh must not fail silently — the chip says so
        if (drawKey(state) !== key) return;   // never repaint a view this didn't refresh
        const hadFocus = document.activeElement === document.body ||
          !!document.activeElement?.classList.contains("status-refresh");
        draw(); // restore the label ("updated …" / "update failed")
        if (hadFocus) focusOn(".status-refresh");
      });
    },
  };

  function toggleCountry(country: string): void {
    state.selectedCountry = state.selectedCountry === country ? undefined : country;
  }

  function toggleDetail(): void {
    state.detailExpanded = !state.detailExpanded;
    draw();
    if (!state.detailExpanded) { focusOn('.match-strip [data-action="detail-expand"]'); return; }
    // Into the just-opened tier — its ✕ when actually visible (the phone sheet; offsetParent is null
    // under display:none), else the region itself (desktop hides .sheet-bar, and a focus() on a
    // hidden ✕ silently no-ops to <body>).
    const close = root.querySelector<HTMLElement>(".mi-detail .sheet-close");
    if (close?.offsetParent) close.focus(); else focusOn(".mi-detail");
  }

  /** A tap on an arc — one grammar on every input. */
  function inspectArc(el: HTMLElement): void {
    const { id, match, occupant } = el.dataset;
    const before = state.selectedMatchId;
    if (id && id === state.focusId) {
      // The focused section's own arc is the hub: tapping it zooms OUT one level. Checked before any
      // lens semantics — while focused, the hub is navigation chrome on every lens.
      nav.setFocus(parentId(id));
    } else if (state.colorDim === "country") {
      // On the Country lens an arc tap selects that player's nation (no arc pin here) — touch users
      // still pin a single player's path by tapping their row in the expanded nation list. A player
      // with no known country toggles their "—" row.
      const p = currentSnap(state)?.players[occupant ?? ""];
      if (p) toggleCountry(nationOf(p.country));
    } else if (id && id === state.selectedNodeId) {
      // Tap-again-to-zoom: re-tapping the selected arc focuses its own section — itself, or a leaf's
      // parent match. State-based, not timing-based — no double-tap window to race. Selection and pin
      // survive, so the strip stays open and flips to "Reset zoom". (The DOM holds the full laid-out
      // subtree, so probing for a child arc is exact.)
      nav.setFocus(root.querySelector(`.sunburst path.arc[data-id^="${id}."]`) ? id : parentId(id));
    } else {
      // Pin the player AND open the match strip. The strip never covers the wheel, so touch needs no
      // pin-first second-tap dance — unpin via chart-background tap or Esc (the centre hub is the
      // final's own arc, so tapping it inspects the final).
      if (occupant) state.pinnedId = occupant;
      if (before !== match) state.detailExpanded = false; // a new match starts collapsed
      state.selectedMatchId = match;
      state.selectedNodeId = id;
    }
    draw();
    // Don't make the user wait for the next tick to see the current game — but only when this tap
    // actually changed the selection: zoom taps and re-taps must not force an extra fetch.
    if (state.selectedMatchId !== before) void points.tick();
  }

  root.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    const el = target.closest<HTMLElement>("[data-action]");
    // A panel row (seed / leaderboard / country player) pins that player's path — the only
    // path-highlight trigger that works on touch, and a sticky one on desktop. Tap again to unpin.
    // A [data-action] DESCENDANT of the row takes precedence over pinning.
    const row = target.closest<HTMLElement>("[data-hl-path]");
    if (row?.dataset.occupant && !(el && el !== row && row.contains(el))) {
      state.pinnedId = state.pinnedId === row.dataset.occupant ? undefined : row.dataset.occupant;
      if (state.pinnedId) state.panelExpanded = false; // drop the sheet to peek so the lit path is visible
      draw();
      return;
    }
    if (!el) {
      // A tap on the chart with no [data-action] target releases a pinned path: the inter-arc
      // gaps and the empty circle-in-square corners aren't painted, so the event target is the
      // bare <svg>. Scoped to .chart (not .sunburst) so dead space in the match strip never unpins.
      if (state.pinnedId && target.closest(".chart")) { state.pinnedId = undefined; draw(); }
      return;
    }
    if (el.hasAttribute("disabled")) return;
    const action = el.dataset.action!;
    const menuBefore = state.openMenu;
    actions[action]?.(el);
    // Choosing an item from an open dropdown closes it: hand focus back to its trigger. (Help manages
    // its own focus — taking it back here would steal it from the dialog.)
    if (menuBefore && !state.openMenu && action !== "toggle-help") menus.focusTrigger(menuBefore);
  }, { signal });

  // Escape unwinds the most recently opened layer, one per press: Help modal → dropdown →
  // match detail tier → match strip → lens drawer → pinned path → focused section. Focus stays
  // the LAST rung — crumbs, the hub and browser Back are its primary exits.
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (state.helpOpen) help.set(false);
    else if (state.openMenu) menus.dismiss();
    else if (state.detailExpanded) toggleDetail();
    else if (state.selectedMatchId) { closeMatch(state); draw(); }
    else if (state.panelOpen) { state.panelOpen = false; draw(); }
    else if (state.pinnedId) { state.pinnedId = undefined; draw(); }
    else if (state.focusId) { nav.setFocus(undefined); draw(); }
  }, { signal });

  // ---- startup ----
  async function bootstrap(): Promise<void> { // also Retry, after a mount-time outage
    const index = data.refreshIndex();
    data.prefetch(wanted);
    await index;
    if (state.index) nav.settle(wanted);
    if (!state.year) { state.loadFailed = true; draw(); return; } // no manifest → Retry state
    await data.firstPaint();
    data.warmOtherTour();
  }
  draw(); // the loading state
  void bootstrap();

  return () => ac.abort();
}
