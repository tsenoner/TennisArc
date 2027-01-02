// @vitest-environment jsdom
// What a tour event's draw reads like on the page: a bye on the tip, on a player's road and on the cards, the
// heading of the Elo list, and the one quiet line about a rebuilt line order.
import { describe, expect, it } from "vitest";
import { initialState, type AppState } from "../controllers/state";
import { buildSunburst, matchNodeId, nodeAt } from "../derive/bracket";
import { matchInsight } from "../derive/insight";
import { cumulativeOnCourt, longestMatches, seedProgress, timeOnCourt } from "../derive/standings";
import { makeSyntheticSnapshot, makeSyntheticTourSnapshot } from "../fixtures/synthetic";
import { isBye, type Snapshot } from "../model";
import { DRAW_ORDER_NOTE, renderView } from "../view";
import { matchState, renderMatchCard } from "./match";
import { renderLongestMatches, renderSeedPanel } from "./panels";
import { renderPlayerCard, renderTip } from "./readout";

const NOW_MS = Date.UTC(2026, 1, 9, 12), NOW = NOW_MS / 1000;
const s = makeSyntheticTourSnapshot({ tour: "ATP", drawSize: 32, byes: 4, drawOrder: "rebuilt" });
const tree = buildSunburst(s);
const bye = Object.values(s.matches).find(isBye)!;
const through = s.players[bye.p1!];
const [own, ghost] = nodeAt(tree, matchNodeId(tree, bye.id))!.children;
const model = { snap: s, tree, nowSec: NOW, pinned: null, match: null, outline: [] };
const text = (html: string): string => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

function stateFor(snap: Snapshot, over: Partial<AppState> = {}): AppState {
  const { slam, year, name, surface, drawSize } = snap.tournament;
  return {
    ...initialState({}, "dark"), tour: snap.tour, year, slam,
    index: { schemaVersion: 1, generatedAt: snap.generatedAt, slams: [{ tour: snap.tour, year, slam, name, surface, status: "complete", generatedAt: snap.generatedAt, drawSize }] },
    ...over,
  };
}

describe("the tip", () => {
  it("on a bye's empty line says the word and who goes through, not two sides and a state", () => {
    const tip = text(renderTip(model, ghost.id));
    expect(tip).toBe(`Bye ${through.name.split(" ").slice(1).join(" ")} goes through to the round of 16 without a match`);
    expect(tip).not.toMatch(/to be decided|against|beat|not scheduled/i);
  });
  it("on the player's own first-round arc names the round and the bye, and no win", () => {
    const tip = text(renderTip(model, own.id));
    expect(tip).toContain(through.name);
    expect(tip).toContain("Round of 32: bye");
    expect(tip).not.toMatch(/beat|walkover/i);
  });
});

describe("a player's road", () => {
  const card = renderPlayerCard(s, through.id, timeOnCourt(s).get(through.id), NOW);
  it("has the bye as one plain row, with nothing to open", () => {
    const rows = card.match(/<li>.*?<\/li>/g)!;
    const row = rows[rows.length - 1]; // the first round is the last row
    expect(text(row)).toBe("R32 Bye");
    expect(row).toContain('<div class="road road-bye">');
    expect(row).not.toMatch(/<button|data-match|beat|walkover/i);
    expect(card).not.toContain(`data-match="${bye.id}"`);
  });
  it("counts only the matches that were played as time on court", () => {
    const played = Object.values(s.matches).filter((m) => !isBye(m) && (m.p1 === through.id || m.p2 === through.id));
    expect(rowsOf(card)).toBe(played.length + 1);
  });
});
const rowsOf = (card: string): number => (card.match(/<li>/g) ?? []).length;

describe("the cards", () => {
  it("never put a bye on a match card: a selected bye shows the player it lets through", () => {
    const view = renderView(stateFor(s, { selected: { matchId: bye.id, nodeId: matchNodeId(tree, bye.id) } }), s, NOW_MS, 700);
    expect(view.regions.card).toContain('class="card player-card"');
    expect(view.regions.card).not.toContain("match-card");
    expect(view.card).toMatchObject({ match: null, pinned: through.id, outline: [] });
    expect(view.title).toBe(`${through.name}, Synthetic Open 2026 — TennisArc`);
  });
  it("say what a bye is, should one be drawn as a match all the same", () => {
    const ins = matchInsight(s, bye, NOW);
    expect(matchState(ins, NOW)).toBe("Bye, no match");
    const html = renderMatchCard(ins, { zoomTo: null, sofaUrl: null, nowSec: NOW });
    expect(html).not.toMatch(/mc-tick|mc-won|mc-set|To be decided|Not scheduled/);
  });
  it("give a bye no time: no row of set times, no time on court, even where a feed wrote some beside it", () => {
    const timed = { ...bye, durationSec: 5400, score: [{ p1: 6, p2: 0 }, { p1: 6, p2: 0 }], setSec: [2700, 2700] };
    const fed: Snapshot = { ...s, matches: { ...s.matches, [bye.id]: timed } };
    const html = renderMatchCard(matchInsight(fed, timed, NOW, cumulativeOnCourt(fed)), { zoomTo: null, sofaUrl: null, nowSec: NOW });
    expect(html).not.toMatch(/mc-times|mc-court|mc-set|On court/);
    // the player's card: the bye's row has no time under it, and their total is that of the matches they played
    const card = renderPlayerCard(fed, through.id, timeOnCourt(fed).get(through.id), NOW);
    expect(card.match(/<li><div class="road road-bye">.*?<\/li>/)![0]).not.toContain("road-time");
    expect(timeOnCourt(fed).get(through.id)).toEqual(timeOnCourt(s).get(through.id));
    // and the list of the longest matches is of matches
    const longest = renderLongestMatches(longestMatches(fed, 1000), fed.rounds);
    expect(longest).not.toContain(`data-match="${bye.id}"`);
    expect(longestMatches(fed, 1000)).toHaveLength(Object.values(s.matches).filter((m) => !isBye(m) && m.durationSec).length);
  });
  it("show a set column per set played: two or three in a best-of-three final", () => {
    const final = s.matches[s.rounds[s.rounds.length - 1].matchIds[0]];
    const html = renderMatchCard(matchInsight(s, final, NOW), { zoomTo: null, sofaUrl: null, nowSec: NOW });
    expect((html.match(/class="mc-set/g) ?? []).length).toBe(final.score!.length * 2);
    expect(final.score!.length).toBeLessThanOrEqual(3);
  });
});

describe("the list and the key", () => {
  it("name the Elo list for as many as it holds, and a Grand Slam's for 32 as before", () => {
    expect(renderSeedPanel(seedProgress(s, "elo"), s.rounds, null, true)).toContain("How far the top 8 by Elo got");
    expect(renderSeedPanel(seedProgress(s, "elo"), s.rounds, null)).toContain("Top 8 by Elo still in");
    const slam = makeSyntheticSnapshot({ tour: "ATP", drawSize: 128 });
    expect(renderSeedPanel(seedProgress(slam, "elo"), slam.rounds, null, true)).toContain("How far the top 32 by Elo got");
  });
  it("read court time by a best-of-three draw's hours, and call nothing of a finished draw not played yet", () => {
    const list = renderView(stateFor(s), s, NOW_MS, 700).regions.list;
    expect(list).toContain("2 to 4h");
    expect(list).not.toContain("10 to 15h");
    expect(list).not.toContain("legend-pending"); // a bye's two lines are not slots still to be played
    const seeds = renderView(stateFor(s, { colorDim: "seed" }), s, NOW_MS, 700).regions.list;
    expect(seeds).not.toContain("legend-pending");
  });
  it("read each match's length by the best-of-three bands in a men's event, and by a slam's own in a men's slam", () => {
    const list = renderView(stateFor(s, { timeMode: "match" }), s, NOW_MS, 700).regions.list;
    expect(list).toContain("1h to 1h30");
    expect(list).not.toContain("4h30+");
    const slam = makeSyntheticSnapshot({ tour: "ATP", drawSize: 16 });
    const slamList = renderView(stateFor(slam, { timeMode: "match" }), slam, NOW_MS, 700).regions.list;
    expect(slamList).toContain("4h30+");
    expect(slamList).not.toContain("1h to 1h30");
  });
  it("still point at the slots that are open, in a draw that has some", () => {
    const early = makeSyntheticTourSnapshot({ tour: "ATP", drawSize: 32, byes: 4, completedRounds: 1 });
    expect(renderView(stateFor(early), early, NOW_MS, 700).regions.list).toContain("legend-pending");
  });
});

describe("a rebuilt line order", () => {
  it("is said once, in the foot, and only for a draw that has one", () => {
    const foot = renderView(stateFor(s), s, NOW_MS, 700).regions.foot;
    expect(foot.split(DRAW_ORDER_NOTE)).toHaveLength(2);
    expect(DRAW_ORDER_NOTE).toBe("Line order rebuilt from results: every matchup is exact, the positions on the sheet are reconstructed.");
    const real = makeSyntheticTourSnapshot({ tour: "ATP", drawSize: 32, byes: 4 });
    expect(renderView(stateFor(real), real, NOW_MS, 700).regions.foot).not.toContain("Line order");
    const slam = makeSyntheticSnapshot({ tour: "ATP", drawSize: 16 });
    expect(renderView(stateFor(slam), slam, NOW_MS, 700).regions.foot).not.toContain("Line order");
  });
});
