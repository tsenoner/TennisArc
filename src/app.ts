import type { ColorDim } from "./color";
import { createDataLoop } from "./controllers/data";
import { createHelpOverlay } from "./controllers/help-overlay";
import { createHover } from "./controllers/hover";
import { createSlamMenu } from "./controllers/menus";
import { createNavigation } from "./controllers/navigation";
import { createPointTicker } from "./controllers/points";
import { currentSnap, drawKey, initialState, shownSnap, type Selection } from "./controllers/state";
import { whileVisible } from "./controllers/timers";
import { buildSunburst, matchNodeId, parentId, sectionId } from "./derive/bracket";
import { nationOf } from "./derive/player";
import { msToNextSchedChange } from "./derive/schedule";
import type { SeedSort } from "./derive/standings";
import type { Snapshot, Tour } from "./model";
import { parseRoute } from "./route";
import { pickSlam, slamsForYear } from "./slams";
import { applyTheme, loadTheme, nextTheme, saveTheme } from "./theme";
import { freshnessLabel, REGIONS, renderHeader, renderPlaceholder, renderView, type Region } from "./view";

// The page's fixed skeleton: the wheel is a square of its own, and everything else has a place beside it
// (or below it, on a tall screen). Nothing in here is ever rebuilt, so nothing can move the wheel.
const SHELL =
  `<div data-region="header"></div>` +
  `<main class="stage">` +
  // tabindex -1: where keyboard focus lands when the control that held it has gone; never tab-reachable
  `<div class="sunburst"><div class="chart" data-region="chart" tabindex="-1"></div></div>` +
  `<div class="side"><div class="lens" data-region="lens"></div><div data-region="card"></div>` +
  `<div data-region="list"></div><footer class="status" data-region="foot"></footer></div></main>`;

/** Mount the app. One mutable state, one redraw (draw) after every change to it; controllers own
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

  root.innerHTML = SHELL;
  const hover = createHover(root, signal);
  const help = createHelpOverlay({ root, state, signal, drawHeader });
  const slamMenu = createSlamMenu({ root, state, signal, drawHeader });
  const data = createDataLoop({ state, signal, draw });
  const nav = createNavigation({ state, signal, draw, load: (d) => void data.load(d) });
  const points = createPointTicker({ root, state, signal, onGameEnd: () => void data.loadLive() });

  const focusOn = (selector: string): void => root.querySelector<HTMLElement>(selector)?.focus();

  // ---- painting ----
  const painted: Partial<Record<Region, string>> = {};
  /** Swap one region's HTML in, unless it is what is already there. Focus inside it moves to the same
   *  control in the new markup, so a redraw never drops a keyboard user back to the top of the page. */
  function paint(region: Region, html: string): void {
    if (painted[region] === html) return;
    painted[region] = html;
    const el = root.querySelector<HTMLElement>(`[data-region="${region}"]`)!;
    const held = el !== document.activeElement && el.contains(document.activeElement)
      ? (document.activeElement as HTMLElement) : null;
    const same = held && Object.entries(held.dataset)
      .map(([k, v]) => `[data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${CSS.escape(v ?? "")}"]`).join("");
    el.innerHTML = html;
    if (same) focusOn(`[data-region="${region}"] ${same}`);
  }

  let lastDrawMs = 0;
  function draw(): void {
    if (signal.aborted) return; // a fetch that outlived the app
    const snap = shownSnap(state);
    const view = snap ? renderView(state, snap, Date.now()) : renderPlaceholder(state);
    if (document.title !== view.title) document.title = view.title;
    for (const region of REGIONS) paint(region, view.regions[region]);
    hover.attach(view.card);
    if (snap) {
      lastDrawMs = Date.now();
      points.apply();
    }
    armSchedTimer(snap);
  }

  /** Repaint the top bar alone — all the draw picker needs. */
  function drawHeader(): void { paint("header", renderHeader(state)); }

  /** After picking from the list on a tall screen, bring the wheel (and the card below it) back into view. */
  function showWheel(): void {
    const stage = root.querySelector(".stage")!;
    if (stage.scrollTop > 0) stage.scrollTo({ top: 0, behavior: "smooth" });
  }

  /** Repaint the status chip's text alone. */
  function drawFreshness(): void {
    const label = root.querySelector(".status-refresh .status-label");
    const snap = currentSnap(state);
    if (label && snap) label.textContent = freshnessLabel(state, snap, Date.now());
    delete painted.foot; // edited in place: what was painted no longer describes it
  }
  // The chip is the user's staleness signal, and polling deliberately skips redrawing identical data —
  // so tick it, or "updated 2 min ago" would freeze exactly when the upstream refresh wedges.
  whileVisible(60_000, signal, drawFreshness);

  // Scheduled times are worded against the wall clock ("Today", "Tmrw") and hide once past, so a
  // long-lived tab must redraw when one can next change. Re-armed by every draw, because the instant
  // comes from the CURRENT data: a newly suspended match (or a rewritten resume slot) must retime it.
  // It fires even while hidden: one rebuild a day is free, and keeps the tab honest when next seen.
  let schedTimer = 0;
  function armSchedTimer(snap: Snapshot | undefined): void {
    clearTimeout(schedTimer);
    const ms = snap && msToNextSchedChange(snap, Date.now());
    if (ms != null) schedTimer = window.setTimeout(draw, ms + 1000);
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
    "toggle-menu": () => slamMenu.toggle(),
    "toggle-help": () => help.set(!state.helpOpen),

    tour(el) {
      const tour = el.dataset.tour as Tour;
      if (!state.index) return;
      // keep the edition on screen when the other tour has it
      nav.switchDraw({ tour, ...(pickSlam(state.index, tour, state.year, state.slam) ?? { year: state.year, slam: state.slam }) });
    },
    slam(el) {
      state.slamMenuOpen = false;
      nav.switchDraw({ tour: state.tour, year: state.year, slam: el.dataset.slam! });
    },
    year(el) {
      const year = Number(el.dataset.year);
      if (!year || !state.index) return;
      const held = slamsForYear(state.index, year, state.tour).filter((s) => s.entry);
      const slot = held.find((s) => s.slam === state.slam) ?? held[0];
      // the menu stays open: a year is a step on the way to a slam, not the choice itself
      nav.switchDraw({ tour: state.tour, year, slam: slot?.slam ?? state.slam });
      if (state.slamMenuOpen) {
        // the same stepper again, or (at the last year there is) the current slam
        focusOn(`.dd-pop [aria-label="${el.getAttribute("aria-label")}"]:not([disabled]), .dd-pop [aria-checked="true"]`);
      }
    },

    colordim(el) {
      state.colorDim = el.dataset.dim as ColorDim;
      if (state.colorDim !== "country") state.selectedCountry = undefined;
      nav.lensChanged();
      draw();
    },
    "seed-sort"(el) { // reorders the seed panel AND recolours the wheel
      state.seedSort = el.dataset.sort as SeedSort;
      nav.lensChanged();
      draw();
    },
    country(el) {
      const country = el.dataset.country!;
      state.selectedCountry = state.selectedCountry === country ? undefined : country;
      state.pinnedId = undefined; // one player's lit path would dim the nation just picked
      state.selected = undefined;
      draw();
    },
    theme() {
      state.theme = nextTheme(state.theme);
      applyTheme(state.theme); saveTheme(state.theme);
      draw();
    },

    player(el) { // a name in a list or on a card; pressing the pinned one lets go
      const id = el.dataset.player!;
      state.pinnedId = state.pinnedId === id && !state.selected ? undefined : id;
      state.selected = undefined;
      draw();
      if (state.pinnedId) showWheel();
    },
    "open-match"(el) {
      const matchId = el.dataset.match!;
      select({ matchId, nodeId: matchNodeId(buildSunburst(currentSnap(state)!), matchId) });
      focusOn(".card-close"); // the row left with the player's card
      showWheel();
    },
    "close-card"() {
      closeCard();
      focusOn(".chart"); // the ✕ left with the card
    },

    inspect: (el) => inspectArc(el),
    focus(el) { // data-id is "" on the "Full draw" corner and the card's "Zoom out"
      const held = el === document.activeElement;
      nav.setFocus(el.dataset.id);
      draw();
      // Zooming turns the pressed control into its successor (another section, or the way back out), which
      // paint() can't recognise as the same one: a corner hands focus to its own place on the wheel.
      if (held) focusOn(el.matches(".corner") ? `.corner.${el.classList[1]}` : '.card-actions [data-action="focus"]');
      if (held && document.activeElement === document.body) focusOn(".chart");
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

  /** Put a match on the card. */
  function select(next: Selection): void {
    const before = state.selected?.matchId;
    state.selected = next;
    draw();
    // Don't make the user wait for the next tick to see the current game — but only when this
    // actually changed the match: a re-tap must not force an extra fetch.
    if (next.matchId !== before) void points.tick();
  }

  /** Let go of whatever is picked: the match, the player and their lit path. */
  function closeCard(): void {
    state.selected = undefined;
    state.pinnedId = undefined;
    draw();
  }

  /** Let go of one thing: the card if there is one, else the lit nation. False when nothing was picked. */
  function letGo(): boolean {
    if (state.selected || state.pinnedId) closeCard();
    else if (state.selectedCountry) { state.selectedCountry = undefined; draw(); }
    else return false;
    return true;
  }

  /** A tap on an arc — one grammar on every input and every lens. */
  function inspectArc(el: HTMLElement): void {
    const { id = "", match = "", occupant } = el.dataset;
    if (id && id === state.focusId) {
      // The zoomed section's own arc is the hub: tapping it zooms OUT one level.
      nav.setFocus(parentId(id));
      draw();
    } else if (id && id === state.selected?.nodeId) {
      // Tap-again-to-zoom: re-tapping the selected arc focuses its own section. State-based, not
      // timing-based — no double-tap window to race. Selection and pin survive, so the card stays.
      nav.setFocus(sectionId(buildSunburst(currentSnap(state)!), id));
      draw();
    } else {
      if (state.colorDim === "country") {
        // The Nations lens lights a nation instead of one player's path. A player with no known country
        // selects their "—" row.
        const p = currentSnap(state)?.players[occupant ?? ""];
        if (p) state.selectedCountry = nationOf(p.country);
        state.pinnedId = undefined;
      } else if (occupant) state.pinnedId = occupant;
      select({ matchId: match, nodeId: id });
    }
  }

  root.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    const el = target.closest<HTMLElement>("[data-action]");
    if (!el) {
      // A tap on the chart with no [data-action] target lets go: the gaps between arcs and the empty
      // corners aren't painted, so the event target is the bare <svg>.
      if (target.closest(".chart")) letGo();
      return;
    }
    if (el.hasAttribute("disabled")) return;
    const action = el.dataset.action!;
    const menuBefore = state.slamMenuOpen;
    actions[action]?.(el);
    // Choosing from the open menu closes it: hand focus back to its trigger. (Help manages its own
    // focus — taking it back here would steal it from the dialog.)
    if (menuBefore && !state.slamMenuOpen && action !== "toggle-help") slamMenu.focusTrigger();
  }, { signal });

  // Escape unwinds the most recently opened layer, one per press: Help → menu → card → zoomed section.
  // Zoom is the LAST rung — the corners, the hub and browser Back are its primary exits.
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (state.helpOpen) help.set(false);
    else if (state.slamMenuOpen) slamMenu.dismiss();
    else if (!letGo() && state.focusId) { nav.setFocus(undefined); draw(); }
  }, { signal });

  // ---- startup ----
  async function bootstrap(): Promise<void> { // also Retry, after a mount-time outage
    const index = data.refreshIndex();
    data.prefetch(wanted);
    await index;
    if (signal.aborted) return;
    if (state.index) nav.settle(wanted);
    if (!state.year) { state.loadFailed = true; draw(); return; } // no manifest → Retry state
    await data.firstPaint();
    data.warmOtherTour();
  }
  draw(); // the loading state
  void bootstrap();

  return () => ac.abort();
}
