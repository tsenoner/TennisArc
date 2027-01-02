// @vitest-environment jsdom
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
  return text(renderTip({ snap: s, tree, nowSec: NOW, pinned: null, match: null, lens: "time", outline: [] }, arc));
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
    // a walkover has no score to show, even one a feed sent along with it
    walk.matches["0-0"].score = [{ p1: 0, p2: 0 }];
    expect(tipFor(walk, m.id, m.p2)).toMatch(/by walkover\|$/);
    expect(tipFor(walk, m.id, m.p2)).not.toMatch(/\d-\d/);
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
  /** Each row of the road as a screen reader gets it: its text, in order, spaces collapsed. */
  const road = (s: Snapshot, id: string) => {
    const el = document.createElement("div");
    el.innerHTML = renderPlayerCard(s, id, undefined, NOW);
    return [...el.querySelectorAll(".road")].map((r) => ({
      said: [...r.children].map((c) => c.textContent!.replace(/\s+/g, " ").trim()).join(" | "),
      won: r.classList.contains("won"), hidden: r.querySelector(".sr-only")?.textContent ?? "",
    }));
  };
  it("says who won each match in words, not only by colour", () => {
    const s = snap(1), m = s.matches["0-0"];
    const [winner, loser] = m.winner === "p1" ? [m.p1!, m.p2!] : [m.p2!, m.p1!];
    const last = (id: string) => name(s, id).split(" ").pop();
    expect(road(s, loser)).toHaveLength(1);
    expect(road(s, loser)[0]).toMatchObject({ won: false, hidden: "lost to " });
    expect(road(s, loser)[0].said).toContain(`lost to ${last(winner)}`);
    const first = road(s, winner).at(-1)!; // latest first, so their opening match is last
    expect(first).toMatchObject({ won: true, hidden: "beat " });
    expect(first.said).toContain(`beat ${last(loser)}`);
  });
  it("says a walkover and a retirement in words too", () => {
    const s = snap(1), m = s.matches["0-0"], winner = m[m.winner!]!, loser = m[m.winner === "p1" ? "p2" : "p1"]!;
    Object.assign(m, { status: "walkover", score: null });
    expect(road(s, winner).at(-1)!.said).toMatch(/ \| beat .* \| Walkover$/);
    expect(road(s, loser)[0].said).toMatch(/ \| lost to .* \| Walkover$/);
    Object.assign(m, { status: "retired", score: [{ p1: 6, p2: 4 }, { p1: 2, p2: 1 }] });
    expect(road(s, m.p1!).at(-1)!.said).toMatch(/\| 6-4 2-1 ret\.retiredin \dh\d\d$/); // "ret." for the eye, the word for a screen reader
    const el = document.createElement("div");
    el.innerHTML = renderPlayerCard(s, m.p1!, undefined, NOW);
    expect([...el.querySelectorAll(".road-score [aria-hidden]")].map((x) => x.textContent)).toEqual(["ret."]);
  });
  it("names an undecided match's state, and where an unknown rival comes from", () => {
    const s = snap(1), sf = s.matches["1-0"], me = sf.p1!;
    Object.assign(sf, { status: "live", score: [{ p1: 4, p2: 3 }] });
    expect(road(s, me)[0].said).toMatch(new RegExp(`^SF \\| against ${name(s, sf.p2).split(" ").pop()}( seed \\d+)? \\| Live 4-3$`));
    Object.assign(sf, { status: "suspended" });
    expect(road(s, me)[0].said).toMatch(/\| Suspended 4-3$/);
    // the rival's slot empties: the row says which match fills it, as the match card does
    const other = sf.p2!, feeder = s.matches["0-1"];
    Object.assign(sf, { status: "scheduled", score: null, p2: null });
    Object.assign(feeder, { status: "scheduled", winner: null, score: null });
    const who = [feeder.p1, feeder.p2].map((id) => name(s, id).split(" ").pop());
    expect(who).toContain(name(s, other).split(" ").pop());
    expect(road(s, me)[0]).toMatchObject({ said: `SF | Winner of ${who[0]} v ${who[1]} | `, won: false, hidden: "" });
  });
  it("says how long each played match took, under its score, and marks an estimate as the total does", () => {
    const s = snap(), final = Object.values(s.matches).find((m) => !m.nextMatchId)!, id = final[final.winner!]!;
    const mine = Object.values(s.matches).filter((m) => m.p1 === id || m.p2 === id).sort((a, b) => b.roundIndex - a.roundIndex);
    mine[0].durationSec = 13320; mine[1].durationSec = 2700; mine[1].durationProvisional = true;
    const el = document.createElement("div");
    el.innerHTML = renderPlayerCard(s, id, undefined, NOW);
    // the time is the row's last word, after the score and in the same cell
    const times = [...el.querySelectorAll(".road")].map((r) => r.querySelector(".road-end")!.lastElementChild!)
      .map((last) => (last.className === "road-time" && last.previousElementSibling!.className === "road-score" ? last.textContent : null));
    expect(times.slice(0, 2)).toEqual(["in 3h42", "in 45m*"]);
    expect(times[2]).toMatch(/^in (\d+m|\dh\d\d)$/);
    expect(el.querySelector(".road-time .sr-only")!.textContent).toBe("in "); // "6-4 6-3 in 3h42", read out
  });
  it("shows no time for a match with none: a walkover, a match whose time nobody has, one still to be played or in play", () => {
    const s = snap(1), m = s.matches["0-0"], id = m[m.winner!]!;
    const time = (over: object) => {
      const el = document.createElement("div");
      Object.assign(m, over);
      el.innerHTML = renderPlayerCard(s, id, undefined, NOW);
      return el.querySelector(`.road[data-match="${m.id}"] .road-time`);
    };
    expect(time({})).not.toBeNull();
    expect(time({ status: "walkover" })).toBeNull();   // the feed's duration is still on it: not shown
    expect(time({ status: "finished", durationSec: null })).toBeNull();
    expect(time({ status: "live", durationSec: 1800, durationProvisional: true })).toBeNull();
    expect(time({ status: "scheduled", winner: null, score: null, durationSec: null })).toBeNull();
  });
  it("leaves out what isn't known instead of showing a dash", () => {
    const s = snap(0), id = s.matches["0-0"].p1!;
    Object.assign(s.players[id], { seed: null, ranking: null, elo: undefined, birthdate: null });
    const html = renderPlayerCard(s, id, undefined, NOW);
    for (const label of ["Seed", "Ranking", "Elo", "On court", "Age"]) expect(html).not.toContain(`<dt>${label}`);
  });
  it("says in words how an unseeded player got in, and never beside a seed", () => {
    const s = snap(0), id = s.matches["0-0"].p1!;
    Object.assign(s.players[id], { seed: null, entry: "LL" });
    expect(renderPlayerCard(s, id, undefined, NOW)).toContain("<dt>Entry</dt><dd>Lucky loser</dd>");
    Object.assign(s.players[id], { seed: 5 });
    expect(renderPlayerCard(s, id, undefined, NOW)).not.toContain("<dt>Entry");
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
