// The app's single mutable state, and the questions every controller asks of it.
import type { ColorDim } from "../color";
import type { SeedSort, TimeMode } from "../derive/standings";
import { applyLivePatch } from "../live";
import type { Match, SlamIndex, Snapshot, Tour } from "../model";
import type { Route } from "../route";
import { statusFor } from "../slams";
import type { Theme } from "../theme";

/** Which draw: one tour's edition of one slam. */
export interface DrawRef { tour: Tour; year: number; slam: string; }

/** The match on the card and the arc it was picked from. */
export interface Selection { matchId: string; nodeId: string; }

export interface AppState extends DrawRef { // year 0 = not resolved against the manifest yet
  index: SlamIndex | undefined;
  snapshots: Record<string, Snapshot>;
  livePatch: Record<string, Record<string, Partial<Match>>>; // drawKey → matchId → live overlay
  colorDim: ColorDim;
  seedSort: SeedSort;
  timeMode: TimeMode;       // the court-time lens: each player's time summed so far, or each match's own
  focusId: string | undefined;
  selected: Selection | undefined;
  selectedCountry: string | undefined;
  qualifyingOpen: boolean;  // the list's qualifying section, folded until asked for
  theme: Theme;
  browserOpen: boolean;     // the tournament browser, opened from the draw's title (controllers/browser.ts)
  pinnedId: string | undefined; // picked player: their path stays lit, and their card shows unless a match has it
  helpOpen: boolean;        // the Help modal (sourced from docs/HELP.md) — global overlay
  loadFailed: boolean;      // nothing renderable AND the last fetch failed → draw() shows Retry, not a spinner
  refreshing: string | undefined;    // drawKey of the view whose manual refresh is in flight — its chip shows "updating…"
  refreshFailed: string | undefined; // drawKey of the view whose last manual refresh got no data — its chip says so
  archived: Set<string>;             // what was last read from the archived copy because the data host didn't answer: ARCHIVED_INDEX, a drawKey
  liveDown: string | undefined;      // drawKey of the live view whose score feed has stopped answering — its chip says so
}

/** The view a URL asks for. The resource stays unresolved (year 0, the loading state) until the
 *  manifest can vouch for it; lens, sort and court-time mode were whitelisted at parse time. */
export function initialState(route: Partial<Route>, theme: Theme): AppState {
  return {
    tour: route.tour ?? "ATP", year: 0, slam: "", index: undefined, snapshots: {}, livePatch: {},
    colorDim: route.view ?? "time", seedSort: route.sub ?? "seed", timeMode: route.time ?? "total", theme,
    focusId: undefined, selected: undefined,
    selectedCountry: undefined, pinnedId: undefined,
    browserOpen: false, helpOpen: false, qualifyingOpen: false,
    loadFailed: false, refreshing: undefined, refreshFailed: undefined,
    archived: new Set(), liveDown: undefined,
  };
}

export const drawKey = ({ tour, year, slam }: DrawRef): string => `${tour}:${year}:${slam}`;

/** The published snapshot of the draw on screen, without the live overlay. */
export const currentSnap = (s: AppState): Snapshot | undefined => s.snapshots[drawKey(s)];

/** The manifest's place in `AppState.archived`, beside the draws'. */
export const ARCHIVED_INDEX = "index";
/** The data host is configured and didn't answer: the list of draws, or the draw on screen, is the copy
 *  that ships with the site. */
export const isArchivedView = (s: AppState): boolean => s.archived.has(ARCHIVED_INDEX) || s.archived.has(drawKey(s));

export const isLiveView = (s: AppState): boolean => statusFor(s.index, s) === "live";

export const isFinishedView = (s: AppState): boolean => statusFor(s.index, s) === "complete";

/** The draw on screen as it should be SHOWN: the live Flashscore patch overlaid ONLY while this view
 *  is live. livePatch is never cleared, so applying it to a completed slam (or after a refresh / a
 *  later revisit) would let a stale live score win over the authoritative snapshot for the session. */
export function shownSnap(s: AppState): Snapshot | undefined {
  const snap = currentSnap(s);
  if (!snap || !isLiveView(s)) return snap;
  // Overlaid once per snapshot and patch, not once per redraw: both are replaced whole, never changed in
  // place (controllers/data.ts), so the same pair is the same draw, and whoever asks whether the data
  // changed since the last draw (controllers/keys.ts) can tell by comparing the two.
  const patch = s.livePatch[drawKey(s)];
  let made = overlaid.get(snap);
  if (!made || made.patch !== patch) overlaid.set(snap, made = { patch, shown: applyLivePatch(snap, patch) });
  return made.shown;
}
/** The last overlay of each snapshot, let go of with the snapshot itself. */
const overlaid = new WeakMap<Snapshot, { patch: AppState["livePatch"][string] | undefined; shown: Snapshot }>();

/** One match of it, as shown: the same gate and the same overlay. */
export const shownMatch = (s: AppState, id: string): Match | undefined => shownSnap(s)?.matches[id];
