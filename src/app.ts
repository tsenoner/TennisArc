import type { ColorDim } from "./color";
import { createDataLoop } from "./controllers/data";
import { createHelpOverlay } from "./controllers/help-overlay";
import { createHover } from "./controllers/hover";
import { createKeys } from "./controllers/keys";
import { createSlamMenu } from "./controllers/menus";
import { createNavigation } from "./controllers/navigation";
import { createPointTicker } from "./controllers/points";
import { createSearch } from "./controllers/search";
import { createShare } from "./controllers/share";
import { ARCHIVED_INDEX, currentSnap, drawKey, initialState, shownSnap, type Selection } from "./controllers/state";
import { whileVisible } from "./controllers/timers";
import { ancestorId, matchNodeId, nodeAt, opensBye, parentId, sectionOf } from "./derive/bracket";
import { nationOf } from "./derive/player";
import { msToNextSchedChange } from "./derive/schedule";
import type { SeedSort, TimeMode } from "./derive/standings";
import type { Snapshot, Tour } from "./model";
import { parseRoute } from "./route";
import { pickSlam, slamsForYear, statusFor } from "./slams";
import { applyTheme, loadTheme, nextTheme, saveTheme } from "./theme";
import type { CardModel } from "./render/readout";
import { drawnIn, latestMatch } from "./render/search";
import { REGIONS, renderFooter, renderHeader, renderPlaceholder, renderView, type Region } from "./view";

// The page's fixed skeleton: the wheel is a square of its own, and everything else has a place beside it
// (or below it, on a tall screen). Nothing in here is ever rebuilt, so nothing can move the wheel.
const SHELL =
  `<div data-region="header"></div>` +
  `<main class="stage">` +
  // tabindex -1: where keyboard focus lands when the control that held it has gone. Once a draw is in it,
  // controllers/keys.ts makes the wheel a tab stop of its own (tabindex 0, a role and a name).
  `<div class="sunburst"><div class="chart" data-region="chart" tabindex="-1"></div></div>` +
  `<div class="side"><div class="lens" data-region="lens"></div><div data-region="card"></div>` +
  `<div data-region="list"></div><footer class="status" data-region="foot"></footer></div></main>`;

/** Where focus goes when the control that held it is gone or can't be pressed any more; failing that, the wheel. */
const LANDING: Partial<Record<Region, string[]>> = { header: [".dd-pop .slam.active", ".slam.active"], card: [".card-close"] };

/** What makes a control the same one after a redraw: its data-key where pressing it changes what it does (a
 *  year step, a corner), else everything it is wired to. "" when nothing does. */
const identity = (el: HTMLElement): string =>
  (el.dataset.key ? [el.getAttributeNode("data-key")!] : [...el.attributes].filter((a) => /^(data-|href$)/.test(a.name)))
    .map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join("");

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
  const keys = createKeys(root, signal);
  const help = createHelpOverlay({ root, state, signal, drawHeader });
  const slamMenu = createSlamMenu({ root, state, signal, drawHeader });
  const search = createSearch({ root, state, signal, drawHeader, show: showPlayer });
  const data = createDataLoop({ state, signal, draw });
  const nav = createNavigation({ state, signal, draw, load: (d) => void data.load(d) });
  const points = createPointTicker({ root, state, signal, onGameEnd: () => void data.loadLive() });
  const share = createShare(signal);

  // Never scrolling: a score that arrives while someone reads further down must not pull the page back up.
  const focusQuietly = (el: HTMLElement | null): void => el?.focus({ preventScroll: true });
  const focusOn = (selector: string): void => focusQuietly(root.querySelector(selector));

  // The wheel is drawn in real pixels, so it has to know its size: 11 then means 11 on every screen.
  const chart = root.querySelector<HTMLElement>(".chart")!;
  let wheelPx = chart.clientWidth || 700; // 700 where nothing is laid out (tests)
  if ("ResizeObserver" in window) {
    // A drag of the window's edge or a turn of the phone changes the size dozens of times: the wheel scales
    // with its box meanwhile, and is drawn afresh once, when the size has settled.
    let settle = 0;
    const sized = new ResizeObserver(() => {
      clearTimeout(settle);
      settle = window.setTimeout(() => {
        const px = chart.clientWidth;
        if (px && px !== wheelPx) { wheelPx = px; draw(); }
      }, 120);
    });
    sized.observe(chart);
    signal.addEventListener("abort", () => { clearTimeout(settle); sized.disconnect(); });
  }

  // ---- painting ----
  const painted: Partial<Record<Region, string>> = {};
  /** Swap one region's HTML in, unless it is what is already there. Focus inside it moves to the same
   *  control in the new markup, or to the nearest sensible place, so no redraw and no press ever drops a
   *  keyboard user back to the top of the page. */
  function paint(region: Region, html: string): void {
    if (painted[region] === html) return;
    painted[region] = html;
    const el = root.querySelector<HTMLElement>(`[data-region="${region}"]`)!;
    const held = el !== document.activeElement && el.contains(document.activeElement)
      ? identity(document.activeElement as HTMLElement) : null;
    el.innerHTML = html;
    if (held === null) return;
    // Tried one by one: a disabled control, or the header's twin for the other screen width, won't take it.
    const next = [held, ...(LANDING[region] ?? [])].flatMap((sel) => (sel ? [...el.querySelectorAll<HTMLElement>(sel)] : []));
    if (!next.some((n) => { focusQuietly(n); return n === document.activeElement; })) focusOn(".chart");
  }

  let lastDrawMs = 0;
  let shown: CardModel | null = null; // what the wheel on screen was drawn from
  function draw(): void {
    if (signal.aborted) return; // a fetch that outlived the app
    nav.syncCard(); // the card a link asked for, then the link for the card on screen
    const snap = shownSnap(state);
    const view = snap ? renderView(state, snap, Date.now(), wheelPx) : renderPlaceholder(state);
    if (document.title !== view.title) document.title = view.title;
    for (const region of REGIONS) paint(region, view.regions[region]);
    shown = view.card;
    hover.attach(shown);
    keys.attach(shown);
    if (snap) {
      lastDrawMs = Date.now();
      points.apply();
    }
    armSchedTimer(snap);
  }

  /** Repaint the top bar alone — all the draw picker needs. */
  function drawHeader(): void { paint("header", renderHeader(state)); }

  /** After picking from the list on a tall screen, bring the wheel (and the card below it) back into view.
   *  What scrolls there is the stage, or the page itself in a window too small to lock (stage.css). */
  function showWheel(): void {
    for (const el of [root.querySelector(".stage")!, document.documentElement])
      if (el.scrollTop > 0) el.scrollTo({ top: 0, behavior: "smooth" });
  }

  /** Repaint the status chip alone. */
  function drawFreshness(): void {
    const snap = currentSnap(state);
    if (snap) paint("foot", renderFooter(state, snap, Date.now()));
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
  // One handler per data-action. Each owns its redraw.
  const actions: Record<string, (el: HTMLElement) => void> = {
    "toggle-menu": () => slamMenu.toggle(),
    "toggle-help": () => help.set(!state.helpOpen),
    "find-player": () => search.open(),

    tour(el) {
      const tour = el.dataset.tour as Tour;
      if (!state.index) return;
      // keep the edition on screen when the other tour has it
      nav.switchDraw({ tour, ...(pickSlam(state.index, tour, state.year, state.slam) ?? { year: state.year, slam: state.slam }) });
    },
    slam(el) {
      slamMenu.dismiss();
      nav.switchDraw({ tour: state.tour, year: state.year, slam: el.dataset.slam! });
    },
    year(el) {
      const year = Number(el.dataset.year);
      if (!year || !state.index) return;
      const held = slamsForYear(state.index, year, state.tour).filter((s) => s.entry);
      const slot = held.find((s) => s.slam === state.slam) ?? held[0];
      // the menu stays open: a year is a step on the way to a slam, not the choice itself
      nav.switchDraw({ tour: state.tour, year, slam: slot?.slam ?? state.slam });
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
    "time-mode"(el) { // swaps the list under the lens AND recolours the wheel
      state.timeMode = el.dataset.mode as TimeMode;
      nav.lensChanged();
      draw();
    },
    country(el) {
      const country = el.dataset.country!;
      state.selectedCountry = state.selectedCountry === country ? undefined : country;
      closeCard(); // one player's lit path would dim the nation just picked
    },
    "toggle-qualifying"() {
      state.qualifyingOpen = !state.qualifyingOpen;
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
      select({ matchId, nodeId: matchNodeId(shown!.tree, matchId) });
      if (!el.isConnected) focusOn(".card-close"); // a row the card took the place of: the card has the focus now
      showWheel();
    },
    "close-card": () => closeCard(),
    share: (el) => share(el, { title: document.title, url: nav.shareUrl() }),

    inspect: (el) => inspectArc(el),
    focus(el) { // data-id is "" on the "Full draw" corner
      nav.setFocus(el.dataset.id);
      draw();
    },
    retry() {
      state.loadFailed = false;
      draw(); // back to the spinner while we refetch
      void (state.year ? data.refresh() : bootstrap()).then(() => {
        // failed again: back from the wheel, where the spinner left it, to the button
        if (state.loadFailed && document.activeElement?.matches(".chart")) focusOn(".retry");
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
        draw(); // restore the label ("updated …" / "update failed")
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

  /** A player found by name: light their path and put the latest match they have on the card, as a press
   *  on a row of their road would. Someone with no match yet is only pinned. */
  function showPlayer(id: string): void {
    if (!shown?.snap.players[id]) return; // the draw changed under the search
    const zoomed = state.focusId && nodeAt(shown.tree, state.focusId);
    if (zoomed && !drawnIn(zoomed, id)) nav.setFocus(undefined); // zoomed in on a part they aren't in
    state.pinnedId = id;
    const matchId = latestMatch(shown.snap, id)?.id;
    if (matchId) select({ matchId, nodeId: matchNodeId(shown.tree, matchId) });
    else { state.selected = undefined; draw(); }
    showWheel();
    focusOn(".card-close"); // on to what was found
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
      return;
    }
    const tick = el.classList.contains("tick");
    if (!tick && id && id === state.selected?.nodeId && match === state.selected.matchId) {
      // Tap-again-to-zoom: re-tapping the selected arc goes to its match's part of the draw. State-based,
      // not timing-based — no double-tap window to race. Selection and pin survive, so the card stays.
      // The final's part is the whole draw: nothing to go to.
      const section = sectionOf(shown!.snap, shown!.tree, match);
      if (section !== shown!.tree.id) { nav.setFocus(section); draw(); }
      return;
    }
    if (tick) {
      // Too thin to tell from its neighbours, let alone to hit the right one: go two rounds closer, with
      // this player's path lit and their card open (one nobody has won yet has no player: it only goes
      // closer). The arc that opens a match is one tap away there.
      // The zoom goes into history before the card does, so Back closes them in turn, one step each.
      state.selected = undefined; state.pinnedId = undefined;
      nav.setFocus(ancestorId(id, (nodeAt(shown!.tree, state.focusId ?? "")?.depth ?? 0) + 2));
    }
    // A bye is no match: its empty line (data-bye) and the arc of the player it lets through both pick the
    // player, and no card of a match opens.
    const bye = !tick && !!shown && opensBye(shown.snap, { opens: match });
    // An arc nobody has won yet is drawn for the ratings' favourite, and a guess is nobody to pick, on any
    // lens: the card opens on the match, and neither a path nor a nation lights as if its player were there.
    const picked = el.dataset.bye || (nodeAt(shown!.tree, id)?.projected ? undefined : occupant || undefined);
    if (state.colorDim === "country") {
      // The Nations lens lights a nation instead of one player's path. A player with no known country
      // selects their "—" row.
      const p = shown?.snap.players[picked ?? ""];
      if (p) state.selectedCountry = nationOf(p.country);
      state.pinnedId = undefined;
    } else state.pinnedId = picked;
    if (bye) state.selected = undefined;
    if (tick || bye) draw();
    else select({ matchId: match, nodeId: id });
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
    // Safari doesn't focus a button it is told to press, and paint() hands on the focus of whatever was
    if (el.matches("button")) focusQuietly(el);
    actions[el.dataset.action!]?.(el);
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
    // A link to a draw the archived manifest has never heard of is not a link to the default draw: the
    // data host is down, so the address stays as it is and the page says so, with a way to try again.
    const { tour, year, slam } = wanted;
    const unknownToArchive = tour && year && slam && state.archived.has(ARCHIVED_INDEX) &&
      !statusFor(state.index, { tour, year, slam });
    if (state.index && !unknownToArchive) nav.settle(wanted);
    if (!state.year) { state.loadFailed = true; draw(); return; } // no manifest, or not this draw → Retry state
    await data.firstPaint();
    data.warmOtherTour();
  }
  draw(); // the loading state
  void bootstrap();

  return () => ac.abort();
}
