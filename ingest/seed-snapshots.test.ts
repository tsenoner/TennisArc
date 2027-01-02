// Every snapshot committed under public/data, read as it lies on disk: the faults repair.ts repairs must
// not be in any of them. `pnpm repair-snapshots --check` asks the same of whatever the data dir holds.
import { describe, expect, it } from "vitest";
import { roundAbbrev } from "../src/derive/bracket";
import { roundNames } from "../src/model";
import { FRACTION_ROUND, contradictions, faults } from "./repair";
import { listSnapshots, readSnapshot } from "./snapshots";

describe("the committed seed snapshots", async () => {
  const files = await listSnapshots();

  it("are all here", () => {
    expect(files.length).toBeGreaterThanOrEqual(115);
  });

  // The one snapshot whose rounds do not halve: the feed tripled ten first-round slots of the 2023 women's
  // Australian Open (see normalize.ts), and its first round is written with 84 matches (#205).
  const MALFORMED = new Set(["slams/2023/wta-australian-open.json"]);

  // Snapshots that seed more than 32 players (#205 counted 38 and 43 at the 2023 Australian Open; the 2020
  // women's US Open has 33). Known and not repaired here: pinned so that a fourth does not slip in unseen.
  const OVERSEEDED = new Set(["slams/2020/wta-us-open.json", "slams/2023/atp-australian-open.json", "slams/2023/wta-australian-open.json"]);

  it.each(files)("%s: no result contradicts the next round, and no round is named as a fraction", async (file) => {
    const snap = await readSnapshot(file);
    const halving = snap.rounds.every((r, i) => r.size === 2 ** (snap.rounds.length - i) && r.matchIds.length * 2 === r.size);
    expect(halving).toBe(!MALFORMED.has(file));
    expect(contradictions(snap)).toEqual([]);
    expect(snap.rounds.filter((r) => FRACTION_ROUND.test(r.name))).toEqual([]);
    expect(snap.rounds.map((r) => r.name)).toEqual(roundNames(snap.rounds).map((r) => r.name));
    expect(faults(snap)).toEqual([]);
    expect(snap.rounds.map((r) => roundAbbrev(r.index, snap.rounds))).toEqual(["R128", "R64", "R32", "R16", "QF", "SF", "F"]);
    expect(Object.values(snap.players).filter((p) => p.seed != null).length > 32).toBe(OVERSEEDED.has(file));
  });
});
