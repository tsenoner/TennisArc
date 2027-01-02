import { describe, expect, it } from "vitest";
import { fromSide, knownPlayer, matchInsight, openSlotName, scoreLine } from "./insight";
import { player } from "../fixtures/entities";
import { makeSyntheticSnapshot } from "../fixtures/synthetic";
import { surname } from "./player";

describe("matchInsight", () => {
  it("derives upset + comeback + tiebreak badges, and who the ratings favoured", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 4, seed: 1 });
    const m = s.matches["0-0"];
    const win = m.winner === "p1" ? m.p1! : m.p2!;
    const lose = m.winner === "p1" ? m.p2! : m.p1!;
    s.players[win] = { ...s.players[win], elo: { overall: 1800, hard: 1800, clay: 1800, grass: 1800 } };
    s.players[lose] = { ...s.players[lose], elo: { overall: 2000, hard: 2000, clay: 2000, grass: 2000 } };
    // winner dropped the first set, then a tiebreak set
    s.matches["0-0"] = { ...m, score: [{ p1: 4, p2: 6 }, { p1: 7, p2: 6, tb: 5 }, { p1: 6, p2: 3 }] };
    if (m.winner === "p2") s.matches["0-0"].score = [{ p1: 6, p2: 4 }, { p1: 6, p2: 7, tb: 5 }, { p1: 3, p2: 6 }];
    const ins = matchInsight(s, s.matches["0-0"], 1_700_000_000);
    expect(ins.upset).toBe(true);
    expect(ins.badges).toContain("From a set down");
    expect(ins.badges.some((b) => /tiebreak/.test(b))).toBe(true);
    expect(ins.favourite).toEqual({ side: m.winner === "p1" ? "p2" : "p1", pct: 76 }); // 2000 v 1800
  });
});

describe("matchInsight — scheduled", () => {
  const NOW = 1_700_000_000;

  it("uses the passed wall-clock now — a stale generatedAt never gates the display", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1, completedRounds: 0 });
    s.generatedAt = new Date((NOW - 12 * 3600) * 1000).toISOString(); // half-day-old snapshot
    s.matches["0-0"] = { ...s.matches["0-0"], status: "scheduled", winner: null,
      scheduledStart: NOW + 2 * 3600, scheduledPrecise: true, scheduledCourt: "Centre Court" };
    expect(matchInsight(s, s.matches["0-0"], NOW).scheduled)
      .toEqual({ start: NOW + 2 * 3600, court: "Centre Court" });
  });

  it("surfaces a far-future placeholder date as coarse", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1, completedRounds: 0 });
    s.matches["0-0"] = { ...s.matches["0-0"], status: "scheduled", winner: null, scheduledStart: NOW + 5 * 86400 };
    expect(matchInsight(s, s.matches["0-0"], NOW).scheduled)
      .toEqual({ start: NOW + 5 * 86400, court: null });
  });
});

describe("matchInsight — venue day and live", () => {
  it("hides a nominal slot once the venue's day is over, and reports live only for a live match", () => {
    const noon = Date.UTC(2026, 5, 15, 12) / 1000;
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1, completedRounds: 0 });
    s.tournament.slam = "australian-open"; // midnight in Melbourne is 14:00 UTC
    Object.assign(s.matches["0-0"], { scheduledStart: noon, flash: { id: "f", homeIsP1: false } });
    const at = (sec: number) => matchInsight(s, s.matches["0-0"], sec);
    expect(at(noon).scheduled).not.toBeNull();
    expect(at(noon + 3 * 3600).scheduled).toBeNull();
    expect(at(noon).live).toBeNull();
    s.matches["0-0"].status = "live";
    expect(at(noon).live).not.toBeNull();
  });
});

describe("matchInsight — a match cut short, or a status that lags", () => {
  const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 4, seed: 1 });
  const badges = (o: object) => matchInsight(s, { ...s.matches["0-0"], winner: "p1", ...o }, 0).badges;
  it("counts no unfinished set as won: neither a comeback nor straight sets", () => {
    expect(badges({ status: "retired", score: [{ p1: 6, p2: 4 }, { p1: 3, p2: 1 }] })).toEqual([]);
    expect(badges({ status: "retired", score: [{ p1: 1, p2: 3 }] })).toEqual([]);
    expect(badges({ status: "finished", score: [{ p1: 6, p2: 4 }, { p1: 6, p2: 1 }] })).toEqual(["Straight sets"]);
  });
  it("calls only a match played to its end an upset, a comeback or a straight-sets win", () => {
    const m = s.matches["0-0"], lost = m.winner === "p1" ? "p2" : "p1";
    const rated = structuredClone(s);
    rated.players[m[m.winner!]!].elo = { overall: 1800, hard: 1800, clay: 1800, grass: 1800 };
    rated.players[m[lost]!].elo = { overall: 2000, hard: 2000, clay: 2000, grass: 2000 };
    const flip = (score: { p1: number; p2: number }[]) => (m.winner === "p1" ? score : score.map((x) => ({ p1: x.p2, p2: x.p1 })));
    const straight = flip([{ p1: 6, p2: 4 }, { p1: 6, p2: 3 }]), behind = flip([{ p1: 4, p2: 6 }, { p1: 6, p2: 3 }, { p1: 2, p2: 0 }]);
    const ins = (o: object) => matchInsight(rated, { ...m, ...o }, 0);
    expect(ins({ status: "finished", score: straight })).toMatchObject({ upset: true, badges: ["Straight sets"] });
    expect(ins({ status: "retired", score: straight })).toMatchObject({ upset: false, badges: [] }); // stopped before a third set
    expect(ins({ status: "retired", score: behind })).toMatchObject({ upset: false, badges: [] });
    expect(ins({ status: "walkover", score: null })).toMatchObject({ upset: false, badges: [] });
    expect(ins({ status: "retired", score: straight }).favourite).toEqual({ side: lost, pct: 76 }); // the rating is still a fact
    expect(ins({ status: "live", score: straight })).toMatchObject({ status: "finished", upset: true }); // a lagging status is a result
  });
  it("keeps nothing of a walkover that would read as play: no sets, no time, no counts, whatever a feed sent along", () => {
    const m = s.matches["0-0"];
    const sent = { score: [{ p1: 7, p2: 6, tb: 7, tb2: 3 }, { p1: 0, p2: 0 }], durationSec: 11000, durationProvisional: false,
      stats: { aces: [3, 1] as [number, number], doubleFaults: [0, 2] as [number, number] } };
    const ins = matchInsight(s, { ...m, ...sent, status: "walkover" }, 0);
    expect(ins).toMatchObject({ status: "walkover", winner: m.winner, score: null, durationSec: null, durationProvisional: false, aces: null, doubleFaults: null, badges: [] });
    expect(fromSide(s, { ...m, ...sent, status: "walkover" }, m.p1, 0).score).toBe("");
    // a retirement was played: it keeps all of it
    const ret = matchInsight(s, { ...m, ...sent, status: "retired" }, 0);
    expect(ret).toMatchObject({ score: sent.score, durationSec: 11000, aces: [3, 1], badges: ["1 tiebreak", "Marathon"] });
    expect(fromSide(s, { ...m, ...sent, status: "retired" }, m.p1, 0).score).toBe("7-6(3) 0-0");
  });
  it("reads as finished once it has a winner, whatever the status still says", () => {
    const m = { ...s.matches["0-0"], winner: "p1" as const, status: "live" as const, flash: { id: "f", homeIsP1: true } };
    expect(matchInsight(s, m, 0)).toMatchObject({ status: "finished", live: null });
  });
});

describe("matchInsight — favourite", () => {
  it("is unknown, and so is an upset, when either player has no rating", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 4, seed: 1 });
    delete (s.players[s.matches["0-0"].p1!] as { elo?: unknown }).elo;
    const ins = matchInsight(s, s.matches["0-0"], 1_700_000_000);
    expect(ins.favourite).toBeNull();
    expect(ins.upset).toBe(false);
  });
});

describe("scoreLine", () => {
  it("reads from either side, bracketing the tiebreak loser's points", () => {
    const score = [{ p1: 6, p2: 4 }, { p1: 6, p2: 7, tb: 5 }];
    expect(scoreLine(score, "p1")).toBe("6-4 6-7(5)");
    expect(scoreLine(score, "p2")).toBe("4-6 7-6(5)");
    expect(scoreLine(null, "p1")).toBe("");
  });
});

describe("a slot nobody holds yet", () => {
  const draw = () => makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3, completedRounds: 0 });
  const last = (s: ReturnType<typeof draw>, id: string | null) => surname(s.players[id!].name);

  it("is named after the match that feeds it: the first feeder by slot is player 1's, the second player 2's", () => {
    const s = draw(), sf = s.matches["1-1"], [a, b] = [s.matches["0-2"], s.matches["0-3"]];
    expect([a.nextMatchId, b.nextMatchId]).toEqual([sf.id, sf.id]); // the fixture's own wiring, not an assumption
    expect(openSlotName(s, sf, "p1")).toBe(`Winner of ${last(s, a.p1)} v ${last(s, a.p2)}`);
    expect(openSlotName(s, sf, "p2")).toBe(`Winner of ${last(s, b.p1)} v ${last(s, b.p2)}`);
    expect(matchInsight(s, sf, 0)).toMatchObject({ p1: { id: null, name: openSlotName(s, sf, "p1"), country: "", seed: null } });
  });
  it("names the one feeder that is known first, and falls back to 'To be decided' when neither is", () => {
    const s = draw(), sf = s.matches["1-1"], b = s.matches["0-3"];
    const known = last(s, b.p2);
    b.p1 = null;
    expect(openSlotName(s, sf, "p2")).toBe(`Winner of ${known} v to be decided`);
    b.p2 = null;
    expect(openSlotName(s, sf, "p2")).toBe("To be decided");
    expect(openSlotName(s, s.matches["2-0"], "p1")).toBe("To be decided"); // the final: its semifinal is empty
    expect(openSlotName(s, s.matches["0-0"], "p1")).toBe("To be decided"); // a first-round slot has no feeder
  });
  it("goes by slot order, not by the order the matches are stored in", () => {
    const s = draw(), sf = s.matches["1-0"], want = [openSlotName(s, sf, "p1"), openSlotName(s, sf, "p2")];
    s.matches = Object.fromEntries(Object.entries(s.matches).reverse());
    expect([openSlotName(s, sf, "p1"), openSlotName(s, sf, "p2")]).toEqual(want);
    expect(want[0]).not.toBe(want[1]);
  });
  it("never prints a stand-in as a person: on the card, in a feeder's name, or as a rival", () => {
    const s = draw(), m = s.matches["0-2"], real = m.p1!;
    for (const name of ["R64P3", "QF2", "WSF1", "Qualifier", "TBD", "Bye", "Lucky Loser"]) {
      s.players.ghost = player("ghost", { name });
      m.p2 = "ghost";
      expect(knownPlayer(s, "ghost")).toBeNull();
      expect(matchInsight(s, m, 0).p2).toEqual({ id: null, name: "To be decided", short: "To be decided", country: "", seed: null, entry: null });
      expect(openSlotName(s, s.matches["1-1"], "p1")).toBe(`Winner of ${last(s, real)} v to be decided`);
      expect(fromSide(s, m, real, 0).rival).toBeUndefined();
    }
    // a real player is never dropped for their name: anything else known about them makes them a person
    s.players.ghost = player("ghost", { name: "Bye", country: "KOR" });
    expect(knownPlayer(s, "ghost")?.name).toBe("Bye");
    expect(knownPlayer(s, null)).toBeNull();
    expect(knownPlayer(s, "nobody")).toBeNull();
  });
});

describe("matchInsight — time on court in the whole draw", () => {
  // every expectation is read off the fixture: its durations come from one seeded stream
  const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3 });
  const sec = (id: string) => s.matches[id].durationSec!;
  const court = (id: string, over: object = {}, snap = s) =>
    matchInsight(snap, { ...snap.matches[id], ...over }, 0).courtTime;
  /** The match a side of `id` came through in the round before. */
  const feeder = (id: string, side: "p1" | "p2") =>
    Object.values(s.matches).find((m) => m.nextMatchId === id && (m.p1 === s.matches[id][side] || m.p2 === s.matches[id][side]))!;

  it("a played match: each side's time through it, its own length included", () => {
    expect(court("0-0")).toEqual({ before: false, p1: { sec: sec("0-0"), provisional: false }, p2: { sec: sec("0-0"), provisional: false } });
    const [a, b] = [feeder("1-0", "p1"), feeder("1-0", "p2")];
    expect(court("1-0")).toEqual({
      before: false,
      p1: { sec: a.durationSec! + sec("1-0"), provisional: false }, p2: { sec: b.durationSec! + sec("1-0"), provisional: false },
    });
  });
  it("a match still to come: each side's time before it", () => {
    const [a, b] = [feeder("1-0", "p1"), feeder("1-0", "p2")];
    expect(court("1-0", { status: "scheduled", winner: null, score: null, durationSec: null })).toEqual({
      before: true, p1: { sec: a.durationSec!, provisional: false }, p2: { sec: b.durationSec!, provisional: false },
    });
  });
  it("a first-round match still to come has nothing to say: nobody has played", () => {
    expect(court("0-0", { status: "scheduled", winner: null, score: null, durationSec: null })).toBeNull();
    expect(court("0-0", { status: "notstarted", winner: null, score: null, durationSec: null })).toBeNull();
  });
  it("a walkover adds nothing, whatever a feed sent along: no set minutes on its card, no time on anyone's line", () => {
    const walked = structuredClone(s), a = feeder("1-0", "p1"), b = feeder("1-0", "p2");
    // the feeder of one side, recorded as a walkover with a length and set minutes still on it
    walked.matches[a.id] = { ...walked.matches[a.id], status: "walkover", durationSec: 5000, setSec: [2500, 2500], wasSuspended: false };
    const own = matchInsight(walked, walked.matches[a.id], 0);
    expect(own).toMatchObject({ status: "walkover", score: null, durationSec: null, setSec: null, courtTime: null });
    // the next match's line counts the time that was played and nothing of the walkover
    expect(court("1-0", {}, walked)).toEqual({
      before: false, p1: { sec: sec("1-0"), provisional: false }, p2: { sec: b.durationSec! + sec("1-0"), provisional: false },
    });
    // a retirement with the same on it was played: its minutes stand
    walked.matches[a.id] = { ...walked.matches[a.id], status: "retired" };
    expect(matchInsight(walked, walked.matches[a.id], 0)).toMatchObject({ durationSec: 5000, setSec: walked.matches[a.id].score!.length === 2 ? [2500, 2500] : null });
    expect(court("1-0", {}, walked)!.p1).toEqual({ sec: 5000 + sec("1-0"), provisional: false });
  });
  it("leaves out a side with no time: one who came through on a walkover, or a slot nobody holds", () => {
    const upcoming = { status: "scheduled", winner: null, score: null, durationSec: null } as const;
    const walked = structuredClone(s), a = feeder("1-0", "p1");
    walked.matches[a.id] = { ...walked.matches[a.id], status: "walkover", durationSec: null, score: null };
    const got = court("1-0", upcoming, walked)!;
    expect(got.p1).toBeNull();
    expect(got.p2).toEqual({ sec: feeder("1-0", "p2").durationSec!, provisional: false });
    expect(court("1-0", { ...upcoming, p1: null })!.p1).toBeNull();
    // both on a walkover: no line at all
    const b = feeder("1-0", "p2");
    walked.matches[b.id] = { ...walked.matches[b.id], status: "walkover", durationSec: null, score: null };
    expect(court("1-0", upcoming, walked)).toBeNull();
  });
  it("marks a sum provisional from the round of the estimate on, and not before it", () => {
    const est = structuredClone(s), a = feeder("1-0", "p1");
    est.matches[a.id] = { ...est.matches[a.id], durationProvisional: true };
    expect(court("1-0", {}, est)).toMatchObject({ p1: { provisional: true }, p2: { provisional: false } });
    const late = structuredClone(s);
    late.matches["1-0"] = { ...late.matches["1-0"], durationProvisional: true };
    expect(court(a.id, {}, late)).toMatchObject({ p1: { provisional: false }, p2: { provisional: false } });
    expect(court("1-0", {}, late)).toMatchObject({ p1: { provisional: true }, p2: { provisional: true } });
  });
  it("a match in play counts as it stands, and is provisional", () => {
    const live = structuredClone(s), a = feeder("1-0", "p1");
    live.matches["1-0"] = { ...live.matches["1-0"], status: "live", winner: null, durationSec: 1800, durationProvisional: true };
    expect(court("1-0", {}, live)).toMatchObject({ before: false, p1: { sec: a.durationSec! + 1800, provisional: true } });
  });
  it("says nothing of a side whose sum would undercount: a played match of theirs has no time on record", () => {
    const gap = structuredClone(s), a = feeder("1-0", "p1");
    gap.matches[a.id] = { ...gap.matches[a.id], durationSec: null };
    const got = court("1-0", {}, gap)!;
    expect(got.p1).toBeNull();
    expect(got.p2).not.toBeNull();
  });
});
