import { describe, expect, it } from "vitest";
import { makeSyntheticSnapshot } from "../fixtures/synthetic";
import type { Match, Snapshot } from "../model";
import { buildSunburst, matchNodeId, nodeAt } from "../derive/bracket";
import { renderCenterId, renderCenterSection, renderPlayerCard, renderTip } from "./readout";

const NOW = Date.UTC(2026, 5, 15, 12) / 1000;
const snap = (completedRounds?: number) => makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3, completedRounds });
const text = (html: string) => html.replace(/<[^>]*>/g, "|").replace(/\|[\s|]*/g, "|");
/** The tip over a match's own arc, or (`playerId`) over the arc of a player who came into it. */
const tipFor = (s: Snapshot, matchId: string, playerId?: string | null) => {
  const tree = buildSunburst(s), own = matchNodeId(tree, matchId);
  const arc = playerId ? nodeAt(tree, own)!.children.find((c) => c.occupant === playerId)!.id : own;
  return text(renderTip({ snap: s, tree, nowSec: NOW, pinned: null, match: null, selectedArc: null }, arc));
};
const name = (s: Snapshot, id: string | null) => s.players[id!].name;

describe("renderTip", () => {
  const s = snap(1);
  const m: Match = Object.assign(s.matches["0-0"], { winner: "p2", status: "finished", score: [{ p1: 7, p2: 6, tb: 7, tb2: 4 }, { p1: 3, p2: 6 }, { p1: 2, p2: 6 }] });

  it("reads a result from the side of the player pointed at", () => {
    expect(tipFor(s, m.id, m.p2)).toContain("|6-7(4) 6-3 6-2|");
    expect(tipFor(s, m.id, m.p1)).toContain("lost to");
    expect(tipFor(s, m.id, m.p1)).toContain("|7-6(4) 3-6 2-6|");
  });
  it("says how a match ended when it wasn't played out", () => {
    const walk = structuredClone(s), ret = structuredClone(s);
    Object.assign(walk.matches["0-0"], { status: "walkover", score: null });
    ret.matches["0-0"].status = "retired";
    expect(tipFor(walk, m.id, m.p2)).toContain("by walkover");
    expect(tipFor(ret, m.id, m.p2)).toContain("(retired)");
  });
  it("names both players of an undecided match, with its state or its time", () => {
    const live = structuredClone(s), sf = live.matches["1-0"];
    Object.assign(sf, { status: "live", score: [{ p1: 4, p2: 3 }] });
    const t = tipFor(live, sf.id);
    for (const id of [sf.p1, sf.p2]) expect(t).toContain(name(live, id).split(" ").pop());
    expect(t).toContain("live");
    expect(t).toContain("4-3");
    Object.assign(sf, { status: "scheduled", score: null, scheduledStart: NOW + 3600, scheduledPrecise: true });
    expect(tipFor(live, sf.id)).toContain("13:00");
    expect(tipFor(live, "2-0")).toContain("To be decided");
  });
  it("never calls a match that is over 'not scheduled yet', even before anyone says who won", () => {
    const over = structuredClone(s), sf = over.matches["1-0"];
    Object.assign(sf, { status: "finished", winner: null, score: [{ p1: 6, p2: 4 }, { p1: 3, p2: 1 }] }); // a retirement, as the live feed tells it
    expect(tipFor(over, sf.id)).toContain("result to follow");
    expect(tipFor(over, sf.id)).toContain("6-4 3-1");
    Object.assign(sf, { status: "notstarted", score: null });
    expect(tipFor(over, sf.id)).toContain("not scheduled yet");
  });
});

describe("renderPlayerCard", () => {
  it("lists their matches, latest first, each a button that opens it", () => {
    const s = snap();
    const final = Object.values(s.matches).find((m) => !m.nextMatchId)!;
    const id = final[final.winner!]!;
    const html = renderPlayerCard(s, id, { sec: 7200, provisional: true, complete: true }, NOW);
    const ids = [...html.matchAll(/data-match="([^"]+)"/g)].map((x) => x[1]);
    expect(ids).toHaveLength(3);
    expect(ids[0]).toBe(final.id);
    expect(html).toContain(name(s, id));
    expect(html).toContain("2h00*"); // an estimate is marked as one
  });
  it("leaves out what isn't known instead of showing a dash", () => {
    const s = snap(0), id = s.matches["0-0"].p1!;
    Object.assign(s.players[id], { seed: null, ranking: null, elo: undefined, birthdate: null });
    const html = renderPlayerCard(s, id, undefined, NOW);
    for (const label of ["Seed", "Ranking", "Elo", "On court", "Age"]) expect(html).not.toContain(`<dt>${label}`);
  });
  it("offers Share under their matches, with a place beside it to say what happened", () => {
    const s = snap(), html = renderPlayerCard(s, s.matches["0-0"].p1!, undefined, NOW);
    expect(html).toMatch(/<\/ol><div class="card-actions"><button class="btn" data-action="share">.*Share<\/button><span class="share-note" role="status"><\/span><\/div><\/section>$/);
  });
});

describe("renderCenterId", () => {
  it("carries the flag + name; empty name renders nothing", () => {
    const html = renderCenterId("SRB", "Djokovic");
    expect(html).toContain("Djokovic");
    expect(html).toContain("center-id");
    expect(html).not.toContain("projected");
    expect(renderCenterId("SRB", "")).toBe("");
  });
});

describe("renderCenterSection", () => {
  it("renders the quieter section pill (occupant unknown); empty title renders nothing", () => {
    const html = renderCenterSection("Top half");
    expect(html).toContain('class="center-id center-sec"');
    expect(html).toContain("Top half");
    expect(renderCenterSection("")).toBe("");
  });
});
