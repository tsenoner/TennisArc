import { describe, expect, it } from "vitest";
import { ancestorId, buildSunburst, labelAnchors, nodeAt, parentId, quarterOwners, roundAbbrev, sectionName, sectionOf, type SunNode, matchNodeId, siblingId } from "./bracket";
import { makeSyntheticSnapshot } from "../fixtures/synthetic";
import { winnerId } from "../model";

describe("buildSunburst", () => {
  it("roots at the champion and has the draw size as leaves", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3 });
    const root = buildSunburst(s);
    expect(root.depth).toBe(0);
    // champion = winner of the final
    const final = Object.values(s.matches).find((m) => m.nextMatchId === null)!;
    expect(root.occupant).toBe(winnerId(final));
    // leaves = 8 entrants
    const leaves: string[] = [];
    const walk = (n: typeof root) => n.children.length ? n.children.forEach(walk) : leaves.push(n.id);
    walk(root);
    expect(leaves).toHaveLength(8);
  });

  it("assigns a stable unique id per node and links each non-leaf to a match", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 4, seed: 2 });
    const root = buildSunburst(s);
    const ids = new Set<string>();
    const walk = (n: typeof root) => { ids.add(n.id); n.children.forEach(walk); };
    walk(root);
    // 4-draw: champion(1) + finalists(2) + entrants(4) = 7 nodes
    expect(ids.size).toBe(7);
    expect(root.matchId).toBe(Object.values(s.matches).find((m) => m.nextMatchId === null)!.id);
  });

  it("projects the top seed to the title when no results are in yet", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 5, completedRounds: 0 });
    const root = buildSunburst(s);
    expect(root.projected).toBe(true);
    expect(root.occupant).toBe("p0"); // seed 1 / ranking 1 wins every projected match
    // leaves (entrants) are known, not projected
    const leaf = (n: typeof root): typeof root => (n.children.length ? leaf(n.children[0]) : n);
    expect(leaf(root).projected).toBe(false);
  });

  it("flags the node of a live match (so it colours by live time, not pending grey)", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1, completedRounds: 0 });
    s.matches["0-1"] = { ...s.matches["0-1"], status: "live", winner: null, durationSec: 1800, durationProvisional: true };
    const find = (n: SunNode): SunNode | undefined =>
      n.matchId === "0-1" && n.children.length ? n : n.children.map(find).find(Boolean);
    expect(find(buildSunburst(s))?.live).toBe(true);
    // a scheduled sibling match's node is not live
    const find00 = (n: SunNode): SunNode | undefined =>
      n.matchId === "0-0" && n.children.length ? n : n.children.map(find00).find(Boolean);
    expect(find00(buildSunburst(s))?.live).toBe(false);
  });

  it("does not flag a node live when the match already has a decided winner (data-lag guard)", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1, completedRounds: 0 });
    // winner set while status still reads "live" — must resolve to decided (projected:false), NOT live
    s.matches["0-1"] = { ...s.matches["0-1"], status: "live", winner: "p1" };
    const find = (n: SunNode): SunNode | undefined =>
      n.matchId === "0-1" && n.children.length ? n : n.children.map(find).find(Boolean);
    const node = find(buildSunburst(s));
    expect(node?.live).toBe(false);
    expect(node?.projected).toBe(false);
  });
});

describe("labelAnchors", () => {
  it("labels the champion once at the root and never repeats a player", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 2 });
    const root = buildSunburst(s);
    const anchors = labelAnchors(root);
    expect(anchors.has(root.id)).toBe(true); // champion labelled at centre
    // a player advancing into the next decided round is NOT anchored on the outer arc
    const advancing = root.children.find((c) => c.occupant === root.occupant)!;
    expect(anchors.has(advancing.id)).toBe(false);
    // every decided occupant appears exactly once across the anchor set
    const seen = new Map<string, number>();
    const walk = (n: typeof root) => {
      if (anchors.has(n.id) && n.occupant) seen.set(n.occupant, (seen.get(n.occupant) ?? 0) + 1);
      n.children.forEach(walk);
    };
    walk(root);
    for (const count of seen.values()) expect(count).toBe(1);
  });

  it("does not anchor projected (undecided) arcs", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 5, completedRounds: 0 });
    const root = buildSunburst(s);
    expect(labelAnchors(root).has(root.id)).toBe(false); // champion is projected → no anchor
  });
});

describe("sectionName", () => {
  const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 32, seed: 7 });
  const root = buildSunburst(s);

  it("names the halves in draw-sheet language (r.0 = top of the sheet)", () => {
    expect(sectionName(s, root, "r.0")).toEqual({ title: "Top half", short: "Top half" });
    expect(sectionName(s, root, "r.1").title).toBe("Bottom half");
  });

  it("names a quarter for its DRAWN top seed, not its current occupant", () => {
    // owner = min seed among the quarter's entrants (p0..p7 → seed 1), whoever leads it now
    expect(sectionName(s, root, "r.0.0").title).toBe("0's quarter");   // "Player 0", seed 1
    expect(sectionName(s, root, "r.0.0").short).toBe("0");
    expect(sectionName(s, root, "r.1.1").title).toBe("24's quarter");  // "Player 24", seed 25
  });

  it("names a deeper section by its round, and an ownerless quarter by its number", () => {
    // depth 3 in a 32-draw is a Round-of-16 node, occupant or not
    expect(sectionName(s, root, "r.0.0.0").title).toBe("R16 section");
    // an all-TBD quarter (every drawn slot unknown) has no owner: it goes by its number, as its corner does
    const blank = structuredClone(root);
    const strip = (n: typeof root) => { n.occupant = null; n.children.forEach(strip); };
    strip(blank.children[0].children[0]);
    expect(sectionName(s, blank, "r.0.0")).toMatchObject({ title: "Quarter 1", short: "Quarter 1" });
  });

  it("returns 'Full draw' for the root and '' for ids that don't resolve", () => {
    expect(sectionName(s, root, "r").title).toBe("Full draw");
    expect(sectionName(s, root, "r.7.7").title).toBe("");
    expect(sectionName(s, root, "x.0").title).toBe("");
  });

  it("roundAbbrev (moved here from render) keeps its abbreviations", () => {
    expect(roundAbbrev(0, s.rounds)).toBe("R32");
    expect(roundAbbrev(2, s.rounds)).toBe("QF");
    expect(roundAbbrev(5, s.rounds)).toBe("Champion");
  });
});

describe("quarterOwners", () => {
  // synthetic 32-draw: entrants p0..p31 in draw order, seed i+1, ranking i+1 —
  // quarters hold p0-7 / p8-15 / p16-23 / p24-31 (TR r.0.0, BR r.0.1, BL r.1.0, TL r.1.1)
  it("crowns the drawn top seed of each quarter, in TR/BR/BL/TL node order", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 32, seed: 7 });
    const owners = quarterOwners(s, buildSunburst(s));
    expect(owners.map((o) => o.nodeId)).toEqual(["r.0.0", "r.0.1", "r.1.0", "r.1.1"]);
    expect(owners.map((o) => o.playerId)).toEqual(["p0", "p8", "p16", "p24"]);
    expect(owners.map((o) => o.seed)).toEqual([1, 9, 17, 25]);
  });

  it("keeps an eliminated owner, flagged out (the label dims; the name stays)", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 32, seed: 7 });
    s.matches["0-0"] = { ...s.matches["0-0"], winner: "p2" }; // seed 1 (p0) falls in round 0
    const owners = quarterOwners(s, buildSunburst(s));
    expect(owners[0]).toMatchObject({ playerId: "p0", seed: 1, out: true });
  });

  it("breaks a seed tie by better ranking", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 32, seed: 7 });
    s.players["p0"] = { ...s.players["p0"], seed: null };          // vacate seed 1
    s.players["p3"] = { ...s.players["p3"], seed: 2, ranking: 1 }; // ties p1's seed 2, better rank
    const owners = quarterOwners(s, buildSunburst(s));
    expect(owners[0]).toMatchObject({ playerId: "p3", seed: 2 });
  });

  it("falls back to the best-ranked entrant in a seedless quarter", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 32, seed: 7 });
    for (let i = 0; i < 8; i++) s.players[`p${i}`] = { ...s.players[`p${i}`], seed: null };
    s.players["p0"] = { ...s.players["p0"], ranking: 50 };          // demote the natural first
    const owners = quarterOwners(s, buildSunburst(s));
    expect(owners[0]).toMatchObject({ playerId: "p1", seed: null }); // ranking 2 leads the seedless quarter
  });

  it("owns nothing in an all-TBD quarter (caption-only label, the others still resolve)", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 32, seed: 7, completedRounds: 0 });
    // blank the TR quarter's drawn slots: round-0 matches 0-0..0-3 feed QF 0 (players p0..p7)
    for (const id of ["0-0", "0-1", "0-2", "0-3"]) s.matches[id] = { ...s.matches[id], p1: null, p2: null };
    const owners = quarterOwners(s, buildSunburst(s));
    expect(owners[0]).toMatchObject({ playerId: null, seed: null, out: false });
    expect(owners[1].playerId).toBe("p8");
  });

  it("is empty when the draw has no quarter structure (fewer than 3 rounds)", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 4, seed: 1 });
    expect(quarterOwners(s, buildSunburst(s))).toEqual([]);
  });
});

describe("nodeAt / parentId", () => {
  const tree = buildSunburst(makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 }));
  it("walks a path id to its node", () => {
    expect(nodeAt(tree, "r")).toBe(tree);
    expect(nodeAt(tree, "r.1.0")).toBe(tree.children[1].children[0]);
  });
  it("is undefined for ids the draw doesn't have", () => {
    for (const id of ["", "x", "x.0", "r.2", "r.0.0.0.0.0", "r.foo"]) expect(nodeAt(tree, id), id).toBeUndefined();
  });
  it("names the ancestor at a depth, and the node itself when it is no deeper", () => {
    expect(ancestorId("r.1.0.1", 2)).toBe("r.1.0");
    expect(ancestorId("r.1.0.1", 0)).toBe("r");
    expect(ancestorId("r.1", 4)).toBe("r.1");
  });
  it("names the enclosing section, and nothing above the root", () => {
    expect(parentId("r.1.0")).toBe("r.1");
    expect(parentId("r")).toBe("");
  });
});

describe("bracket edge cases", () => {
  it("takes the draw order from slot, not from the order matches appear in the payload", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3 });
    const reversed = { ...s, matches: Object.fromEntries(Object.entries(s.matches).reverse()) };
    expect(buildSunburst(reversed)).toEqual(buildSunburst(s));
  });
  it("never marks a decided match suspended", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    s.matches["0-0"].status = "suspended"; // it keeps its winner
    const anySuspended = (n: SunNode): boolean => n.suspended || n.children.some(anySuspended);
    expect(anySuspended(buildSunburst(s))).toBe(false);
  });
  it("titles a single slot with the player's surname", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 4, seed: 1 });
    s.players.p0.name = "Jannik Sinner";
    expect(sectionName(s, buildSunburst(s), "r.0.0").title).toBe("Sinner");
  });
});

describe("the match an arc stands for", () => {
  it("is the one its player plays in that ring's round; an open slot has only its own", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3, completedRounds: 1 });
    const root = buildSunburst(s);
    const walk = (n: SunNode, parent?: SunNode): void => {
      expect(n.opens, n.id).toBe(parent && !n.projected ? parent.matchId : n.matchId);
      n.children.forEach((c) => walk(c, n));
    };
    walk(root);
    // so the two players of a match open it, from the same ring
    const [a, b] = root.children[0].children[0].children;
    expect(a.opens).toBe(b.opens);
    expect([s.matches[a.opens].p1, s.matches[a.opens].p2].sort()).toEqual([a.occupant, b.occupant].sort());
  });
});

describe("a result the next match doesn't list yet", () => {
  it("keeps the winner's arc on the match they won, until the next one names them", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3, completedRounds: 1 });
    const semi = Object.values(s.matches).find((m) => s.matches[m.nextMatchId ?? ""]?.nextMatchId === null)!;
    const won = Object.values(s.matches).find((m) => m.nextMatchId === semi.id && winnerId(m) === semi.p1)!;
    const lagging = { ...s, matches: { ...s.matches, [semi.id]: { ...semi, p1: null } } }; // as a live result leaves it
    const arc = (snap: typeof s) => nodeAt(buildSunburst(snap), matchNodeId(buildSunburst(snap), won.id))!;
    expect(arc(s).opens).toBe(semi.id);
    expect(arc(lagging).opens).toBe(won.id);
  });
});

describe("sectionOf", () => {
  it("is the match's own part of the draw, down to one with three rounds in it", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 128, seed: 3 });
    const root = buildSunburst(s);
    const at = (id: string) => sectionOf(s, root, nodeAt(root, id)!.matchId);
    expect(at("r")).toBe("r");                         // the final: the whole draw
    expect(at("r.1.0")).toBe("r.1.0");                 // a quarterfinal: its quarter
    expect(at("r.1.0.1.0")).toBe("r.1.0.1.0");         // a last-16 match: its eight players
    expect(at("r.1.0.1.0.1.1")).toBe("r.1.0.1.0");     // a first-round match: the same eight, not two
  });
  it("never goes past the quarters of a small draw", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3 });
    const root = buildSunburst(s);
    expect(sectionOf(s, root, nodeAt(root, "r.0.1")!.matchId)).toBe("r.0.1");
  });
});

describe("siblingId", () => {
  it("steps round the wheel at the same depth, across halves, and wraps", () => {
    expect(siblingId("r.0.1", 1)).toBe("r.1.0");
    expect(siblingId("r.1.1", 1)).toBe("r.0.0");
    expect(siblingId("r.0.0.0", -1)).toBe("r.1.1.1");
    expect(siblingId("r.0", 1)).toBe("r.1");
  });
});

describe("matchNodeId", () => {
  it("finds the arc a match decides, and says so when there is none", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3 });
    const root = buildSunburst(s);
    for (const m of Object.values(s.matches)) expect(nodeAt(root, matchNodeId(root, m.id))?.matchId).toBe(m.id);
    expect(matchNodeId(root, "nope")).toBe("");
  });
});
