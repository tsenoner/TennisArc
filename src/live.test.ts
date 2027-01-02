import { describe, it, expect, vi, afterEach } from "vitest";
import { joinLive, applyLivePatch, fetchLive, fetchPbp, samePatch } from "./live";
import { match as entityMatch, player as entity } from "./fixtures/entities";
import type { LiveRecord, Match, Player, Snapshot } from "./model";

const player = (id: string, name: string): Player => entity(id, { name });
const match = (id: string, p1: string, p2: string, extra: Partial<Match> = {}): Match => entityMatch({ id, p1, p2, ...extra });
const snap = (tour: "ATP" | "WTA", players: Player[], matches: Match[]): Snapshot => ({
  schemaVersion: 1, generatedAt: "2026-07-08T00:00:00Z", tour,
  tournament: { slam: "wimbledon", name: "Wimbledon", year: 2026, surface: "grass", sofaUniqueTournamentId: 0, sofaSeasonId: 0, drawSize: 128 },
  players: Object.fromEntries(players.map((p) => [p.id, p])), rounds: [],
  matches: Object.fromEntries(matches.map((m) => [m.id, m])),
});
const rec = (o: Partial<LiveRecord> & Pick<LiveRecord, "home" | "away" | "stage">): LiveRecord => ({
  id: "x", setsWon: [0, 0], sets: [], ...o,
});

/** The patch alone, for the cases that are about what lands on the match. */
const overlayLive = (...args: Parameters<typeof joinLive>): Record<string, Partial<Match>> => joinLive(...args).patch;

afterEach(() => vi.restoreAllMocks());

describe("joinLive", () => {
  it("joins on the pair of players and overlays a live score, oriented to p1/p2", () => {
    const s = snap("ATP", [player("a", "Taylor Fritz"), player("b", "Alexander Zverev")], [match("0-0", "a", "b")]);
    // Flashscore lists Zverev as home, Fritz as away → must orient to p1=Fritz(a)
    const r = rec({ id: "x", home: "Zverev A.", away: "Fritz T.", stage: 2, setsWon: [0, 1], sets: [[4, 6], [2, 3]] });
    const patch = overlayLive(s, [r]);
    expect(patch["0-0"]).toEqual({
      status: "live", score: [{ p1: 6, p2: 4 }, { p1: 3, p2: 2 }],
      flash: { id: "x", homeIsP1: false },
    });
  });
  it("sets winner on a finished match only when a side reaches the sets-to-win threshold (ATP=3)", () => {
    const s = snap("ATP", [player("a", "Carlos Alcaraz"), player("b", "Jannik Sinner")], [match("0-0", "a", "b")]);
    const patch = overlayLive(s, [rec({ home: "Alcaraz C.", away: "Sinner J.", stage: 3, setsWon: [3, 1], sets: [[6, 4]] })]);
    expect(patch["0-0"]!.status).toBe("finished");
    expect(patch["0-0"]!.winner).toBe("p1");
  });
  it("leaves winner unset on a retirement shape (leader below threshold)", () => {
    const s = snap("ATP", [player("a", "Rafael Nadal"), player("b", "Novak Djokovic")], [match("0-0", "a", "b")]);
    const patch = overlayLive(s, [rec({ home: "Nadal R.", away: "Djokovic N.", stage: 3, setsWon: [2, 0], sets: [] })]);
    expect(patch["0-0"]!.status).toBe("finished");
    expect("winner" in patch["0-0"]!).toBe(false);
  });
  it("uses the WTA threshold of 2", () => {
    const s = snap("WTA", [player("a", "Iga Swiatek"), player("b", "Aryna Sabalenka")], [match("0-0", "a", "b")]);
    const patch = overlayLive(s, [rec({ home: "Swiatek I.", away: "Sabalenka A.", stage: 3, setsWon: [2, 1], sets: [] })]);
    expect(patch["0-0"]!.winner).toBe("p1");
  });
  it("overlays an interrupted record as SUSPENDED with the partial score and no winner — a pause, not a result", () => {
    const s = snap("ATP", [player("a", "Zizou Bergs"), player("b", "Carlos Taberner")], [match("0-0", "a", "b")]);
    const r = rec({ home: "Bergs Z.", away: "Taberner C.", stage: 3, interrupted: true, setsWon: [2, 0], sets: [[6, 3], [6, 2]], srv: 1 });
    expect(overlayLive(s, [r])["0-0"]).toEqual({ status: "suspended", score: [{ p1: 6, p2: 3 }, { p1: 6, p2: 2 }] });
  });
  it("never awards a winner from an interrupted record, however complete its setsWon reads", () => {
    // The realistic held-over record stops BELOW the sets-to-win threshold, so the winner gate needs
    // its own pin: a threshold-crossing AC=36 record must still overlay as a pause, not as a result.
    const s = snap("ATP", [player("a", "Carlos Alcaraz"), player("b", "Jannik Sinner")], [match("0-0", "a", "b")]);
    const patch = overlayLive(s, [rec({ home: "Alcaraz C.", away: "Sinner J.", stage: 3, interrupted: true, setsWon: [3, 1], sets: [] })])["0-0"]!;
    expect(patch.status).toBe("suspended");
    expect("winner" in patch).toBe(false);
  });
  it("does not un-decide a match the snapshot has already resolved (stale interrupted record)", () => {
    const s = snap("ATP", [player("a", "Carlos Alcaraz"), player("b", "Jannik Sinner")],
      [match("0-0", "a", "b", { status: "finished", winner: "p1" })]);
    const r = rec({ home: "Alcaraz C.", away: "Sinner J.", stage: 3, interrupted: true, setsWon: [2, 0], sets: [[6, 3], [6, 2]] });
    expect(overlayLive(s, [r])["0-0"]!.status).toBe("finished"); // the snapshot's ✓ is never paired with "suspended"
  });
  it("carries a held-over record's RESUME slot onto the match — the only source when SofaScore stamped none", () => {
    // The gap this closes: normalize stamps scheduledStart for UPCOMING matches only, so a match
    // SofaScore itself calls suspended reaches the client with no slot at all and no tag to show.
    const NOW = 1_800_000_000;
    const s = snap("ATP", [player("a", "Zizou Bergs"), player("b", "Carlos Taberner")], [match("0-0", "a", "b")]);
    const r = rec({ home: "Bergs Z.", away: "Taberner C.", stage: 3, interrupted: true, resumesAt: NOW + 3600, sets: [[6, 3]] });
    expect(overlayLive(s, [r], NOW)["0-0"]).toMatchObject({ scheduledStart: NOW + 3600, scheduledPrecise: true });
  });
  it("ignores a resume slot that is not still ahead — it can only add a slot, never clobber a good one", () => {
    const NOW = 1_800_000_000;
    const s = snap("ATP", [player("a", "Zizou Bergs"), player("b", "Carlos Taberner")], [match("0-0", "a", "b")]);
    const r = rec({ home: "Bergs Z.", away: "Taberner C.", stage: 3, interrupted: true, resumesAt: NOW - 60, sets: [[6, 3]] });
    expect("scheduledStart" in overlayLive(s, [r], NOW)["0-0"]!).toBe(false);
  });
  it("never carries a resume slot off a record that is not a pause", () => {
    const NOW = 1_800_000_000;
    const s = snap("ATP", [player("a", "Rafael Nadal"), player("b", "Novak Djokovic")], [match("0-0", "a", "b")]);
    const r = rec({ home: "Nadal R.", away: "Djokovic N.", stage: 3, resumesAt: NOW + 3600, setsWon: [3, 0] });
    const patch = overlayLive(s, [r], NOW)["0-0"]!;
    expect(patch.status).toBe("finished");
    expect("scheduledStart" in patch).toBe(false);
  });
  it("skips scheduled (stage 1) records", () => {
    const s = snap("ATP", [player("a", "Daniil Medvedev"), player("b", "Holger Rune")], [match("0-0", "a", "b")]);
    expect(overlayLive(s, [rec({ home: "Medvedev D.", away: "Rune H.", stage: 1 })])).toEqual({});
  });
  it("drops a record two matches answer to rather than mis-joining", () => {
    const s = snap("ATP",
      [player("a", "Taylor Fritz"), player("b", "Alexander Zverev"), player("c", "Tommy Fritz"), player("d", "Andrey Zverev")],
      [match("0-0", "a", "b"), match("0-1", "c", "d")]);
    expect(overlayLive(s, [rec({ home: "Fritz T.", away: "Zverev A.", stage: 2, setsWon: [1, 0], sets: [[6, 0]] })])).toEqual({});
  });
  it("joins the name shapes of #185 — two initials, a later given name, a longer Flashscore surname", () => {
    const s = snap("ATP",
      [player("a", "Tomas Martin Etcheverry"), player("b", "Jacob Fearnley"), player("c", "Juan Manuel Cerundolo"),
        player("d", "Daniel Merida"), player("e", "Adolfo Daniel Vallejo"), player("f", "Roberto Bautista Agut")],
      [match("0-0", "a", "b"), match("0-1", "c", "d"), match("0-2", "e", "f")]);
    const { patch, unjoined } = joinLive(s, [
      rec({ id: "l6aGFapo", home: "Etcheverry T. M.", away: "Fearnley J.", stage: 2, setsWon: [1, 0], sets: [[6, 3], [4, 2]], srv: 1 }),
      rec({ id: "y", home: "Merida Aguilar D.", away: "Cerundolo J. M.", stage: 2, sets: [[1, 2]] }),
      rec({ id: "z", home: "Bautista Agut R.", away: "Vallejo D.", stage: 3, setsWon: [3, 0], sets: [[6, 1], [6, 1], [6, 1]] }),
    ]);
    expect(unjoined).toEqual([]);
    expect(patch["0-0"]).toEqual({
      status: "live", score: [{ p1: 6, p2: 3 }, { p1: 4, p2: 2 }], flash: { id: "l6aGFapo", homeIsP1: true }, serving: "p1",
    });
    expect(patch["0-1"]).toMatchObject({ status: "live", score: [{ p1: 2, p2: 1 }], flash: { id: "y", homeIsP1: false } });
    expect(patch["0-2"]).toMatchObject({ status: "finished", winner: "p2" });
  });
  it("tells siblings apart by their initial, each onto their own match and the right way round", () => {
    const s = snap("ATP",
      [player("a", "Francisco Cerundolo"), player("b", "Juan Manuel Cerundolo"), player("c", "Casper Ruud"), player("d", "Holger Rune")],
      [match("0-0", "a", "c"), match("0-1", "d", "b"), match("1-0", "a", "b")]);
    const { patch, unjoined } = joinLive(s, [
      rec({ id: "f", home: "Ruud C.", away: "Cerundolo F.", stage: 2 }),
      rec({ id: "jm", home: "Cerundolo J. M.", away: "Rune H.", stage: 2 }),
      rec({ id: "bros", home: "Cerundolo J. M.", away: "Cerundolo F.", stage: 2 }),
    ]);
    expect(unjoined).toEqual([]);
    expect(patch["0-0"]!.flash).toEqual({ id: "f", homeIsP1: false });
    expect(patch["0-1"]!.flash).toEqual({ id: "jm", homeIsP1: false });
    expect(patch["1-0"]!.flash).toEqual({ id: "bros", homeIsP1: false });
  });
  it("settles a namesake by who is across the net", () => {
    // two players answer to "Zverev A."; only one of them is playing a Fritz
    const s = snap("ATP",
      [player("a", "Taylor Fritz"), player("b", "Alexander Zverev"), player("c", "Holger Rune"), player("d", "Andrey Zverev")],
      [match("0-0", "a", "b"), match("0-1", "c", "d")]);
    const { patch, unjoined } = joinLive(s, [
      rec({ id: "x", home: "Fritz T.", away: "Zverev A.", stage: 2 }),
      rec({ id: "y", home: "Zverev A.", away: "Rune H.", stage: 2 }),
    ]);
    expect(unjoined).toEqual([]);
    expect(patch["0-0"]!.flash).toEqual({ id: "x", homeIsP1: true });
    expect(patch["0-1"]!.flash).toEqual({ id: "y", homeIsP1: false });
  });
  it("joins NOTHING when the pair cannot settle it, and says so", () => {
    // both sides have a namesake, and the namesakes are playing each other too
    const twins = snap("ATP",
      [player("a", "Taylor Fritz"), player("b", "Alexander Zverev"), player("c", "Tommy Fritz"), player("d", "Andrey Zverev")],
      [match("0-0", "a", "b"), match("0-1", "c", "d")]);
    expect(joinLive(twins, [rec({ id: "x", home: "Fritz T.", away: "Zverev A.", stage: 2 })])).toEqual({
      patch: {}, unjoined: [{ id: "x", stage: 2, home: "Fritz T.", away: "Zverev A.", reason: "ambiguous" }],
    });
    // namesakes meeting each other: the match is certain, which side is home is not
    const mirror = snap("ATP", [player("a", "Alexander Zverev"), player("b", "Andrey Zverev")], [match("0-0", "a", "b")]);
    expect(joinLive(mirror, [rec({ id: "y", home: "Zverev A.", away: "Zverev A.", stage: 2 })])).toEqual({
      patch: {}, unjoined: [{ id: "y", stage: 2, home: "Zverev A.", away: "Zverev A.", reason: "ambiguous" }],
    });
  });
  it("prefers the full reading over a weaker one before calling a record ambiguous", () => {
    // "Martin A." reads fully as Andrej Martin, and only weakly (a shared token) as nobody else here
    const s = snap("ATP",
      [player("a", "Andrej Martin"), player("b", "Casper Ruud"), player("c", "Alberto Martin Lopez"), player("d", "Christian Ruud")],
      [match("0-0", "a", "b"), match("0-1", "c", "d")]);
    const { patch, unjoined } = joinLive(s, [rec({ id: "x", home: "Martin A.", away: "Ruud C.", stage: 2 })]);
    expect(unjoined).toEqual([]);
    expect(Object.keys(patch)).toEqual(["0-0"]);
  });
  it("a snapshot behind the feed: a weaker reading of a name does not take the record for another match", () => {
    // Gauff has played Maria Timofeeva and now plays Tatjana Maria, a pairing this snapshot does not
    // hold yet. "Maria T." IS Tatjana Maria; read surname-first it could be Timofeeva too, and her
    // match with Gauff would be the only one holding both names.
    const opens = snap("WTA",
      [player("a", "Tatjana Maria"), player("b", "Maria Timofeeva"), player("c", "Coco Gauff")],
      [match("0-0", "c", "b"), match("1-0", "c", null as unknown as string)]);
    expect(joinLive(opens, [rec({ id: "r2", home: "Maria T.", away: "Gauff C.", stage: 2, sets: [[3, 2]] })])).toEqual({
      patch: {}, unjoined: [{ id: "r2", stage: 2, home: "Maria T.", away: "Gauff C.", reason: "no-pairing" }],
    });
    // the same with a surname that only shares a token: "Martin A." is Andrej Martin, not Alberto Martin Lopez
    const shares = snap("ATP",
      [player("a", "Andrej Martin"), player("b", "Alberto Martin Lopez"), player("c", "Casper Ruud")],
      [match("0-0", "c", "b"), match("1-0", "c", null as unknown as string)]);
    expect(joinLive(shares, [rec({ id: "r2", home: "Ruud C.", away: "Martin A.", stage: 3, setsWon: [3, 0] })])).toEqual({
      patch: {}, unjoined: [{ id: "r2", stage: 3, home: "Ruud C.", away: "Martin A.", reason: "no-pairing" }],
    });
    // with nobody better in the draw, the weaker reading is the player
    const alone = snap("ATP", [player("b", "Alberto Martin Lopez"), player("c", "Casper Ruud")], [match("0-0", "c", "b")]);
    expect(joinLive(alone, [rec({ id: "r1", home: "Ruud C.", away: "Martin A.", stage: 2 })]).patch["0-0"]!.flash)
      .toEqual({ id: "r1", homeIsP1: true });
  });
  it("a match in play never lands on one the snapshot has already decided", () => {
    // Rune beat Andrey Zverev in round 1 and is now playing Alexander Zverev, unpaired in this
    // snapshot. Both answer to "Zverev A." equally, and the decided match is the only one with a Rune.
    const s = snap("ATP",
      [player("a", "Alexander Zverev"), player("b", "Andrey Zverev"), player("c", "Holger Rune")],
      [match("0-0", "c", "b", { status: "finished", winner: "p1", score: [{ p1: 6, p2: 1 }, { p1: 6, p2: 1 }, { p1: 6, p2: 1 }] }),
        match("1-0", "c", null as unknown as string)]);
    expect(joinLive(s, [rec({ id: "r2", home: "Zverev A.", away: "Rune H.", stage: 2, sets: [[2, 1]] })])).toEqual({
      patch: {}, unjoined: [{ id: "r2", stage: 2, home: "Zverev A.", away: "Rune H.", reason: "no-pairing" }],
    });
    // the result of that decided match still joins it
    expect(joinLive(s, [rec({ id: "r1", home: "Rune H.", away: "Zverev A.", stage: 3, setsWon: [3, 0] })]).patch["0-0"])
      .toMatchObject({ status: "finished", winner: "p1" });
  });
  it("reports why a live record found no match: a player the draw does not hold, or a pairing it does not hold", () => {
    const s = snap("ATP",
      [player("a", "Taylor Fritz"), player("b", "Alexander Zverev"), player("c", "Holger Rune"), player("d", "Casper Ruud")],
      [match("0-0", "a", "b"), match("0-1", "c", "d"), match("1-0", "a", null as unknown as string)]);
    const { patch, unjoined } = joinLive(s, [
      rec({ id: "q", home: "Nobody X.", away: "Fritz T.", stage: 2 }),
      rec({ id: "r", home: "Fritz T.", away: "Rune H.", stage: 3 }), // the next round, which this snapshot has not paired yet
      rec({ id: "s", home: "Ruud C.", away: "Rune H.", stage: 1 }),   // scheduled: not in play, so not a miss
    ]);
    expect(patch).toEqual({});
    expect(unjoined).toEqual([
      { id: "q", stage: 2, home: "Nobody X.", away: "Fritz T.", reason: "unknown-player" },
      { id: "r", stage: 3, home: "Fritz T.", away: "Rune H.", reason: "no-pairing" },
    ]);
  });
  it("stamps flash/orientation/serving on a live patch", () => {
    // reuse the Alcaraz/Sinner snapshot (home = p1's short name), adding srv
    const s = snap("ATP", [player("a", "Carlos Alcaraz"), player("b", "Jannik Sinner")], [match("0-0", "a", "b")]);
    const r = rec({ home: "Alcaraz C.", away: "Sinner J.", stage: 2, srv: 2 }); // away serving
    const patch = overlayLive(s, [r])["0-0"]!;
    expect(patch.flash).toEqual({ id: r.id, homeIsP1: true });
    expect(patch.serving).toBe("p2"); // away = p2 when home is p1
  });
  it("resolves orientation and serving when the record's home is our p2", () => {
    const s = snap("ATP", [player("a", "Carlos Alcaraz"), player("b", "Jannik Sinner")], [match("0-0", "a", "b")]);
    const r = rec({ home: "Sinner J.", away: "Alcaraz C.", stage: 2, srv: 1 }); // record home (our p2) serving
    const patch = overlayLive(s, [r])["0-0"]!;
    expect(patch.flash?.homeIsP1).toBe(false);
    expect(patch.serving).toBe("p2"); // record home serving = our p2
  });
  it("omits serving during a tiebreak set so CX rotation cannot churn the patch", () => {
    // last set reads 6-6: a tiebreak in progress. CX (r.srv) rotates every two points here,
    // so the client hides the serve dot anyway — dropping `serving` keeps the patch stable.
    const s = snap("ATP", [player("a", "Carlos Alcaraz"), player("b", "Jannik Sinner")], [match("0-0", "a", "b")]);
    const r = rec({ home: "Alcaraz C.", away: "Sinner J.", stage: 2, srv: 1, sets: [[6, 4], [6, 6]] });
    const patch = overlayLive(s, [r])["0-0"]!;
    expect(patch.serving).toBeUndefined();
  });
  it("still sets serving on a non-tiebreak set score", () => {
    const s = snap("ATP", [player("a", "Carlos Alcaraz"), player("b", "Jannik Sinner")], [match("0-0", "a", "b")]);
    const r = rec({ home: "Alcaraz C.", away: "Sinner J.", stage: 2, srv: 1, sets: [[6, 4], [3, 2]] });
    const patch = overlayLive(s, [r])["0-0"]!;
    expect(patch.serving).toBe("p1");
  });
  it("puts NO transient live fields on a finished patch", () => {
    const s = snap("ATP", [player("a", "Carlos Alcaraz"), player("b", "Jannik Sinner")], [match("0-0", "a", "b")]);
    const r = rec({ home: "Alcaraz C.", away: "Sinner J.", stage: 3, setsWon: [3, 0], srv: 1 });
    const patch = overlayLive(s, [r])["0-0"]!;
    expect(patch.flash).toBeUndefined();
    expect(patch.serving).toBeUndefined();
  });
});

describe("applyLivePatch", () => {
  it("returns a new snapshot with patched matches and leaves the original untouched", () => {
    const s = snap("ATP", [player("a", "Taylor Fritz"), player("b", "Alexander Zverev")], [match("0-0", "a", "b")]);
    const out = applyLivePatch(s, { "0-0": { status: "live" } });
    expect(out).not.toBe(s);
    expect(out.matches["0-0"].status).toBe("live");
    expect(s.matches["0-0"].status).toBe("scheduled"); // original immutable
  });
  it("returns the same object when there is no patch", () => {
    const s = snap("ATP", [player("a", "X Y")], []);
    expect(applyLivePatch(s, undefined)).toBe(s);
    expect(applyLivePatch(s, {})).toBe(s);
  });
});

describe("samePatch", () => {
  it("is true regardless of match-id insertion order (a reordered feed is not a change)", () => {
    const a: Record<string, Partial<Match>> = { "0-0": { status: "live" }, "0-1": { status: "finished" } };
    const b: Record<string, Partial<Match>> = { "0-1": { status: "finished" }, "0-0": { status: "live" } };
    expect(samePatch(a, b)).toBe(true);
  });
  it("is false when a match's value differs", () => {
    expect(samePatch({ "0-0": { status: "live" } }, { "0-0": { status: "finished" } })).toBe(false);
  });
  it("is false when the key sets differ", () => {
    expect(samePatch({ "0-0": {} }, { "0-0": {}, "0-1": {} })).toBe(false);
  });
  it("compares nested flash + serving fields", () => {
    const a: Record<string, Partial<Match>> = { "0-0": { flash: { id: "x", homeIsP1: true }, serving: "p1" } };
    const bSame: Record<string, Partial<Match>> = { "0-0": { flash: { id: "x", homeIsP1: true }, serving: "p1" } };
    expect(samePatch(a, bSame)).toBe(true);
    const bDiff: Record<string, Partial<Match>> = { "0-0": { flash: { id: "x", homeIsP1: true }, serving: "p2" } };
    expect(samePatch(a, bDiff)).toBe(false);
  });
});

describe("fetchLive", () => {
  it("returns the matches array on a valid response", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ matches: [rec({ home: "A B.", away: "C D.", stage: 2 })] }) })));
    expect(await fetchLive("ATP", "wimbledon")).toHaveLength(1);
  });
  it("returns null on a non-ok response or non-JSON body", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({}) })));
    expect(await fetchLive("ATP", "wimbledon")).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => { throw new Error("html"); } })));
    expect(await fetchLive("ATP", "wimbledon")).toBeNull();
  });
});

describe("fetchLive, when the function says its own source failed", () => {
  it("takes an answer that names an upstream failure for no answer, whatever it lists", async () => {
    for (const upstream of [403, "error"]) {
      vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ matches: [], upstream }) })));
      expect(await fetchLive("ATP", "wimbledon")).toBeNull();
    }
    // no such field, or an empty one, is an ordinary answer: nothing in play
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ matches: [], upstream: null }) })));
    expect(await fetchLive("ATP", "wimbledon")).toEqual([]);
  });
});

describe("fetchPbp", () => {
  it("fetches same-origin with no-store and returns the game", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ home: "30", away: "15" }) } as Response));
    vi.stubGlobal("fetch", fetchMock);
    expect(await fetchPbp("nkXJ8mYa")).toEqual({ home: "30", away: "15" });
    expect(fetchMock).toHaveBeenCalledWith("/api/pbp?mid=nkXJ8mYa", { cache: "no-store" });
  });
  it("returns null on the empty {} body (no current game)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) } as Response)));
    expect(await fetchPbp("nkXJ8mYa")).toBeNull();
  });
  it("returns null on HTTP failure and thrown fetch", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 500 } as Response)));
    expect(await fetchPbp("nkXJ8mYa")).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("net"); }));
    expect(await fetchPbp("nkXJ8mYa")).toBeNull();
  });
});
