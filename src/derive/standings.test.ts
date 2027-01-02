import { describe, expect, it } from "vitest";
import { buildSunburst, type SunNode } from "./bracket";
import { matchInsight } from "./insight";
import { countryBreakdown, countsTime, cumulativeOnCourt, eloRank, longestMatches, seedProgress, timeLeaderboard, timeOnCourt } from "./standings";
import { player } from "../fixtures/entities";
import { makeSyntheticSnapshot } from "../fixtures/synthetic";

describe("timeOnCourt", () => {
  it("sums duration for finished matches", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 4, seed: 1 });
    const t = timeOnCourt(s);
    expect(t.get("p0")!.sec).toBeGreaterThan(0);
  });

  it("counts each counted match's duration for both players; gating excludes walkover/null", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 2 });
    // walkover: excluded by status even though it still has a duration
    s.matches["0-0"] = { ...s.matches["0-0"], status: "walkover" };
    // retired: counted, keeps its duration
    s.matches["0-1"] = { ...s.matches["0-1"], status: "retired" };
    // finished but null duration: excluded (unknown, not zero)
    s.matches["0-2"] = { ...s.matches["0-2"], durationSec: null };
    const t = timeOnCourt(s);
    const totalSec = [...t.values()].reduce((a, v) => a + v.sec, 0);
    // independent re-derivation of the rule: counted statuses with a known duration, ×2 players
    const expected = Object.values(s.matches).reduce((a, m) => {
      const counted = m.status === "finished" || m.status === "retired" || m.status === "live";
      return a + (counted && m.durationSec != null ? m.durationSec * 2 : 0);
    }, 0);
    expect(totalSec).toBe(expected);
  });

  it("flags live totals provisional", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 4, seed: 1 });
    const live = s.matches["0-1"];
    s.matches["0-1"] = { ...live, status: "live", winner: null, durationSec: 1800, durationProvisional: true };
    const t = timeOnCourt(s);
    expect(t.get(live.p1!)!.provisional).toBe(true);
  });
});

describe("timeOnCourt coverage", () => {
  it("marks a player complete only when every counted match has a duration", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3 });
    const t0 = timeOnCourt(s);
    for (const v of t0.values()) expect(v.complete).toBe(true);
    // unknown duration in one match → both its players become incomplete
    const m = s.matches["0-0"];
    s.matches["0-0"] = { ...m, durationSec: null };
    const t = timeOnCourt(s);
    expect(t.get(m.p1!)!.complete).toBe(false);
    expect(t.get(m.p2!)!.complete).toBe(false);
    // an uninvolved player keeps full coverage
    const other = s.matches["0-1"];
    expect(t.get(other.p1!)!.complete).toBe(true);
  });

  it("keeps an in-progress (null-duration) match's players on the board — provisional, not incomplete", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3 });
    const m = s.matches["0-0"];
    // a suspended / resumed match whose current on-court time isn't known yet (durationSec null)
    s.matches["0-0"] = { ...m, status: "suspended", winner: null, durationSec: null };
    const t = timeOnCourt(s);
    // unlike a FINISHED null-duration match (which flips complete=false and drops the player), an
    // in-progress one only marks the total provisional — the player keeps their completed prior rounds
    expect(t.get(m.p1!)!.complete).toBe(true);
    expect(t.get(m.p1!)!.provisional).toBe(true);
    expect(t.get(m.p2!)!.complete).toBe(true);
  });
});

describe("timeLeaderboard", () => {
  it("excludes players with partial duration coverage (their total would silently undercount)", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3 });
    const final = Object.values(s.matches).find((m) => m.roundIndex === 2)!;
    const champ = final.winner === "p1" ? final.p1! : final.p2!;
    s.matches[final.id] = { ...final, durationSec: null }; // champion's final: duration unknown
    const rows = timeLeaderboard(s, timeOnCourt(s), 50);
    expect(rows.some((r) => r.playerId === champ)).toBe(false); // sec > 0, but undercounted
    expect(rows.length).toBeGreaterThan(0); // fully-covered players still ranked
  });

  it("ranks players by descending time, caps at the limit, excludes zero-time", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 32, seed: 4 });
    const rows = timeLeaderboard(s, timeOnCourt(s), 5);
    expect(rows).toHaveLength(5);
    for (let i = 1; i < rows.length; i++) expect(rows[i].sec).toBeLessThanOrEqual(rows[i - 1].sec);
    for (const r of rows) {
      expect(r.sec).toBeGreaterThan(0);
      expect(r.name).toBe(s.players[r.playerId].name);
    }
  });

  it("carries the provisional flag through from live matches", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    const m = s.matches["0-0"];
    s.matches["0-0"] = { ...m, status: "live", winner: null, durationSec: 9999, durationProvisional: true };
    const rows = timeLeaderboard(s, timeOnCourt(s), 20);
    const liveRow = rows.find((r) => r.playerId === m.p1);
    expect(liveRow?.provisional).toBe(true);
  });

  it("excludes players with zero court time (e.g. a walkover loser)", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    const wo = s.matches["0-0"];
    // walkover with no duration: the loser played only this match → 0 counted time. The
    // walkover must go to the fixture's ORIGINAL winner — the original loser is the one
    // player guaranteed to have no later-round court time to leak into the assertion.
    s.matches["0-0"] = { ...wo, status: "walkover", durationSec: null };
    const time = timeOnCourt(s);
    expect(wo.winner).not.toBeNull(); // fail loudly (not vacuously) if the fixture ever leaves round 0 undecided
    const loser = wo.winner === "p1" ? wo.p2! : wo.p1!;
    expect(time.get(loser)!.sec).toBe(0);
    const rows = timeLeaderboard(s, time, 50);
    expect(rows.some((r) => r.playerId === loser)).toBe(false);
  });
});

describe("seedProgress", () => {
  it("lists the seeds in seed order, carries surface ELO, and flags ELO upsets", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 2 });
    // make the round-0 loser the higher-ELO favourite so their loss reads as an upset
    const m = s.matches["0-0"];
    const win = m.winner === "p1" ? m.p1! : m.p2!;
    const lose = m.winner === "p1" ? m.p2! : m.p1!;
    s.players[win] = { ...s.players[win], elo: { overall: 1800, hard: 1800, clay: 1800, grass: 1800 } };
    s.players[lose] = { ...s.players[lose], elo: { overall: 2000, hard: 2000, clay: 2000, grass: 2000 } };
    const out = seedProgress(s);
    expect(out.mode).toBe("seed");
    expect(out.total).toBe(8);       // all 8 in a draw of 8 are seeded
    expect(out.remaining).toBe(1);   // only the champion survives a completed draw
    expect(out.rows).toHaveLength(8);
    // seed-ascending ordering; the badge rank equals the seed number
    for (let i = 1; i < out.rows.length; i++) {
      expect(out.rows[i].seed!).toBeGreaterThan(out.rows[i - 1].seed!);
    }
    expect(out.rows[0]).toMatchObject({ rank: 1, seed: 1 });
    // each row carries the surface ELO (clay)
    const loser = out.rows.find((r) => r.playerId === lose)!;
    expect(loser.elo).toBe(2000); // clay ELO of the (overridden) favourite
    // the favourite who lost round 0 is out, reached nothing, and is flagged as an upset
    expect(loser).toMatchObject({ alive: false, roundReached: 0, upset: true });
    // the champion is alive and went furthest (log2(8) = 3 rounds)
    const champ = out.rows.find((r) => r.alive)!;
    expect(champ.roundReached).toBe(3);
  });

  it("elo sort ranks the top 32 by surface ELO (incl. unseeded) with the ELO position as the badge", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 2 });
    // unseed the last entrant and make it the strongest by clay ELO; the rest descend
    s.players["p7"] = { ...s.players["p7"], seed: null, elo: { overall: 2500, hard: 2500, clay: 2500, grass: 2500 } };
    for (let i = 0; i < 7; i++) {
      const e = 2000 - i * 10;
      s.players[`p${i}`] = { ...s.players[`p${i}`], elo: { overall: e, hard: e, clay: e, grass: e } };
    }
    const out = seedProgress(s, "elo");
    expect(out.mode).toBe("elo");
    expect(out.rows[0]).toMatchObject({ rank: 1, playerId: "p7", seed: null }); // strongest is unseeded
    for (let i = 1; i < out.rows.length; i++) {
      expect(out.rows[i].elo!).toBeLessThanOrEqual(out.rows[i - 1].elo!); // strictly descending ELO
    }
  });
});

describe("cumulativeOnCourt", () => {
  it("accumulates a player's match durations round by round (running total)", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3 });
    const cum = cumulativeOnCourt(s);
    // p0 plays match 0-0 in round 0 → through(0) is exactly that match's duration
    expect(cum.through("p0", 0)).toBe(s.matches["0-0"].durationSec ?? 0);
    // running total is non-decreasing across rounds
    expect(cum.through("p0", 1)).toBeGreaterThanOrEqual(cum.through("p0", 0));
    expect(cum.through("p0", 2)).toBeGreaterThanOrEqual(cum.through("p0", 1));
    // out-of-range round clamps to the final total
    expect(cum.through("p0", 99)).toBe(cum.through("p0", 2));
    expect(cum.max).toBeGreaterThan(0);
  });
  it("returns 0 for an unknown player", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    expect(cumulativeOnCourt(s).through("nobody", 0)).toBe(0);
  });
  it("gives the one match of a round as well: the step the running total took there", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3 });
    const cum = cumulativeOnCourt(s);
    const champ = s.matches["2-0"][s.matches["2-0"].winner!]!;
    for (let r = 0; r < 3; r++) {
      const played = Object.values(s.matches).find((m) => m.roundIndex === r && (m.p1 === champ || m.p2 === champ))!;
      expect(cum.inRound(champ, r)).toBe(played.durationSec);
      expect(cum.inRound(champ, r)).toBe(cum.through(champ, r) - (r ? cum.through(champ, r - 1) : 0));
    }
    expect(cum.inRound(champ, 99)).toBe(s.matches["2-0"].durationSec); // past the last round: the final
    // a first-round loser played nothing later, and a walkover has no time
    const out = s.matches["0-0"][s.matches["0-0"].winner === "p1" ? "p2" : "p1"]!;
    expect(cum.inRound(out, 1)).toBe(0);
    s.matches["0-0"] = { ...s.matches["0-0"], status: "walkover" };
    expect(cumulativeOnCourt(s).inRound(out, 0)).toBe(0);
    expect(cumulativeOnCourt(s).inRound("nobody", 0)).toBe(0);
  });
});

describe("longestMatches", () => {
  const s = () => makeSyntheticSnapshot({ tour: "ATP", drawSize: 16, seed: 4 });
  it("lists the matches played, longest first, ten at most, each with its round and its two family names", () => {
    const snap = s(), rows = longestMatches(snap);
    const all = Object.values(snap.matches).sort((a, b) => b.durationSec! - a.durationSec!);
    expect(rows).toHaveLength(10);
    expect(rows.map((r) => r.sec)).toEqual(all.slice(0, 10).map((m) => m.durationSec));
    const top = snap.matches[rows[0].matchId];
    expect(rows[0]).toEqual({
      matchId: top.id, roundIndex: top.roundIndex, sec: top.durationSec, provisional: false,
      names: [snap.players[top.p1!].name.split(" ").pop(), snap.players[top.p2!].name.split(" ").pop()],
    });
    expect(longestMatches(snap, 3)).toHaveLength(3);
  });
  it("leaves out a walkover, a match with no time on record, and one not over", () => {
    const snap = s(), [a, b, c] = longestMatches(snap).map((r) => r.matchId);
    snap.matches[a] = { ...snap.matches[a], status: "walkover" };
    snap.matches[b] = { ...snap.matches[b], durationSec: null };
    snap.matches[c] = { ...snap.matches[c], status: "live", winner: null };
    const ids = longestMatches(snap, 99).map((r) => r.matchId);
    expect(ids).toHaveLength(Object.keys(snap.matches).length - 3);
    for (const id of [a, b, c]) expect(ids).not.toContain(id);
  });
  it("keeps a retirement, and carries an estimate's mark", () => {
    const snap = s(), [a, b] = longestMatches(snap).map((r) => r.matchId);
    snap.matches[a] = { ...snap.matches[a], status: "retired" };
    snap.matches[b] = { ...snap.matches[b], durationProvisional: true };
    expect(longestMatches(snap).slice(0, 2)).toMatchObject([{ matchId: a, provisional: false }, { matchId: b, provisional: true }]);
  });
  it("is empty for a draw nobody has played in", () => {
    expect(longestMatches(makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1, completedRounds: 0 }))).toEqual([]);
  });
});

describe("countryBreakdown", () => {
  it("groups players by country with entrants + still-in counts, ranked", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    // force two known countries
    const ids = Object.keys(s.players);
    ids.forEach((id, i) => { s.players[id] = { ...s.players[id], country: i < 5 ? "ESP" : "FRA" }; });
    const rows = countryBreakdown(s);
    const esp = rows.find((r) => r.country === "ESP")!;
    expect(esp.entrants).toBe(5);
    // the draw is complete, so only the champion's country has anyone left
    expect(rows.map((r) => r.stillIn)).toEqual([1, 0]);
    expect(esp.players.length).toBe(5);
    // ranked by stillIn desc then entrants desc
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1], b = rows[i];
      expect(a.stillIn > b.stillIn || (a.stillIn === b.stillIn && a.entrants >= b.entrants)).toBe(true);
    }
  });

  it("ignores SofaScore placeholder future-slot teams (no phantom '—' nation)", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    Object.keys(s.players).forEach((id) => { s.players[id] = { ...s.players[id], country: "ESP" }; });
    // A placeholder occupies only later-round slots (never a round-0 match) and has no country —
    // exactly the "R16P1"/"Qf1" teams SofaScore seeds for the unresolved bracket.
    s.players["ph-r16p1"] = player("ph-r16p1", { name: "R16P1", sofaSlug: "r16p1" });

    const rows = countryBreakdown(s);

    expect(rows.find((r) => r.country === "—")).toBeUndefined();      // placeholder not counted
    expect(rows.find((r) => r.country === "ESP")!.entrants).toBe(8);  // only the 8 real entrants
  });

  it("counts a real entrant whose first-round block is absent from the source data", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    Object.keys(s.players).forEach((id) => { s.players[id] = { ...s.players[id], country: "ESP" }; });
    // SofaScore sometimes drops a real player's first-round block, so they surface only from a later
    // round (e.g. Federer at 2014 Roland Garros). Unlike a placeholder they carry a country / seed /
    // ranking, so they must still be counted — never silently dropped from the Nations panel.
    s.players.fed = player("fed", { name: "Roger Federer", country: "CHE", seed: 4, ranking: 4 });

    const rows = countryBreakdown(s);

    expect(rows.find((r) => r.country === "CHE")!.entrants).toBe(1); // missing-from-round-0 real entrant kept
    expect(rows.find((r) => r.country === "ESP")!.entrants).toBe(8);
  });

  it("ignores a placeholder embedded in a round-0 slot (2023 Australian Open shape)", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    Object.keys(s.players).forEach((id) => { s.players[id] = { ...s.players[id], country: "ESP" }; });
    // A malformed payload dropped a synthetic "R64Pn" team into a real first-round slot. Unlike the
    // earlier test (placeholder never in a match), this one occupies a round-0 slot, so the
    // first-round fingerprint alone would let it through — only the placeholder check excludes it.
    s.players["ph-r64p1"] = player("ph-r64p1", { name: "R64P1", sofaSlug: "r64p1" });
    s.matches["0-0"] = { ...s.matches["0-0"], p2: "ph-r64p1" };

    const rows = countryBreakdown(s);

    expect(rows.find((r) => r.country === "—")).toBeUndefined();      // no phantom nation
    expect(rows.find((r) => r.country === "ESP")!.entrants).toBe(8);  // 8 real players, placeholder dropped
  });
});

describe("suspended-match handling", () => {
  const flat = (n: SunNode): SunNode[] => [n, ...n.children.flatMap(flat)];

  it("marks a suspended match's node suspended (not live) in the sunburst tree", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1, completedRounds: 0 });
    s.matches["0-0"] = { ...s.matches["0-0"], status: "suspended", winner: null };
    const susp = flat(buildSunburst(s)).filter((n) => n.suspended);
    expect(susp.length).toBeGreaterThan(0);
    expect(susp.every((n) => n.matchId === "0-0" && !n.live)).toBe(true);
  });

  it("counts a suspended match's time as provisional, like a live one", () => {
    expect(countsTime({ status: "suspended" } as any)).toEqual({ count: true, provisional: true });
  });

  it("badges a finished match that spanned a suspension", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    s.matches["0-0"] = { ...s.matches["0-0"], wasSuspended: true };
    const ins = matchInsight(s, s.matches["0-0"], 1_700_000_000);
    expect(ins.badges).toContain("Suspended");
  });

  it("treats a locally-healed (estimated) finished duration as provisional, a measured one as final", () => {
    expect(countsTime({ status: "finished", durationProvisional: true } as any)).toEqual({ count: true, provisional: true });
    expect(countsTime({ status: "finished", durationProvisional: false } as any)).toEqual({ count: true, provisional: false });
  });

  it("does not mint a Marathon badge off a provisional (healed) suspension estimate, and ranks it provisional", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    // a finished match whose >3h duration is a suspension-healed ESTIMATE, not measured minutes
    s.matches["0-0"] = { ...s.matches["0-0"], status: "finished", durationSec: 12000, durationProvisional: true, wasSuspended: true };
    const ins = matchInsight(s, s.matches["0-0"], 1_700_000_000);
    expect(ins.badges).not.toContain("Marathon"); // an estimate is not a confirmed marathon
    expect(ins.badges).toContain("Suspended");
    // and the estimate carries a provisional total (the `*`) rather than ranking as measured
    expect(timeOnCourt(s).get(s.matches["0-0"].p1!)!.provisional).toBe(true);
  });
});

describe("standings edge cases", () => {
  it("ranks equal ELOs by id, and calls losing to an equal no upset", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 4, seed: 1 });
    s.players = Object.fromEntries(Object.entries(s.players).reverse());
    for (const p of Object.values(s.players)) p.elo = { overall: 1800, hard: 1800, clay: 1800, grass: 1800 };
    expect([...eloRank(s).keys()]).toEqual(["p0", "p1", "p2", "p3"]);
    expect(seedProgress(s).rows.some((r) => r.upset)).toBe(false);
  });
  it("credits a match's time to both players, and reads a round before the first as the first", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3 });
    const { p1, p2, durationSec } = s.matches["0-0"];
    const time = cumulativeOnCourt(s);
    expect([time.through(p1!, 0), time.through(p2!, 0), time.through(p2!, -1)]).toEqual([durationSec, durationSec, durationSec]);
  });
});
