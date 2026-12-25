// URL ⇄ view state. The shareable view is a Route: path = which draw, query = lens + seed sort. Zoom is
// a second history axis layered onto it as the URL hash, and is session-only: entering focus pushes ONE
// entry (…#r.0.0), changing level replaces it, clearing pops it via history.back() — so browser Back /
// iOS back-swipe always exits focus in a single step, and the shared view rides along untouched.
import { buildSunburst, nodeAt } from "../derive/bracket";
import { buildRoute, parseRoute, resolveRoute, type Route } from "../route";
import { closeMatch, currentSnap, drawKey, type AppState, type DrawRef } from "./state";

export interface Navigation {
  /** Settle a URL's candidate view against the loaded manifest and canonicalize the URL in place, so
   *  a copy-paste shares exactly what is shown. The lens is left alone: it was seeded at mount and may
   *  have been clicked since. */
  settle(want: Partial<Route>): void;
  /** Leave for another draw: drops every per-draw selection, pushes a Back-able entry and loads it. */
  switchDraw(to: DrawRef): void;
  /** Record a lens or sort change. Back-able when unfocused, but a REPLACE when zoomed, so recolouring
   *  a drilled-in section keeps the single focus entry instead of piling up Back steps. */
  lensChanged(): void;
  /** Zoom to a section; "", "r" and unresolvable ids all mean "no focus". Callers draw() themselves. */
  setFocus(id: string | undefined): void;
}

export function createNavigation(
  { state, signal, draw, load }: { state: AppState; signal: AbortSignal; draw: () => void; load: (d: DrawRef) => void },
): Navigation {
  let ownsEntry = false;   // we pushed the focus entry we're sitting on (cleared on pop/scrub/reset)
  let exitingZoom = false; // the next popstate is our own zoom-clear back() — keep the view, drop focus

  // ZOOM deep-link restore is deliberately NOT implemented (zoom is session-only): a pre-existing
  // #focus hash (a reloaded or shared URL) would lie about the unfocused first render — and worse,
  // leave a stale entry whose hash/{f} a later clear()'s history.back() would land on, silently
  // re-entering focus. Scrub it IN PLACE before the first draw; path + query are kept.
  const scrubHash = (): void => history.replaceState(null, "", location.pathname + location.search);
  if (location.hash || history.state) scrubHash();

  const viewUrl = (): string =>
    buildRoute({ tour: state.tour, year: state.year, slam: state.slam, view: state.colorDim, sub: state.seedSort }) +
    (state.focusId ? `#${state.focusId}` : "");

  // Write the canonical URL for the current view. `push` adds a Back-able entry; otherwise it replaces
  // in place. A no-op when the URL already matches, so a redundant click (re-selecting the active tour)
  // never piles up history. State carries the focus id so a later Back lands on an honest entry.
  const syncUrl = (push: boolean): void => {
    if (!state.year) return; // still the loading state: no resolved view to write yet
    const url = viewUrl();
    if (url === location.pathname + location.search + location.hash) return;
    const entry = state.focusId ? { f: state.focusId } : null;
    if (push) history.pushState(entry, "", url);
    else history.replaceState(entry, "", url);
  };

  // Leaving the current draw drops every per-draw selection and exits any focus session — state only.
  // The caller pushes the new view URL, so a focus entry we were on simply stays behind in the
  // back-stack (Back returns to it). No history.back() teardown: popping and then pushing a new view
  // would race the async popstate.
  const resetSelection = (): void => {
    state.focusId = undefined; ownsEntry = false;
    closeMatch(state);
    state.selectedCountry = undefined; state.pinnedId = undefined;
    state.loadFailed = false; // the Retry state is per-view: a switched-to draw starts from the spinner
  };

  // A focus id must name a real node in the CURRENT draw — stale ids (a hash popped after a slam
  // switch, hand-edited URLs) normalize to "no focus" rather than rendering crumbs for a section that
  // doesn't exist. Walked on the snapshot tree, not the DOM: a focused render holds only its subtree.
  const normalizeFocus = (id: string | undefined): string | undefined => {
    const snap = currentSnap(state);
    return id && id !== "r" && snap && nodeAt(buildSunburst(snap), id) ? id : undefined;
  };

  // Browser Back/Forward (and the history.back() setFocus issues on clearing zoom): the
  // browser has already moved, so RESTORE the whole view from the URL — never write history
  // here (that would duplicate the entry). Both axes are honoured: the path + query give the
  // resource + lens/sort, the hash (or {f} state) gives the focus. A view switch reloads the
  // snapshot if it isn't already cached; a focus id that no longer resolves normalizes away
  // and the stale hash is scrubbed so the URL stays honest. iOS back-swipe lands here too.
  window.addEventListener("popstate", (e) => {
    if (!state.index) return;   // nothing to resolve against yet
    state.openMenu = undefined; // a Back/Forward navigation dismisses any open top-bar dropdown
    if (exitingZoom) {
      // Our own zoom-clear history.back(). We stepped out to STAY on the current view, so keep the
      // lens, sort and draw — only drop focus — and rewrite the landed entry's URL to the current view
      // (it held the pre-zoom lens) so the URL stays honest.
      exitingZoom = false;
      state.focusId = undefined; ownsEntry = false;
      history.replaceState(null, "", viewUrl());
      draw();
      return;
    }
    const { view, sub, ...to } = resolveRoute(parseRoute(location.pathname, location.search), state.index);
    const drawChanged = drawKey(to) !== drawKey(state);
    if (drawChanged) resetSelection();
    Object.assign(state, to, { colorDim: view, seedSort: sub });
    state.focusId = normalizeFocus((e.state as { f?: string } | null)?.f ?? location.hash.slice(1));
    ownsEntry = !!state.focusId;
    if (!state.focusId && location.hash) scrubHash();
    draw();
    if (drawChanged && !currentSnap(state)) load(state);
  }, { signal });

  return {
    settle(want) {
      const { tour, year, slam } = resolveRoute(want, state.index!);
      Object.assign(state, { tour, year, slam });
      if (year) history.replaceState(null, "", viewUrl());
    },
    switchDraw({ tour, year, slam }) {
      Object.assign(state, { tour, year, slam });
      resetSelection();
      syncUrl(true);
      draw();
      load(state);
    },
    lensChanged: () => syncUrl(!state.focusId),
    setFocus(id) {
      const next = normalizeFocus(id);
      if (next === state.focusId) return;
      state.focusId = next;
      if (next) {
        if (ownsEntry) history.replaceState({ f: next }, "", viewUrl()); // level change — still one entry
        else { history.pushState({ f: next }, "", viewUrl()); ownsEntry = true; } // entering focus
      } else if (ownsEntry) {
        // Clearing: the caller draw()s the full draw synchronously, so scrub the hash NOW — otherwise
        // the URL still reads #<focus> for a frame. Then hand our entry back. The pre-zoom entry we're
        // about to back() onto encodes whatever lens it had BEFORE the zoom (a lens change while zoomed
        // only replaced the zoom entry), so flag it: its popstate must keep the current view.
        ownsEntry = false;
        exitingZoom = true;
        scrubHash();
        history.back();
      }
    },
  };
}
