import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { isBye } from "../model";
import { makeSyntheticSnapshot, makeSyntheticTourSnapshot } from "./synthetic";

const hash = (value: unknown): string => createHash("sha1").update(JSON.stringify(value)).digest("hex").slice(0, 12);

describe("makeSyntheticSnapshot", () => {
  // Every test that reads a winner off this fixture depends on its one stream. The tour event's draw has a
  // function and a stream of its own, so these must never change.
  it("still makes, byte for byte, the draws it made before the tour fixture was added", () => {
    expect([
      hash(makeSyntheticSnapshot({ tour: "ATP", drawSize: 128, seed: 1 })),
      hash(makeSyntheticSnapshot({ tour: "WTA", drawSize: 32, seed: 7, completedRounds: 2 })),
      hash(makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3 })),
    ]).toEqual(HASHES);
  });
});

describe("makeSyntheticTourSnapshot", () => {
  it("is the same draw every time for the same options, and another for another seed", () => {
    const opts = { tour: "ATP", drawSize: 32, byes: 4 } as const;
    expect(makeSyntheticTourSnapshot(opts)).toEqual(makeSyntheticTourSnapshot(opts));
    expect(hash(makeSyntheticTourSnapshot({ ...opts, seed: 2 }))).not.toBe(hash(makeSyntheticTourSnapshot(opts)));
  });
  it("carries the contract's fields: tier, best-of, dates, and the line order only when asked", () => {
    const s = makeSyntheticTourSnapshot({ tour: "ATP", drawSize: 64, byes: 8, tier: "500", drawOrder: "rebuilt" });
    expect(s.tournament).toMatchObject({ drawSize: 64, tier: "500", bestOf: 3, drawOrder: "rebuilt", start: "2026-02-02", end: "2026-02-08" });
    expect("drawOrder" in makeSyntheticTourSnapshot({ tour: "ATP", drawSize: 32 }).tournament).toBe(false);
  });
  it("gives the byes to the top seeds, one each, and a played draw to everyone else", () => {
    const s = makeSyntheticTourSnapshot({ tour: "WTA", drawSize: 32, byes: 4 });
    const byes = Object.values(s.matches).filter(isBye);
    expect(byes.map((m) => s.players[m.p1!].seed).sort()).toEqual([1, 2, 3, 4]);
    expect(Object.values(s.matches).filter((m) => !isBye(m)).every((m) => m.status === "finished" && m.p1 && m.p2)).toBe(true);
    // every match after the first round is between the two winners that feed it
    for (const m of Object.values(s.matches).filter((x) => x.roundIndex > 0)) {
      const feeders = Object.values(s.matches).filter((f) => f.nextMatchId === m.id).sort((a, b) => a.slot - b.slot);
      expect([m.p1, m.p2]).toEqual(feeders.map((f) => f[f.winner!]));
    }
  });
  it("stops where it is told to, with the byes already through", () => {
    const s = makeSyntheticTourSnapshot({ tour: "ATP", drawSize: 32, byes: 4, completedRounds: 0 });
    expect(Object.values(s.matches).filter((m) => m.roundIndex === 0 && !isBye(m)).every((m) => m.status === "notstarted" && !m.winner)).toBe(true);
    expect(Object.values(s.matches).filter((m) => m.roundIndex === 1 && (m.p1 || m.p2))).toHaveLength(4);
  });
  it("refuses a sheet that is no power of two, and more byes than seeds", () => {
    expect(() => makeSyntheticTourSnapshot({ tour: "ATP", drawSize: 48 })).toThrow();
    expect(() => makeSyntheticTourSnapshot({ tour: "ATP", drawSize: 32, byes: 9 })).toThrow();
  });
});

// worked out with the function as it stood before the tour fixture was added (the commit this one follows)
const HASHES = ["6401fe2eb4ba", "e8f51e49546e", "61c296f406c7"];
