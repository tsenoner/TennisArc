// The app's single mutable state, and the questions every controller asks of it.
import type { ColorDim } from "../color";
import type { SeedSort } from "../derive/standings";
import { applyLivePatch } from "../live";
import type { Match, SlamIndex, Snapshot, Tour } from "../model";
import type { Route } from "../route";
import { statusFor } from "../slams";
import type { Theme } from "../theme";

/** Which draw: one tour's edition of one slam. */
export interface DrawRef { tour: Tour; year: number; slam: string; }

export type Menu = "slam" | "lens";

export interface AppState extends DrawRef { // year 0 = not resolved against the manifest yet
  index: SlamIndex | undefined;
  snapshots: Record<string, Snapshot>;
  livePatch: Record<string, Record<string, Partial<Match>>>; // drawKey → matchId → live overlay
  colorDim: ColorDim;
  seedSort: SeedSort;
  focusId: string | undefined;
  selectedMatchId: string | undefined;
  selectedNodeId: string | undefined;
  detailExpanded: boolean;  // match detail tier (strip's "Details ▾"): in-flow on desktop, bottom sheet on phones
  selectedCountry: string | undefined;
  theme: Theme;
  openMenu: Menu | undefined;
  panelOpen: boolean;
  panelExpanded: boolean;   // mobile bottom sheet: peek (false) vs tall (true)
  pinnedId: string | undefined; // tap/click-pinned player: path stays lit, readout names them
  helpOpen: boolean;        // the Help modal (sourced from docs/HELP.md) — global overlay
  loadFailed: boolean;      // nothing renderable AND the last fetch failed → draw() shows Retry, not a spinner
  refreshing: string | undefined;    // drawKey of the view whose manual refresh is in flight — its chip shows "updating…"
  refreshFailed: string | undefined; // drawKey of the view whose last manual refresh got no data — its chip says so
}

/** The view a URL asks for. The resource stays unresolved (year 0, the loading state) until the
 *  manifest can vouch for it; lens and sort were whitelisted at parse time. */
export function initialState(route: Partial<Route>, theme: Theme): AppState {
  return {
    tour: route.tour ?? "ATP", year: 0, slam: "", index: undefined, snapshots: {}, livePatch: {},
    colorDim: route.view ?? "time", seedSort: route.sub ?? "seed", theme,
    focusId: undefined, selectedMatchId: undefined, selectedNodeId: undefined, detailExpanded: false,
    selectedCountry: undefined, pinnedId: undefined,
    openMenu: undefined, panelOpen: false, panelExpanded: false, helpOpen: false,
    loadFailed: false, refreshing: undefined, refreshFailed: undefined,
  };
}

export const drawKey = ({ tour, year, slam }: DrawRef): string => `${tour}:${year}:${slam}`;

/** The published snapshot of the draw on screen, without the live overlay. */
export const currentSnap = (s: AppState): Snapshot | undefined => s.snapshots[drawKey(s)];

export const isLiveView = (s: AppState): boolean => statusFor(s.index, s) === "live";

/** The draw on screen as it should be SHOWN: the live Flashscore patch overlaid ONLY while this view
 *  is live. livePatch is never cleared, so applying it to a completed slam (or after a refresh / a
 *  later revisit) would let a stale live score win over the authoritative snapshot for the session. */
export function shownSnap(s: AppState): Snapshot | undefined {
  const snap = currentSnap(s);
  return snap && isLiveView(s) ? applyLivePatch(snap, s.livePatch[drawKey(s)]) : snap;
}

/** EVERY dismissal of a selected match routes through here — the detail tier must never
 *  survive its match (a stale detailExpanded would pre-expand the next match's sheet). */
export function closeMatch(s: AppState): void {
  s.selectedMatchId = undefined; s.selectedNodeId = undefined; s.detailExpanded = false;
}
