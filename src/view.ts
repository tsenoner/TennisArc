// One draw, start to finish: app state + snapshot → the HTML of each page region, plus what the hover layer
// needs to name people on the wheel. Pure — createApp swaps the results in and owns every side effect.
import { colorScale } from "./color";
import { drawKey, isFinishedView, type AppState, type Selection } from "./controllers/state";
import {
  buildSunburst, labelAnchors, nodeAt, parentId, quarterOwners, roundAbbrev, sectionId, sectionName, siblingId, type SunNode,
} from "./derive/bracket";
import { matchInsight } from "./derive/insight";
import { surname, surnameOf } from "./derive/player";
import { formatScheduledArc, scheduledInfo, type ArcSched } from "./derive/schedule";
import {
  countryBreakdown, eliminatedSet, seedProgress, timeLeaderboard, timeOnCourt, type PlayerTime,
} from "./derive/standings";
import { sofascoreMatchUrl } from "./deeplink";
import { flagAssetUrl } from "./flags";
import { layout, type LayoutArc } from "./layout";
import type { Match, Snapshot } from "./model";
import { renderControls, renderLegend, renderLensBar } from "./render/controls";
import { icon, NEW_TAB } from "./render/html";
import { renderMatchCard } from "./render/match";
import { renderCountryPanel, renderLeaderboard, renderSeedPanel } from "./render/panels";
import { renderQuarterCorners, renderZoomCorners } from "./render/quarters";
import { renderCenterId, renderCenterSection, renderPlayerCard, type CardModel } from "./render/readout";
import { renderSunburst, type RingLabel, type SunburstLabels } from "./render/sunburst";

const SIZE = 700;

/** The page's regions. Each is swapped only when its own HTML changed, so a live score reaching the wheel
 *  leaves the list's scroll position, focus and hover alone. */
export const REGIONS = ["header", "chart", "lens", "card", "list", "foot"] as const;
export type Region = (typeof REGIONS)[number];
export interface View { title: string; regions: Record<Region, string>; card: CardModel | null; }

/** The page for a loaded draw. `nowMs` is THE wall-clock reference for every time-dependent label on it
 *  (never generatedAt — a wedged refresh must not make stale data claim "Today"), so the card and the
 *  on-arc tags always agree. */
export function renderView(state: AppState, snap: Snapshot, nowMs: number): View {
  const nowSec = Math.floor(nowMs / 1000);
  const time = timeOnCourt(snap);
  const tree = buildSunburst(snap);
  const arcs = layout(tree, SIZE / 2 - 8, state.focusId);
  const color = colorScale(state.colorDim, snap, state.selectedCountry, state.seedSort, state.theme);
  const match = (state.selected && snap.matches[state.selected.matchId]) || null;
  const focus = state.focusId ? nodeAt(tree, state.focusId) : undefined;
  const pinned = state.pinnedId && snap.players[state.pinnedId] ? state.pinnedId : null;
  const wheel = renderSunburst(arcs, color, SIZE, {
    labels: wheelLabels(state, snap, tree, nowSec),
    rings: ringLabels(arcs, snap),
    eliminated: eliminatedSet(snap),
  });
  return {
    title: pageTitle(snap, match, pinned),
    regions: {
      header: renderHeader(state),
      chart: wheel + centrePill(state, snap, tree, focus) + corners(state, snap, tree),
      lens: renderLensBar(state.colorDim),
      card: match ? matchCard(state.selected!, state.focusId, snap, tree, match, nowSec)
        : pinned ? renderPlayerCard(snap, pinned, time.get(pinned), nowSec) : "",
      list: renderLegend(state.colorDim, state.seedSort, arcs.some(color.pending)) + lensList(state, snap, time, pinned),
      foot: renderFooter(state, snap, nowMs),
    },
    card: { snap, tree, nowSec, pinned, match, selectedArc: match ? state.selected!.nodeId : null },
  };
}

/** The tab's name, and a shared link's: what is on the card (the match, else the picked player), then the
 *  draw — "Zverev v Khachanov, semifinal, US Open 2026 — TennisArc". */
function pageTitle(snap: Snapshot, match: Match | null, pinned: string | null): string {
  const draw = `${snap.tournament.name} ${snap.tournament.year} — TennisArc`;
  if (!match) return pinned ? `${snap.players[pinned].name}, ${draw}` : draw;
  const round = snap.rounds[match.roundIndex]?.name ?? "";
  const [a, b] = [surnameOf(snap, match.p1), surnameOf(snap, match.p2)];
  const who = a && b ? `${a} v ${b}` : a || b ? `${a || b} v to be decided` : "";
  return [who, who ? round.toLowerCase() : round, draw].filter(Boolean).join(", ");
}

/** The page while there is no draw to show: still loading, or failed with a way to retry. */
export const renderPlaceholder = (state: AppState): View => ({
  title: "TennisArc", // don't keep naming a tournament the screen no longer shows
  regions: {
    header: renderHeader(state),
    chart: state.loadFailed
      ? `<div class="loading load-error"><p>The draw didn’t load. Check your connection, then try again.</p>` +
        `<button class="btn retry" data-action="retry">Try again</button></div>`
      : `<div class="loading" role="status">Loading the ${state.tour} draw</div>`,
    lens: renderLensBar(state.colorDim), card: "", list: "", foot: "",
  },
  card: null,
});

export const renderHeader = (state: AppState): string => renderControls({
  tour: state.tour, theme: state.theme,
  index: state.index, year: state.year || undefined, slam: state.slam || undefined,
  slamOpen: state.slamMenuOpen, helpOpen: state.helpOpen,
});

/** The status chip's copy: manual-refresh state wins over the data's age. */
function freshnessLabel(state: AppState, snap: Snapshot, nowMs: number): string {
  const key = drawKey(state);
  if (state.refreshing === key) return "updating…";
  if (state.refreshFailed === key) return "update failed";
  const ageMin = Math.round((nowMs - Date.parse(snap.generatedAt)) / 60000);
  if (!Number.isFinite(ageMin) || ageMin < 0) return "refresh"; // no usable timestamp: just offer the action
  if (ageMin < 1) return "updated just now";
  if (ageMin < 60) return `updated ${ageMin} min ago`;
  const hours = Math.round(ageMin / 60);
  return hours < 48 ? `updated ${hours}h ago` : `updated ${Math.round(hours / 24)} days ago`;
}

/** How fresh the scores are, and where they come from. A finished draw no longer changes, so its age would
 *  only look like a fault: the chip returns for one only to report a refresh. */
export function renderFooter(state: AppState, snap: Snapshot, nowMs: number): string {
  const key = drawKey(state);
  const chip = !isFinishedView(state) || state.refreshing === key || state.refreshFailed === key
    ? `<button class="status-refresh" data-action="refresh" title="Refresh now"><span class="status-label">${freshnessLabel(state, snap, nowMs)}</span>${icon("refresh")}</button>` : "";
  // CC BY-NC-SA: historical durations + ELO + birthdates come from Jeff Sackmann's data
  return chip + `<p class="credits">Match times and ratings from <a href="https://www.tennisabstract.com/" ${NEW_TAB}>Tennis Abstract</a>, ` +
    `live scores from <a href="https://www.flashscore.com/" ${NEW_TAB}>Flashscore</a>. ` +
    `<a href="https://github.com/tsenoner/TennisArc/issues" ${NEW_TAB}>Report a problem</a></p>`;
}

/** The round axis (R128 … Final): one label per ring, read off the laid-out arcs so it follows zoom. */
function ringLabels(arcs: LayoutArc[], snap: Snapshot): RingLabel[] {
  const rings = new Map<number, RingLabel>();
  for (const a of arcs) {
    if (a.depth >= 1 && !rings.has(a.depth))
      rings.set(a.depth, { y: (a.y0 + a.y1) / 2, label: roundAbbrev(snap.rounds.length - a.depth, snap.rounds) });
  }
  return [...rings.values()];
}

function wheelLabels(state: AppState, snap: Snapshot, tree: SunNode, nowSec: number): SunburstLabels {
  const anchors = labelAnchors(tree);
  anchors.delete(tree.id);                             // the centre pill names the champion…
  if (state.focusId) anchors.delete(state.focusId);    // …and the focused hub: skip the cramped on-arc copy
  const country = state.colorDim === "country";
  // Nominal rounds share one stamp per round, so formatting once per unique start collapses a
  // pre-tournament 128 draw's ~127 format calls to a handful.
  const formatted = new Map<number, ArcSched>();
  return {
    anchors,
    // Unmapped nations have no bundled SVG: show the visible ISO code, never an emoji —
    // WebKit won't paint colour emoji on an SVG textPath (iOS), so it would just vanish.
    text: (id) => (country ? snap.players[id]?.country ?? "" : surnameOf(snap, id) || id),
    image: country ? (id) => flagAssetUrl(snap.players[id]?.country ?? "") : undefined,
    // The court is on the card only; arcs stay compact. Lens-independent by design.
    sched(matchId) {
      const m = snap.matches[matchId];
      const info = m ? scheduledInfo(m, nowSec, snap.tournament.slam) : null;
      if (!info) return null;
      let tag = formatted.get(info.start);
      if (!tag) formatted.set(info.start, tag = formatScheduledArc(info.start, nowSec));
      return info.resume ? { ...tag, resume: true } : tag; // per match, so it rides outside the memo
    },
  };
}

/** The list that goes with the active lens. */
function lensList(state: AppState, snap: Snapshot, time: Map<string, PlayerTime>, pinned: string | null): string {
  if (state.colorDim === "seed") return renderSeedPanel(seedProgress(snap, state.seedSort), snap.rounds, pinned);
  if (state.colorDim === "country") return renderCountryPanel(countryBreakdown(snap), state.selectedCountry, snap.rounds, pinned);
  return renderLeaderboard(timeLeaderboard(snap, time), pinned);
}

function matchCard(
  { nodeId }: Selection, focusId: string | undefined, snap: Snapshot, tree: SunNode, match: Match, nowSec: number,
): string {
  // "Zoom in here" targets the selected node's own section — looked up in the full tree, because a
  // focused wheel may not draw it. Three button states, keyed off whether the view already sits there:
  //  • unfocused, or focused elsewhere → drills into the section.
  //  • focused EXACTLY on the selected node → zooms back out.
  //  • selected node is a LEAF inside its already-focused parent section → no button: there is nothing
  //    to zoom into, and zooming out would eject to the full draw.
  const section = sectionId(tree, nodeId);
  const zoomTo = section === tree.id ? null : focusId !== section ? section : nodeId === section ? "" : null;
  const player = (id: string | null) => (id && snap.players[id]) || null;
  return renderMatchCard(matchInsight(snap, match, nowSec), { zoomTo, sofaUrl: sofascoreMatchUrl(match, player(match.p1), player(match.p2)), nowSec });
}

/** The centre pill shows FACTS only: a DECIDED result (flag + surname) anchors every lens — a
 *  projection is a guess and never appears here. While the final is undecided the svg names its
 *  order-of-play slot in the centre instead (renderSunburst). A focused section follows the same rule,
 *  except that on Seed an undecided one falls back to its section title. */
function centrePill(state: AppState, snap: Snapshot, tree: SunNode, focus: SunNode | undefined): string {
  const hub = focus ?? tree;
  const p = hub.occupant && !hub.projected ? snap.players[hub.occupant] : undefined;
  if (p) return renderCenterId(p.country, surname(p.name));
  return focus && state.colorDim === "seed" ? renderCenterSection(sectionName(snap, tree, focus.id).title) : "";
}

/** The corner controls: the four quarters of a full draw, or the ways out of a zoomed section. */
function corners(state: AppState, snap: Snapshot, tree: SunNode): string {
  const id = state.focusId;
  if (!id) return renderQuarterCorners(quarterOwners(snap, tree));
  const link = (to: string) => ({ id: to, ...sectionName(snap, tree, to) });
  const up = parentId(id);
  return renderZoomCorners({
    title: sectionName(snap, tree, id).title,
    up: up !== tree.id ? link(up) : null,
    prev: link(siblingId(id, -1)), next: link(siblingId(id, 1)),
  });
}
