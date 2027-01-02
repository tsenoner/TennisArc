// One draw, start to finish: app state + snapshot → the HTML of each page region, plus what the hover layer
// needs to name people on the wheel. Pure — createApp swaps the results in and owns every side effect.
import { colorScale, timeBandsOf } from "./color";
import { ARCHIVED_INDEX, drawKey, isArchivedView, isFinishedView, isLiveView, type AppState } from "./controllers/state";
import {
  buildSunburst, labelAnchors, matchNodeId, nodeAt, parentId, quarterOwners, roundAbbrev, sectionName, sectionOf, siblingId, type SunNode,
} from "./derive/bracket";
import { matchInsight } from "./derive/insight";
import { eloProvenance, nameForms, surname, surnameOf } from "./derive/player";
import { formatScheduledArc, scheduledInfo, type ArcSched } from "./derive/schedule";
import {
  countryBreakdown, eliminatedSet, longestMatches, seedProgress, timeLeaderboard, timeOnCourt, type PlayerTime,
} from "./derive/standings";
import { sofascoreMatchUrl } from "./deeplink";
import { flagAssetUrl } from "./flags";
import { isTick, layout, type LayoutArc } from "./layout";
import { isBye, winnerId, type Match, type Snapshot } from "./model";
import { renderControls, renderLegend, renderLensBar } from "./render/controls";
import { icon, NEW_TAB } from "./render/html";
import { renderMatchCard } from "./render/match";
import {
  renderChampionLine, renderCountryPanel, renderLeaderboard, renderLongestMatches, renderOnNow, renderSeedPanel,
} from "./render/panels";
import { renderQualifyingPanel } from "./render/qualifying";
import { renderQuarterCorners, renderZoomCorners } from "./render/quarters";
import { renderCenterId, renderCenterSection, renderPlayerCard, type CardModel } from "./render/readout";
import { renderSunburst, type RingLabel, type SunburstLabels } from "./render/sunburst";

/** The page's regions. Each is swapped only when its own HTML changed, so a live score reaching the wheel
 *  leaves the list's scroll position, focus and hover alone. */
export const REGIONS = ["header", "chart", "lens", "card", "list", "foot"] as const;
export type Region = (typeof REGIONS)[number];
export interface View { title: string; regions: Record<Region, string>; card: CardModel | null; }

/** The page for a loaded draw. `nowMs` is THE wall-clock reference for every time-dependent label on it
 *  (never generatedAt — a wedged refresh must not make stale data claim "Today"), so the card and the
 *  on-arc tags always agree. `wheelPx` is the side of the square the wheel is drawn in, as it is on screen. */
export function renderView(state: AppState, snap: Snapshot, nowMs: number, wheelPx: number): View {
  const nowSec = Math.floor(nowMs / 1000);
  state = byeAsPlayer(state, snap);
  const time = timeOnCourt(snap);
  const tree = buildSunburst(snap);
  const arcs = layout(tree, wheelPx / 2 - 2, state.focusId); // 2px: room for the selected match's outline (.arc-sel)
  const color = colorScale(state.colorDim, snap, state.selectedCountry, state.seedSort, state.theme, state.timeMode);
  const match = (state.selected && snap.matches[state.selected.matchId]) || null;
  const focus = state.focusId ? nodeAt(tree, state.focusId) : undefined;
  const pinned = state.pinnedId && snap.players[state.pinnedId] ? state.pinnedId : null;
  const wheel = renderSunburst(arcs, color, wheelPx, {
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
      card: match ? matchCard(state.focusId, snap, tree, match, nowSec)
        : pinned ? renderPlayerCard(snap, pinned, time.get(pinned), nowSec) : "",
      list: listLead(state, snap, nowSec) + renderQualifyingPanel(snap, state.qualifyingOpen, pinned) +
        renderLegend(state.colorDim, state.seedSort, arcs.some(color.pending), timeBandsOf(snap), state.timeMode) +
        lensList(state, snap, time, pinned),
      foot: renderFooter(state, snap, nowMs),
    },
    card: { snap, tree, nowSec, pinned, match, lens: state.colorDim, outline: outlineOf(tree, match) },
  };
}

/** A bye is no match to put on a card: whoever asks for one (a link, a press) gets the player it lets through,
 *  unless a player is picked already. */
function byeAsPlayer(state: AppState, snap: Snapshot): AppState {
  const picked = state.selected && snap.matches[state.selected.matchId];
  return picked && isBye(picked) ? { ...state, selected: undefined, pinnedId: state.pinnedId ?? winnerId(picked) ?? undefined } : state;
}

/** A match on the wheel is its two players, side by side in its round's ring: their arcs. */
const outlineOf = (tree: SunNode, match: Match | null): string[] =>
  (match && nodeAt(tree, matchNodeId(tree, match.id))?.children.map((c) => c.id)) || [];

/** The wheel's outline, for the square it is about to fill: a ring per round of a full draw, out to where the
 *  rim will be (the wheel all but fills its square). Its own numbers, so it follows no change to
 *  how the wheel is drawn; and no <svg>, so the chart's only one is always the wheel itself. */
const RINGS = `<div class="loading-rings" aria-hidden="true">` +
  Array.from({ length: 8 }, (_, i) => `<i style="inset:${(50 - (49.5 * (i + 1)) / 8).toFixed(2)}%"></i>`).join("") + `</div>`;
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
      ? `<div class="loading load-error"><p role="alert">${!state.year && state.archived.has(ARCHIVED_INDEX)
          // the manifest came from the archive and the draw the address names is not in it (app.ts bootstrap
          // left the view unresolved); a draw the archive lists whose file didn't load is the plain failure
          ? "Live data is unreachable, and the archived copy doesn’t have this draw. Try again in a moment."
          : "The draw didn’t load. Check your connection, then try again."}</p>` +
        `<button class="btn retry" data-action="retry">Try again</button></div>`
      : `<div class="loading" role="status">${RINGS}` +
        `<p class="loading-note">Loading the ${state.tour === "WTA" ? "women’s" : "men’s"} draw</p></div>`,
    lens: renderLensBar(state.colorDim), card: "", list: "", foot: "",
  },
  card: null,
});

export const renderHeader = (state: AppState): string => renderControls({
  tour: state.tour, theme: state.theme,
  index: state.index, year: state.year || undefined, slam: state.slam || undefined,
  browserOpen: state.browserOpen, helpOpen: state.helpOpen,
});

/** A live draw's data older than this may have missed a result: the half-hourly refresh has skipped a turn. */
const STALE_AFTER_MS = 45 * 60_000;

/** Past this a time of day says nothing: data that old is told by its date alone. */
const DATE_ONLY_AFTER_MS = 48 * 3_600_000;

// Built on first use, like the order-of-play formatters (derive/schedule.ts), and viewer-local like them.
let clockFmt: Intl.DateTimeFormat | undefined, dayFmt: Intl.DateTimeFormat | undefined, dateFmt: Intl.DateTimeFormat | undefined;

/** A day with its year, on the viewer's calendar: "13 Jul 2026". */
const fullDate = (at: number): string =>
  (dateFmt ??= new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" })).format(new Date(at));

/** When the data was written, on the viewer's clock: "14:32", "24 Dec at 14:32" once that is another day,
 *  and the date alone ("24 Dec", with its year once that is another year) beyond two days. */
function updatedAt(at: number, nowMs: number): string {
  const then = new Date(at), now = new Date(nowMs);
  const day = (): string => (dayFmt ??= new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" })).format(then);
  if (nowMs - at > DATE_ONLY_AFTER_MS) return then.getFullYear() === now.getFullYear() ? day() : fullDate(at);
  const time = (clockFmt ??= new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false })).format(then);
  return then.toDateString() === now.toDateString() ? time : `${day()} at ${time}`;
}

/** The status chip's copy: manual-refresh state wins over when the data was written. That is a clock time,
 *  not an age: "12 min ago" goes stale on a screen left open, a time of day stays true. A live draw whose
 *  data has fallen behind says so in words. */
function freshnessLabel(state: AppState, snap: Snapshot, nowMs: number): string {
  const key = drawKey(state);
  if (state.refreshing === key) return "updating…";
  if (state.refreshFailed === key) return "update failed";
  if (isArchivedView(state)) return "Try again"; // the notice above says what; this is what to do about it
  const at = Date.parse(snap.generatedAt);
  if (!Number.isFinite(at)) return "Refresh"; // no usable timestamp: just offer the action
  const stale = isLiveView(state) && nowMs - at > STALE_AFTER_MS;
  return `Updated ${updatedAt(at, nowMs)}${stale ? ", may be out of date" : ""}`;
}

/** What a draw whose line order was reconstructed says about itself (Snapshot.tournament.drawOrder). */
export const DRAW_ORDER_NOTE = "Line order rebuilt from results: every matchup is exact, the positions on the sheet are reconstructed.";

/** What the page has to own up to, in words, above the chip: the data host didn't answer and this is the
 *  copy that ships with the site; or the live feed stopped answering and a live draw is showing the
 *  half-hourly scores. The first covers the second. Nothing to say → "". */
function statusNotice(state: AppState, snap: Snapshot): string {
  const at = Date.parse(snap.generatedAt);
  const text = isArchivedView(state)
    ? `Live data is unreachable. This is an archived copy${Number.isFinite(at) ? ` from ${fullDate(at)}` : ""}.`
    : isLiveView(state) && state.liveDown === drawKey(state)
      ? "Live scores are unavailable. The scores here update every 30 minutes."
      : "";
  return text && `<p class="status-note" role="status">${text}</p>`;
}

/** How fresh the scores are, and where they come from. A finished draw no longer changes, so an age would
 *  only look like a fault: it says "Final results" and the day they were last written, and the chip
 *  returns only to report a refresh, or to offer one when the draw came from the archived copy. */
export function renderFooter(state: AppState, snap: Snapshot, nowMs: number): string {
  const key = drawKey(state);
  const at = Date.parse(snap.generatedAt);
  const chip = !isFinishedView(state) || isArchivedView(state) || state.refreshing === key || state.refreshFailed === key
    ? `<button class="status-refresh" data-action="refresh" title="Refresh now"><span class="status-label">${freshnessLabel(state, snap, nowMs)}</span>${icon("refresh")}</button>`
    : `<p class="status-final">Final results${Number.isFinite(at) ? `, as of ${fullDate(at)}` : ""}</p>`;
  // CC BY-NC-SA: historical durations + ELO + birthdates come from Jeff Sackmann's data
  // Said once, where the sources are: the order of the lines is a reconstruction, the matches are not.
  const order = snap.tournament.drawOrder === "rebuilt"
    ? `<p class="credits draw-order">${DRAW_ORDER_NOTE}</p>` : "";
  return statusNotice(state, snap) + chip + order + `<p class="credits">Match times and ratings from <a href="https://www.tennisabstract.com/" ${NEW_TAB}>Tennis Abstract</a>, ` +
    `live scores from <a href="https://www.flashscore.com/" ${NEW_TAB}>Flashscore</a>. ` +
    `<a href="https://github.com/tsenoner/TennisArc/issues" ${NEW_TAB}>Report a problem</a></p>`;
}

/** The round axis (R128 … Final): one label per ring, read off the laid-out arcs so it follows zoom. */
function ringLabels(arcs: LayoutArc[], snap: Snapshot): RingLabel[] {
  const rings = new Map<number, RingLabel>();
  for (const a of arcs) {
    if (a.depth >= 1 && !rings.has(a.depth))
      rings.set(a.depth, { y: (a.y0 + a.y1) / 2, label: roundAbbrev(snap.rounds.length - a.depth, snap.rounds), minor: isTick(a) });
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
    forms: (id) => (country ? [[snap.players[id]?.country ?? ""]] : nameForms(surnameOf(snap, id) || id)),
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

/** What the list opens with, ahead of the lens: a finished draw's champion; a live draw's matches. It stays
 *  while a card is open: taking it away and putting it back would move everything under it. */
const listLead = (state: AppState, snap: Snapshot, nowSec: number): string =>
  isFinishedView(state) ? renderChampionLine(snap) : isLiveView(state) ? renderOnNow(snap, nowSec) : "";

/** The list that goes with the active lens. */
function lensList(state: AppState, snap: Snapshot, time: Map<string, PlayerTime>, pinned: string | null): string {
  const finished = isFinishedView(state);
  if (state.colorDim === "seed")
    return renderSeedPanel(seedProgress(snap, state.seedSort), snap.rounds, pinned, finished, eloProvenance(snap));
  if (state.colorDim === "country")
    return renderCountryPanel(countryBreakdown(snap), state.selectedCountry, snap.rounds, pinned, finished);
  return state.timeMode === "match" ? renderLongestMatches(longestMatches(snap), snap.rounds)
    : renderLeaderboard(timeLeaderboard(snap, time), pinned);
}

function matchCard(focusId: string | undefined, snap: Snapshot, tree: SunNode, match: Match, nowSec: number): string {
  // "Zoom in here" goes to the match's own part of the draw, unless that is what the wheel shows already
  // (the corners are the way out) or it is the whole draw.
  const section = sectionOf(snap, tree, match.id);
  const zoomTo = section !== tree.id && section !== focusId ? section : null;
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
  if (p) return renderCenterId(p.country, surname(p));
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
