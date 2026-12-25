// One draw, start to finish: app state + snapshot → the page's HTML, plus what the hover layer needs to
// name people on it. Pure — createApp swaps the result in and owns every side effect.
import { colorScale } from "./color";
import type { AppState } from "./controllers/state";
import { drawKey } from "./controllers/state";
import {
  buildSunburst, labelAnchors, nodeAt, parentId, quarterOwners, roundAbbrev, sectionTitle, type SunNode,
} from "./derive/bracket";
import { matchInsight } from "./derive/insight";
import { surname } from "./derive/player";
import { formatScheduledArc, scheduledInfo, type ArcSched } from "./derive/schedule";
import {
  countryBreakdown, eliminatedSet, seedProgress, timeLeaderboard, timeOnCourt, type NationRow, type PlayerTime,
} from "./derive/standings";
import { sofascoreMatchUrl } from "./deeplink";
import { flagAssetUrl } from "./flags";
import { layout, type LayoutArc } from "./layout";
import type { Match, Snapshot } from "./model";
import { renderControls, renderLegend } from "./render/controls";
import { escapeHtml } from "./render/html";
import { renderMatchDetail, renderMatchStrip } from "./render/match";
import { renderCountryPanel, renderLeaderboard, renderPanelFab, renderSeedPanel } from "./render/panels";
import { renderQuarterFocusButtons, type QuarterLabel } from "./render/quarters";
import {
  renderCenterId, renderCenterSection, renderCrumbs, renderFloatCard, type CardModel,
} from "./render/readout";
import { renderSunburst, type RingLabel, type SunburstLabels } from "./render/sunburst";

const SIZE = 700;

export interface View { title: string; html: string; card: CardModel; }

/** The page for a loaded draw. `nowMs` is THE wall-clock reference for every time-dependent label on it
 *  (never generatedAt — a wedged refresh must not make stale data claim "Today"), so the strip, detail
 *  and on-arc tags always agree. */
export function renderView(state: AppState, snap: Snapshot, nowMs: number): View {
  const nowSec = Math.floor(nowMs / 1000);
  const time = timeOnCourt(snap);
  const tree = buildSunburst(snap);
  const arcs = layout(tree, SIZE / 2 - 8, state.focusId);
  const color = colorScale(state.colorDim, snap, state.selectedCountry, state.seedSort, state.theme);
  const nations = state.colorDim === "country" ? countryBreakdown(snap) : null;
  const match = (state.selectedMatchId && snap.matches[state.selectedMatchId]) || null;
  const focus = state.focusId ? nodeAt(tree, state.focusId) : undefined;
  const pinned = state.pinnedId && snap.players[state.pinnedId] ? state.pinnedId : null;
  const card: CardModel = {
    snap, time, pinned, match,
    champion: { id: tree.occupant, projected: tree.projected },
    nation: (!pinned && state.selectedCountry && nations?.find((r) => r.country === state.selectedCountry)) || null,
    defaultId: pinned ?? focus?.occupant ?? tree.occupant,
  };
  // Hidden entirely while focused: the corners become free space and the crumbs name the section.
  const quarters = state.focusId ? undefined : quarterLabels(snap, tree);
  const wheel = renderSunburst(arcs, color, SIZE, {
    labels: wheelLabels(state, snap, tree, nowSec),
    rings: ringLabels(arcs, snap),
    quarters,
    eliminated: eliminatedSet(snap),
  });
  // .chart carries tabindex="-1": a programmatic landing spot for keyboard focus after the
  // strip's ✕ removes the element that held it (never tab-reachable, no visible ring).
  // The sr-only quarter buttons are the keyboard/SR twins of the SVG corner handles —
  // the svg is role="img", so nothing inside it is reachable or announced.
  const html =
    renderHeader(state) +
    `<div class="stage">` +
      `<div class="sunburst">` +
        crumbs(state, snap, tree) +
        (match ? matchStrip(state, snap, match, arcs, time, nowSec) : "") +
        `<div class="chart" tabindex="-1">${wheel}${centrePill(state, snap, tree, focus)}</div>` +
        (quarters ? renderQuarterFocusButtons(quarters) : "") +
        renderFloatCard(card, null) +
      `</div>` +
      `<div class="side">${lensDrawer(state, snap, time, nations)}</div>` +
    `</div>` +
    renderLegend(state.colorDim, state.seedSort, arcs.some((a) => color.pending?.(a) ?? false)) +
    statusBar(state, snap, nowMs);
  return { title: `${snap.tournament.name} — TennisArc`, html, card };
}

/** The page while there is no draw to show: still loading, or failed with a way to retry. */
export const renderPlaceholder = (state: AppState): string =>
  renderHeader(state) +
  (state.loadFailed
    ? `<div class="stage"><div class="loading load-error"><p>Couldn’t load the draw — check your connection.</p>` +
      `<button class="retry" data-action="retry">Retry</button></div></div>`
    : `<div class="stage"><div class="loading">Loading ${state.tour} draw…</div></div>`);

export const renderHeader = (state: AppState): string => renderControls({
  tour: state.tour, colorDim: state.colorDim, theme: state.theme,
  index: state.index, year: state.year || undefined, slam: state.slam || undefined,
  open: state.openMenu, helpOpen: state.helpOpen,
});

/** The status chip's copy: manual-refresh state wins over the data's age. */
export function freshnessLabel(state: AppState, snap: Snapshot, nowMs: number): string {
  const key = drawKey(state);
  if (state.refreshing === key) return "updating…";
  if (state.refreshFailed === key) return "update failed";
  const ageMin = Math.round((nowMs - Date.parse(snap.generatedAt)) / 60000);
  if (!Number.isFinite(ageMin) || ageMin < 0) return "refresh"; // no usable timestamp: just offer the action
  if (ageMin < 1) return "updated just now";
  return ageMin < 60 ? `updated ${ageMin} min ago` : `updated ${Math.round(ageMin / 60)}h ago`;
}

const statusBar = (state: AppState, snap: Snapshot, nowMs: number): string =>
  `<div class="status">${escapeHtml(snap.tournament.name)} · ` +
  `<button class="status-refresh" data-action="refresh" title="Refresh now"><span class="status-label">${freshnessLabel(state, snap, nowMs)}</span> <span aria-hidden="true">↻</span></button>` +
  // CC BY-NC-SA: historical durations + ELO + birthdates come from Jeff Sackmann's data
  ` · <span class="credits">durations &amp; ratings: <a href="https://www.tennisabstract.com/" target="_blank" rel="noopener noreferrer">Tennis Abstract</a> · live: <a href="https://www.flashscore.com/" target="_blank" rel="noopener noreferrer">Flashscore</a></span></div>`;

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
    text: (id) => (country ? snap.players[id]?.country ?? "" : surname(snap.players[id]?.name ?? id)),
    image: country ? (id) => flagAssetUrl(snap.players[id]?.country ?? "") : undefined,
    // Court is strip/detail-only; arcs stay compact. Lens-independent by design.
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

const quarterLabels = (snap: Snapshot, tree: SunNode): QuarterLabel[] | undefined =>
  quarterOwners(snap, tree)?.map((q) => {
    const p = q.playerId ? snap.players[q.playerId] : undefined;
    return { ...q, surname: p ? surname(p.name) : "", country: p?.country ?? "" };
  });

/** The lens panel. It doubles as a mobile bottom drawer: `.open` slides it in at peek height,
 *  `.expanded` makes it tall. The scrim dims the bracket only when expanded — at peek the chart above
 *  stays visible AND tappable. All inert on desktop (CSS). */
function lensDrawer(
  state: AppState, snap: Snapshot, time: Map<string, PlayerTime>, nations: NationRow[] | null,
): string {
  const { panelOpen: open, panelExpanded: expanded } = state;
  const panel = state.colorDim === "seed" ? renderSeedPanel(seedProgress(snap, state.seedSort), snap.rounds)
    : nations ? renderCountryPanel(nations, state.selectedCountry, snap.rounds)
    : renderLeaderboard(timeLeaderboard(snap, time));
  return `<div class="lens-scrim${open && expanded ? " open" : ""}" data-action="panel" aria-hidden="true"></div>` +
    (open
      ? panel.replace('class="', `class="open${expanded ? " expanded" : ""} `)
      : panel + renderPanelFab(state.colorDim, state.seedSort));
}

/** The selected match: a slim strip ABOVE the wheel (all viewports) — never over it. Its detail tier
 *  expands in-flow on desktop and as a bottom sheet on phones. */
function matchStrip(
  state: AppState, snap: Snapshot, match: Match, arcs: LayoutArc[], time: Map<string, PlayerTime>, nowSec: number,
): string {
  const insight = matchInsight(snap, match.id, time, nowSec);
  if (!insight) return "";
  // ⊕ Zoom targets the selected node's own SECTION — itself when it has children, a leaf's parent
  // match otherwise. Three button states, all keyed off whether the view already sits at that section:
  //  • focused EXACTLY on the selected node → "Reset zoom" (un-zoom here).
  //  • selected node is a LEAF inside its already-focused parent section → nothing to zoom into, and
  //    "Reset zoom" would eject to the full draw — so drop the button (noZoom).
  //  • otherwise (unfocused, or focused elsewhere) → "⊕ Zoom" drills into the section.
  const nodeId = state.selectedNodeId ?? "r";
  const zoomId = arcs.some((a) => a.id.startsWith(`${nodeId}.`)) ? nodeId : parentId(nodeId);
  const atSection = state.focusId !== undefined && state.focusId === zoomId;
  const strip = renderMatchStrip(insight, zoomId, {
    expanded: state.detailExpanded,
    focused: atSection && nodeId === state.focusId,
    noZoom: atSection && nodeId !== state.focusId,
    nowSec,
  });
  if (!state.detailExpanded) return strip;
  const player = (id: string | null) => (id && snap.players[id]) || null;
  const url = sofascoreMatchUrl(match, player(match.p1), player(match.p2));
  return strip + renderMatchDetail(insight, url, snap.rounds, nowSec);
}

/** The centre pill shows FACTS only: a DECIDED result (flag + surname) anchors every lens — a
 *  projection is a guess and never appears here. While the final is undecided the svg names its
 *  order-of-play slot in the centre instead (renderSunburst). A focused section follows the same rule,
 *  except that on Seed an undecided one falls back to its section title. */
function centrePill(state: AppState, snap: Snapshot, tree: SunNode, focus: SunNode | undefined): string {
  const hub = focus ?? tree;
  const p = hub.occupant && !hub.projected ? snap.players[hub.occupant] : undefined;
  if (p) return renderCenterId(p.country, surname(p.name));
  return focus && state.colorDim === "seed" ? renderCenterSection(sectionTitle(snap, tree, focus.id)) : "";
}

/** Focus crumbs — the zoom's primary exit on every input: "‹ Full draw", a tappable chip per ancestor
 *  section, then the current section's name. In-flow at the top of the wheel column (an overlay pinned
 *  to the chart's top edge would sit on the 12-o'clock axis tab). */
function crumbs(state: AppState, snap: Snapshot, tree: SunNode): string {
  if (!state.focusId) return "";
  const trail: { id: string; label: string }[] = [];
  for (let id = parentId(state.focusId); id && id !== tree.id; id = parentId(id))
    trail.unshift({ id, label: sectionTitle(snap, tree, id) });
  return renderCrumbs(trail, sectionTitle(snap, tree, state.focusId));
}
