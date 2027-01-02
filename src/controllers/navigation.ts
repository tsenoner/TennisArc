// URL ⇄ view state. The shareable view is a Route: path = which draw, query = lens + seed sort + what is
// on the card (?match=, ?p=). Two things open OVER a view, and each is a layer of history of its own:
// the zoom (the URL hash, session-only) and the card. Opening a layer pushes ONE entry, changing it
// (another level, another match) replaces that entry, and closing it from the page hands the entry back
// via history.back() — so browser Back / iOS back-swipe closes the newest layer in a single step and
// stays on the site, and the shared view rides along untouched.
import { buildSunburst, matchNodeId, nodeAt } from "../derive/bracket";
import { buildRoute, parseRoute, resolveRoute, type Route } from "../route";
import { currentSnap, drawKey, type AppState, type DrawRef } from "./state";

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
  /** Keep the card and the address in step; draw() calls it first. Opens the match and the player a link
   *  asked for once its draw is here to vouch for them (an id it doesn't know is dropped, and scrubbed
   *  from the address), and afterwards records whatever card the page has opened, changed or closed. */
  syncCard(): void;
  /** The address of what is on screen, to send to someone: the view and its card, without the zoom
   *  (which a fresh visit doesn't restore). */
  shareUrl(): string;
}

export function createNavigation(
  { state, signal, draw, load }: { state: AppState; signal: AbortSignal; draw: () => void; load: (d: DrawRef) => void },
): Navigation {
  // How many of the entries under this one are ours to hand back: one per layer (card, zoom) that was
  // opened HERE. A layer that came with a link has none, so closing it rewrites the address in place.
  // Never more than there are: too few costs a spare Back step, one too many would leave the site.
  let depth = 0;
  let popping = false; // a history.back() of ours has yet to land — its popstate keeps the view
  let owed = 0;        // layers closed meanwhile: one more back() each, issued as the last one lands
  let carded = false;  // the address already accounts for the card on screen
  let asked: Pick<Route, "match" | "player"> | null = null; // what a link wants open, until its draw loads

  // ZOOM deep-link restore is deliberately NOT implemented (zoom is session-only): a pre-existing
  // #focus hash (a reloaded or shared URL) would lie about the unfocused first render — and worse,
  // leave a stale entry whose hash/{f} a later clear()'s history.back() would land on, silently
  // re-entering focus. Scrub it IN PLACE before the first draw; path + query are kept.
  const scrubHash = (): void => history.replaceState(null, "", location.pathname + location.search);
  if (location.hash || history.state) scrubHash();

  const viewUrl = (): string =>
    buildRoute({
      tour: state.tour, year: state.year, slam: state.slam, view: state.colorDim, sub: state.seedSort, time: state.timeMode,
      match: state.selected?.matchId ?? asked?.match, player: state.pinnedId ?? asked?.player,
    }) + (state.focusId ? `#${state.focusId}` : "");
  const here = (): string => location.pathname + location.search + location.hash;
  const hasCard = (): boolean => !!(state.selected || state.pinnedId);

  // What an entry remembers: its zoom, so a later Back lands on an honest entry, and its depth — written
  // only when it isn't what a zoom alone implies (one entry), so a plain zoom entry is still just { f }.
  const entry = (d = depth): { f?: string; d?: number } | null => {
    const f = state.focusId;
    const e = { ...(f ? { f } : {}), ...(d !== (f ? 1 : 0) ? { d } : {}) };
    return Object.keys(e).length ? e : null;
  };
  const rewrite = (d = depth): void => history.replaceState(entry(d), "", viewUrl());

  /** A layer opened over the view: one entry of its own, so Back closes it. */
  const opened = (): void => { depth++; history.pushState(entry(), "", viewUrl()); };
  /** A layer closed from the page. The caller draw()s synchronously, so scrub it from the address NOW —
   *  otherwise the URL still names it for a frame — then hand its entry back. The entry we are about to
   *  back() onto encodes whatever was on screen BEFORE the layer opened (a lens change or another match
   *  picked since only replaced the layer's entry), so flag it: its popstate must keep the current view.
   *  One back() at a time: browsers disagree on what two in a row do. */
  const closed = (): void => {
    const ours = depth > 0; // else it came with the link: nothing of ours to pop
    if (ours) depth--;
    rewrite();
    if (!ours) return;
    if (popping) owed++; else { popping = true; history.back(); }
  };

  // Write the canonical URL for the current view. `push` adds a Back-able entry; otherwise it replaces
  // in place. A no-op when the URL already matches, so a redundant click (re-selecting the active tour)
  // never piles up history. State carries the focus id so a later Back lands on an honest entry.
  const syncUrl = (push: boolean): void => {
    if (!state.year) return; // still the loading state: no resolved view to write yet
    const url = viewUrl();
    if (url === here()) return;
    if (push) history.pushState(entry(), "", url);
    else history.replaceState(entry(), "", url);
  };

  // Leaving the current draw drops every per-draw selection and exits any focus session — state only.
  // The caller pushes the new view URL, so a zoom or card entry we were on simply stays behind in the
  // back-stack (Back returns to it). No history.back() teardown: popping and then pushing a new view
  // would race the async popstate.
  const resetSelection = (): void => {
    state.focusId = undefined; depth = 0;
    asked = null; carded = false;
    state.selected = undefined;
    state.selectedCountry = undefined; state.pinnedId = undefined;
    state.loadFailed = false; // the Retry state is per-view: a switched-to draw starts from the spinner
  };

  // A focus id must name a real node in the CURRENT draw — stale ids (a hash popped after a slam
  // switch, hand-edited URLs) normalize to "no focus" rather than rendering a zoom into a section that
  // doesn't exist. Walked on the snapshot tree, not the DOM: a focused render holds only its subtree.
  const normalizeFocus = (id: string | undefined): string | undefined => {
    const snap = currentSnap(state);
    return id && id !== "r" && snap && nodeAt(buildSunburst(snap), id) ? id : undefined;
  };

  // Browser Back/Forward (and the history.back() issued on closing a layer): the
  // browser has already moved, so RESTORE the whole view from the URL — never push history
  // here (that would duplicate the entry). Every axis is honoured: the path + query give the
  // resource + lens/sort + card, the hash (or {f} state) gives the focus. A view switch reloads the
  // snapshot if it isn't already cached; a focus id that no longer resolves normalizes away
  // and the stale hash is scrubbed so the URL stays honest. iOS back-swipe lands here too.
  window.addEventListener("popstate", (e) => {
    if (!state.index) return;   // nothing to resolve against yet
    state.slamMenuOpen = false; // a Back/Forward navigation dismisses the open menu
    if (popping) {
      // Our own layer-closing history.back(). We stepped out to STAY on the current view, so keep all of
      // it — the layer is already gone from state — and rewrite the landed entry's URL to the current
      // view (it held the lens and the card from before the layer) so the URL stays honest.
      rewrite(depth + owed);
      if (owed) { owed--; history.back(); } else popping = false;
      draw();
      return;
    }
    const { view, sub, time, match, player, ...to } = resolveRoute(parseRoute(location.pathname, location.search), state.index);
    const drawChanged = drawKey(to) !== drawKey(state);
    if (drawChanged) resetSelection();
    Object.assign(state, to, { colorDim: view, seedSort: sub, timeMode: time ?? "total" });
    const landed = e.state as { f?: string; d?: number } | null;
    state.focusId = normalizeFocus(landed?.f ?? location.hash.slice(1));
    depth = landed?.d ?? (state.focusId ? 1 : 0);
    if (!state.focusId && location.hash) history.replaceState(entry(), "", location.pathname + location.search);
    // The card is the entry's too: Back from an open card closes it, Forward reopens it. syncCard (in
    // draw) opens it, as soon as the draw it belongs to is loaded.
    state.selected = undefined; state.pinnedId = undefined;
    asked = { match, player }; carded = false;
    draw();
    if (drawChanged && !currentSnap(state)) load(state);
  }, { signal });

  return {
    settle(want) {
      const { tour, year, slam, match, player } = resolveRoute(want, state.index!);
      Object.assign(state, { tour, year, slam });
      asked = { match, player }; // kept in the address until the draw loads and syncCard can check them
      if (year) history.replaceState(null, "", viewUrl());
    },
    switchDraw({ tour, year, slam }) {
      Object.assign(state, { tour, year, slam });
      resetSelection();
      syncUrl(true);
      draw();
      load(state);
    },
    lensChanged: () => syncUrl(!depth),
    shareUrl: () => location.origin + viewUrl().split("#")[0],
    setFocus(id) {
      const next = normalizeFocus(id);
      const was = state.focusId;
      if (next === was) return;
      state.focusId = next;
      if (!next) closed();
      else if (was) rewrite(); // level change — still one entry
      else opened();           // entering focus
    },
    syncCard() {
      if (asked) {
        const snap = currentSnap(state);
        if (!snap) return; // the link's draw is still loading
        const { match, player } = asked;
        asked = null;
        state.selected = match && snap.matches[match]
          ? { matchId: match, nodeId: matchNodeId(buildSunburst(snap), match) } : undefined;
        state.pinnedId = player && snap.players[player] ? player : undefined;
        carded = hasCard();
        // an id this draw doesn't know leaves the address
        if ((match && !state.selected) || (player && !state.pinnedId)) rewrite();
        return;
      }
      if (!state.year) return; // still the loading state: no resolved view to write yet
      const now = hasCard();
      if (now && !carded) opened();
      else if (carded && !now) closed();
      else if (now && here() !== viewUrl()) rewrite(); // another match or player — still one entry
      carded = now;
    },
  };
}
