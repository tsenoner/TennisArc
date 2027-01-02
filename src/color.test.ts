import { describe, it, expect } from "vitest";
import { makeSyntheticSnapshot } from "./fixtures/synthetic";
import {
  colorScale, contrast, inkOn, luminance, seedStep, seedTierColor, timeBandLabels, timeStep,
  COLOR_DIMS, COUNTRY_HL, INK, MATCH_TIME_BANDS, NEUTRAL, SEED_BANDS, SEED_STEPS, TIME_BANDS, TIME_STEPS, type ArcColorInput,
} from "./color";
import { buildSunburst, matchNodeId, nodeAt } from "./derive/bracket";
import { cumulativeOnCourt } from "./derive/standings";

const arc = (occupant: string | null, depth = 1, projected = false, live = false, suspended = false): ArcColorInput => ({ occupant, depth, projected, live, suspended });
// Seed/neutral colours are all hex ("#rrggbb"); pull out [r, g, b] for channel assertions.
const rgbOf = (c: string): number[] => { const h = c.replace("#", ""); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };

describe("colorScale", () => {
  it("exposes the supported dimensions", () => {
    expect(COLOR_DIMS).toContain("time");
    expect(COLOR_DIMS).toContain("seed");
    expect(COLOR_DIMS).toContain("country");
  });

  it("returns a hex/rgb colour for a known player and a fallback for null", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    const scale = colorScale("time", s);
    expect(scale(arc("p0"))).toMatch(/^(#|rgb)/);
    expect(scale(arc(null))).toMatch(/^(#|rgb)/);
  });

  it("colours an arc by cumulative time through its ring — the step never falls towards the centre", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    const scale = colorScale("time", s);
    const final = Object.values(s.matches).find((m) => m.nextMatchId === null)!;
    const champ = final.winner === "p1" ? final.p1! : final.p2!;
    const numRounds = s.rounds.length;
    const cum = cumulativeOnCourt(s);
    // from the champion's outer arc (first match) to their inner one (every match so far): each ring is
    // the step its own running total falls in, so the ramp can only climb on the way in
    const steps = Array.from({ length: numRounds }, (_, i) => {
      const depth = numRounds - i;
      const step = timeStep(cum.through(champ, numRounds - depth), "ATP");
      expect(scale(arc(champ, depth)), `depth ${depth}`).toBe(TIME_STEPS.dark[step]);
      return step;
    });
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
  });

  it("paints court time with the tour's own bands and the theme's own ramp", () => {
    for (const tour of ["ATP", "WTA"] as const) {
      const s = makeSyntheticSnapshot({ tour, drawSize: 8, seed: 1 });
      const cum = cumulativeOnCourt(s);
      for (const theme of ["dark", "light"] as const) {
        const scale = colorScale("time", s, undefined, "seed", theme);
        for (const id of Object.keys(s.players)) {
          const sec = cum.through(id, 0);
          if (sec > 0) expect(scale(arc(id, s.rounds.length))).toBe(TIME_STEPS[theme][timeStep(sec, tour)]);
        }
      }
    }
  });

  it("colours the seed lens in four discrete seeding bands (1–4, 5–8, 9–16, 17–32), same violet family", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    const scale = colorScale("seed", s);
    // p0..p7 hold seeds 1..8 → p0-p3 in the 1-4 band, p4-p7 in the 5-8 band
    expect(scale(arc("p0"))).toBe(scale(arc("p3")));       // seeds 1 and 4 share the top band
    expect(scale(arc("p3"))).not.toBe(scale(arc("p4")));   // seed 4 (band 1-4) ≠ seed 5 (band 5-8)
    // violet ⇒ blue channel exceeds green (the warm time ramp is the opposite)
    const [, g, b] = rgbOf(scale(arc("p0")));
    expect(b).toBeGreaterThan(g);
    // each theme has its own ramp: the same seed, the same step, a different colour
    expect(scale(arc("p0"))).toBe(SEED_STEPS.dark[3]);
    expect(colorScale("seed", s, undefined, "seed", "light")(arc("p0"))).toBe(SEED_STEPS.light[3]);
    // unseeded → the neutral fallback, i.e. the exact colour of a null occupant (not a seed band)
    s.players["p3"] = { ...s.players["p3"], seed: null };
    const unseeded = colorScale("seed", s);
    expect(unseeded(arc("p3"))).toBe(unseeded(arc(null)));
  });

  it("ELO sort bands the top 32 by surface ELO with the same tiers; players with no ELO go neutral", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    // give six players a descending clay ELO → ELO ranks 1..6 (p0 strongest); p6,p7 stay elo:null → neutral
    Object.keys(s.players).slice(0, 6).forEach((id, i) => {
      const e = 2200 - i * 50;
      s.players[id] = { ...s.players[id], elo: { overall: e, hard: e, clay: e, grass: e } };
    });
    const scale = colorScale("seed", s, undefined, "elo");
    expect(scale(arc("p0"))).toBe(scale(arc("p3")));       // ELO ranks 1 and 4 share the top band
    expect(scale(arc("p3"))).not.toBe(scale(arc("p4")));   // rank 4 (band 1-4) ≠ rank 5 (band 5-8)
    expect(scale(arc("p7"))).toBe(scale(arc(null)));       // no ELO → neutral, same as the null fallback
    const [, g, b] = rgbOf(scale(arc("p0")));
    expect(b).toBeGreaterThan(g);                          // still the violet family
  });

  it("returns a colour for null in every dimension (neutral fallback)", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    for (const dim of COLOR_DIMS) {
      expect(colorScale(dim, s)(arc(null))).toMatch(/^(#|rgb)/);
    }
  });
});

describe("seedTierColor — discrete seeding bands", () => {
  it("groups ranks into 1–4, 5–8, 9–16, 17–32 (same colour within a band, different across)", () => {
    expect(seedTierColor(1)).toBe(seedTierColor(4));       // band 1-4
    expect(seedTierColor(4)).not.toBe(seedTierColor(5));   // 1-4 vs 5-8
    expect(seedTierColor(5)).toBe(seedTierColor(8));       // band 5-8
    expect(seedTierColor(8)).not.toBe(seedTierColor(9));   // 5-8 vs 9-16
    expect(seedTierColor(9)).toBe(seedTierColor(16));      // band 9-16
    expect(seedTierColor(16)).not.toBe(seedTierColor(17)); // 9-16 vs 17-32
    expect(seedTierColor(17)).toBe(seedTierColor(32));     // band 17-32
  });
  it("returns null once past the top 32", () => {
    expect(seedTierColor(32)).not.toBeNull();
    expect(seedTierColor(33)).toBeNull();
  });
  it("gives all four bands distinct colours", () => {
    expect(new Set([1, 5, 9, 17].map((rank) => seedTierColor(rank))).size).toBe(4);
    expect(new Set([1, 5, 9, 17].map((rank) => seedTierColor(rank, "light"))).size).toBe(4);
  });
  it("puts the top four on the last step and 17–32 on the first, as the key lists them", () => {
    expect([1, 5, 9, 17].map(seedStep)).toEqual([3, 2, 1, 0]);
    expect(SEED_BANDS.map((b) => b.label)).toEqual(["1–4", "5–8", "9–16", "17–32"]);
    expect(SEED_BANDS.map((b) => b.step)).toEqual([1, 5, 9, 17].map(seedStep));
    expect(seedStep(null)).toBeNull();
    expect(seedStep(33)).toBeNull();
  });
});

describe("colorScale time lens — pending vs played", () => {
  // Played arcs take one of the five clay steps; pending / unknown ones the NEUTRAL grey, which is not a step.
  const PENDING = new RegExp(`^${NEUTRAL.dark}$`);
  const PLAYED = new RegExp(`^(${TIME_STEPS.dark.join("|")})$`);

  it("greys a projected (not-yet-decided) arc instead of forward-filling heat", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 }); // whole draw played
    const scale = colorScale("time", s);
    const final = Object.values(s.matches).find((m) => m.nextMatchId === null)!;
    const champ = final.winner === "p1" ? final.p1! : final.p2!;
    // a DECIDED inner arc for the champ is warm heat…
    expect(scale(arc(champ, 1, false))).toMatch(PLAYED);
    // …but the SAME champ on a PROJECTED arc is pending → neutral grey, never forward-filled heat
    expect(scale(arc(champ, 1, true))).toMatch(PENDING);
    expect(scale(arc(champ, 1, true))).toBe(scale(arc(null)));
  });

  it("greys a decided arc whose occupant has no court time yet (nothing played)", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1, completedRounds: 0 });
    const scale = colorScale("time", s);
    const numRounds = s.rounds.length;
    // p0 has zero on-court time → neutral grey, NOT the lowest step, which is a real value
    expect(scale(arc("p0", numRounds, false))).toMatch(PENDING);
    expect(scale(arc("p0", numRounds, false))).toBe(scale(arc(null)));
  });

  it("keeps a SUSPENDED arc lit like live (heat, not the grey pending tier) even at zero time", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1, completedRounds: 0 });
    const scale = colorScale("time", s);
    const numRounds = s.rounds.length;
    // same zero-time occupant: a plain projected arc is grey pending, but marked suspended it keeps heat
    expect(scale(arc("p0", numRounds, true, false, false))).toMatch(PENDING);      // projected, not in play
    expect(scale(arc("p0", numRounds, true, false, true))).toMatch(PLAYED);        // suspended → in play → heat
    expect(scale.pending!(arc("p0", numRounds, true, false, true))).toBe(false);   // not pending
  });

  it("exposes a `pending` predicate: true for projected / unknown / zero-time, false for played", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 }); // whole draw played
    const scale = colorScale("time", s);
    expect(typeof scale.pending).toBe("function");
    const final = Object.values(s.matches).find((m) => m.nextMatchId === null)!;
    const champ = final.winner === "p1" ? final.p1! : final.p2!;
    expect(scale.pending!(arc(champ, 1, false))).toBe(false); // played, decided
    expect(scale.pending!(arc(champ, 1, true))).toBe(true);   // projection
    expect(scale.pending!(arc(null, 1, false))).toBe(true);   // unknown occupant
  });

  it("keeps a live (in-progress) arc coloured by court time instead of greying it", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 }); // occupants have court time
    const scale = colorScale("time", s);
    const final = Object.values(s.matches).find((m) => m.nextMatchId === null)!;
    const champ = final.winner === "p1" ? final.p1! : final.p2!;
    // an undecided (projected) arc is pending grey — UNLESS the match is live, which still accrues time
    expect(scale.pending!(arc(champ, 1, true, false))).toBe(true);  // projected, not live → pending
    expect(scale.pending!(arc(champ, 1, true, true))).toBe(false);  // live → coloured by its court time
    expect(scale(arc(champ, 1, true, true))).toMatch(PLAYED);
  });

  it("keeps a JUST-STARTED live arc (zero recorded time) coloured, not grey pending", () => {
    // A live match before any duration is logged: cumulativeOnCourt skips matches with no
    // durationSec, so the occupant's through() is 0. The zero-time clause must NOT win over `live`,
    // or the arc would render grey "not played yet" while also carrying the live hatch and edge.
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1, completedRounds: 0 }); // nobody has time
    const scale = colorScale("time", s);
    expect(scale.pending!(arc("p0", s.rounds.length, true, true))).toBe(false); // live → not pending
    expect(scale(arc("p0", s.rounds.length, true, true))).toBe(TIME_STEPS.dark[0]); // the lowest step, never grey
    // the same arc, NOT live, stays pending grey
    expect(scale.pending!(arc("p0", s.rounds.length, true, false))).toBe(true);
    expect(scale(arc("p0", s.rounds.length, true, false))).toMatch(PENDING);
  });
});

describe("colorScale country lens", () => {
  it("highlights the selected country and mutes the rest", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    const ids = Object.keys(s.players);
    s.players[ids[0]] = { ...s.players[ids[0]], country: "ESP" };
    s.players[ids[1]] = { ...s.players[ids[1]], country: "FRA" };
    const sel = colorScale("country", s, "ESP");
    const none = colorScale("country", s);
    expect(sel(arc(ids[0]))).not.toBe(sel(arc(ids[1]))); // ESP highlighted, FRA muted
    expect(none(arc(ids[0]))).toBe(none(arc(ids[1])));   // no selection → both muted (same colour)
  });

  it("groups blank-country players under '—' so selecting that panel row lights them", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    const ids = Object.keys(s.players);
    s.players[ids[0]] = { ...s.players[ids[0]], country: "" }; // unenriched entrant
    s.players[ids[1]] = { ...s.players[ids[1]], country: "FRA" };
    const sel = colorScale("country", s, "—");
    expect(sel(arc(ids[0]))).not.toBe(sel(arc(ids[1]))); // "—" bucket highlighted, FRA muted
    expect(sel(arc(ids[0]))).toBe(colorScale("country", s, "FRA")(arc(ids[1]))); // same highlight colour
  });
});

describe("no projection wash (seed / country lenses)", () => {
  // every fill is hex since the seed bands landed, so "neutral" is asserted by identity with an
  // unknown-occupant arc's fill (always NEUTRAL) rather than by a #-vs-rgb prefix split
  it("seed lens: a projected arc is neutral — the favourite's band never forward-fills", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1, completedRounds: 0 });
    const scale = colorScale("seed", s);
    const neutral = scale(arc(null));
    expect(scale(arc("p0", s.rounds.length, false)), "decided band").toBe(seedTierColor(1)); // p0 = seed 1
    expect(scale(arc("p0", 1, true)), "projected neutral").toBe(neutral);
    expect(scale(arc("p0", 1, true, true)), "live keeps its band").toBe(seedTierColor(1));
    expect(scale.pending!(arc("p0", 1, true)), "pending flags projection").toBe(true);
    expect(scale.pending!(arc("p0", s.rounds.length, false)), "decided not pending").toBe(false);
    // the ELO sub-mode shares the same pending rule (synthetic players carry no ELO, so no band here)
    const elo = colorScale("seed", s, undefined, "elo");
    expect(elo(arc("p0", 1, true)), "projected neutral (elo)").toBe(neutral);
    expect(elo.pending!(arc("p0", 1, true)), "pending flags projection (elo)").toBe(true);
  });

  it("country lens: a projected arc never lights for the selected nation", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1, completedRounds: 0 });
    const nat = s.players["p0"].country;
    const scale = colorScale("country", s, nat);
    const lit = scale(arc("p0", s.rounds.length, false));            // decided arc lights up
    expect(scale(arc("p0", 1, true))).not.toBe(lit);                 // projected stays neutral…
    expect(scale(arc("p0", 1, true))).toBe(scale(arc(null)));
    expect(scale.pending!(arc("p0", 1, true))).toBe(true);           // …and joins the pending scaffold
  });
});

describe("court-time bands", () => {
  it("men: under 3h, 3 to 6, 6 to 10, 10 to 15, 15h and more", () => {
    const h = (hours: number) => timeStep(hours * 3600, "ATP");
    expect([0, 2.99, 3, 5.99, 6, 9.99, 10, 14.99, 15, 40].map(h)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
    expect(timeBandLabels("ATP")).toEqual(["under 3h", "3 to 6h", "6 to 10h", "10 to 15h", "15h+"]);
  });
  it("women play best of three, so their bands are shorter: under 2h, 2 to 4, 4 to 6, 6 to 9, 9h and more", () => {
    const h = (hours: number) => timeStep(hours * 3600, "WTA");
    expect([0, 1.99, 2, 3.99, 4, 5.99, 6, 8.99, 9, 40].map(h)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
    expect(timeBandLabels("WTA")).toEqual(["under 2h", "2 to 4h", "4 to 6h", "6 to 9h", "9h+"]);
  });
  it("has one more step than it has thresholds, and a colour for each in both themes", () => {
    for (const tour of ["ATP", "WTA"] as const) {
      expect(timeBandLabels(tour)).toHaveLength(TIME_BANDS[tour].length + 1);
      expect(TIME_STEPS.dark).toHaveLength(TIME_BANDS[tour].length + 1);
      expect(TIME_STEPS.light).toHaveLength(TIME_BANDS[tour].length + 1);
    }
  });
});

describe("court time, one match at a time", () => {
  it("men: under 1h30, then a step an hour, to 4h30 and more", () => {
    const h = (hours: number) => timeStep(hours * 3600, "ATP", "match");
    expect([0, 1.49, 1.5, 2.49, 2.5, 3.49, 3.5, 4.49, 4.5, 11].map(h)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
    expect(timeBandLabels("ATP", "match")).toEqual(["under 1h30", "1h30 to 2h30", "2h30 to 3h30", "3h30 to 4h30", "4h30+"]);
  });
  it("women: under 1h, then a step every half hour, to 2h30 and more", () => {
    const h = (hours: number) => timeStep(hours * 3600, "WTA", "match");
    expect([0, 0.99, 1, 1.49, 1.5, 1.99, 2, 2.49, 2.5, 5].map(h)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
    expect(timeBandLabels("WTA", "match")).toEqual(["under 1h", "1h to 1h30", "1h30 to 2h", "2h to 2h30", "2h30+"]);
  });
  it("has a step of the same ramp for every band, and leaves the summed bands as they are", () => {
    for (const tour of ["ATP", "WTA"] as const) {
      expect(MATCH_TIME_BANDS[tour]).toHaveLength(TIME_BANDS[tour].length);
      expect(timeBandLabels(tour, "total")).toEqual(timeBandLabels(tour));
      expect(timeStep(3 * 3600, tour, "total")).toBe(timeStep(3 * 3600, tour));
    }
  });

  it("paints each arc by the one match its occupant played in that ring's round, in either theme", () => {
    for (const tour of ["ATP", "WTA"] as const) {
      const s = makeSyntheticSnapshot({ tour, drawSize: 8, seed: 1 });
      const rounds = s.rounds.length;
      for (const theme of ["dark", "light"] as const) {
        const scale = colorScale("time", s, undefined, "seed", theme, "match");
        for (const m of Object.values(s.matches)) {
          for (const id of [m.p1!, m.p2!]) {
            const a = arc(id, rounds - m.roundIndex);
            expect(scale(a), `${tour} ${theme} ${m.id}`).toBe(TIME_STEPS[theme][timeStep(m.durationSec!, tour, "match")]);
            expect(scale.pending(a)).toBe(false);
          }
        }
        // the centre is the champion's: it reads as the final, the match it opens
        const final = s.matches[`${rounds - 1}-0`];
        expect(scale(arc(final[final.winner!]!, 0))).toBe(TIME_STEPS[theme][timeStep(final.durationSec!, tour, "match")]);
      }
    }
  });
  it("a long match after a short one is a strong arc outside a weak one: the step follows the match, not the sum", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 4, seed: 1 });
    const final = s.matches["1-0"], champ = final[final.winner!]!;
    const first = Object.values(s.matches).find((m) => m.roundIndex === 0 && (m.p1 === champ || m.p2 === champ))!;
    s.matches[first.id] = { ...first, durationSec: 5 * 3600 };
    s.matches["1-0"] = { ...final, durationSec: 3600 };
    const scale = colorScale("time", s, undefined, "seed", "dark", "match");
    expect(scale(arc(champ, 2))).toBe(TIME_STEPS.dark[4]);
    expect(scale(arc(champ, 1))).toBe(TIME_STEPS.dark[0]);
    // the summed lens, on the same draw, can only climb
    const total = colorScale("time", s);
    expect(total(arc(champ, 1))).toBe(TIME_STEPS.dark[timeStep(6 * 3600, "ATP")]);
  });
  it("leaves a match with no measured time neutral: a walkover, a duration nobody has, a round not played", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    const rounds = s.rounds.length;
    const [walk, unknown] = [s.matches["0-0"], s.matches["0-1"]];
    s.matches["0-0"] = { ...walk, status: "walkover" };            // still has a duration on it: not counted
    s.matches["0-1"] = { ...unknown, durationSec: null };
    const scale = colorScale("time", s, undefined, "seed", "dark", "match");
    for (const id of [walk.p1!, walk.p2!, unknown.p1!, unknown.p2!]) {
      expect(scale(arc(id, rounds))).toBe(NEUTRAL.dark);
      expect(scale.pending(arc(id, rounds))).toBe(true);
    }
    // the one who came through the walkover played a timed match in the next round: that arc has its colour
    const through = walk[walk.winner!]!;
    const next = s.matches[walk.nextMatchId!];
    expect(scale(arc(through, rounds - 1))).toBe(TIME_STEPS.dark[timeStep(next.durationSec!, "ATP", "match")]);
    // a first-round loser has no second-round match
    const out = unknown[unknown.winner === "p1" ? "p2" : "p1"]!;
    expect(scale.pending(arc(out, rounds - 1))).toBe(true);
    // a projection carries no hue; a match in play keeps a step before any time is logged
    expect(scale.pending(arc(through, rounds - 1, true))).toBe(true);
    expect(scale.pending(arc(walk.p1!, rounds, true, true))).toBe(false);
  });
  it("a match in play: its hatched arc is painted by the match's own running length, as its two players' arcs are", () => {
    // The arc a match in play hatches is the one its winner will hold: a ring further in than the two who
    // are playing it. Read as that ring's round it has no match yet, and every match in play would sit in
    // the lowest step however long it has run.
    const hatched = (s: ReturnType<typeof makeSyntheticSnapshot>, id: string) => {
      const tree = buildSunburst(s), node = nodeAt(tree, matchNodeId(tree, id))!;
      expect(node.live || node.suspended, `${id} is in play`).toBe(true);
      return node;
    };
    for (const [status, sec] of [["live", 4 * 3600], ["suspended", 3 * 3600]] as const) {
      // a semi-final, whose arc is a ring of the wheel; and the final, whose arc is the centre
      for (const [id, completedRounds] of [["1-0", 1], ["2-0", 2]] as const) {
        const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1, completedRounds });
        s.matches[id] = { ...s.matches[id], status, winner: null, durationSec: sec, durationProvisional: true };
        const node = hatched(s, id), scale = colorScale("time", s, undefined, "seed", "dark", "match");
        const step = TIME_STEPS.dark[timeStep(sec, "ATP", "match")];
        expect(step).not.toBe(TIME_STEPS.dark[0]);
        expect(scale(node), `${status}: the arc of ${id}`).toBe(step);
        for (const player of node.children) expect(scale(player), `${status}: a player of ${id}`).toBe(step);
      }
    }
    // before any time is logged it keeps the lowest step, never the grey of "not played yet"
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1, completedRounds: 1 });
    s.matches["1-0"] = { ...s.matches["1-0"], status: "live", winner: null, durationSec: null };
    const node = hatched(s, "1-0"), scale = colorScale("time", s, undefined, "seed", "dark", "match");
    expect(scale(node)).toBe(TIME_STEPS.dark[0]);
    expect(scale.pending(node)).toBe(false);
    // and the summed lens is untouched: there the arc carries its occupant's hours so far, this match among them
    s.matches["1-0"] = { ...s.matches["1-0"], durationSec: 4 * 3600, durationProvisional: true };
    const again = hatched(s, "1-0"), before = cumulativeOnCourt(s).through(again.occupant!, 0);
    expect(colorScale("time", s)(again)).toBe(TIME_STEPS.dark[timeStep(before + 4 * 3600, "ATP")]);
  });
  it("draws every arc of a draw in an ink that reaches 4.5:1 on its fill, as the summed lens does", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 32, seed: 3 });
    const depths = Array.from({ length: s.rounds.length + 1 }, (_, depth) => depth);
    for (const theme of ["dark", "light"] as const) {
      const scale = colorScale("time", s, undefined, "seed", theme, "match");
      const known = new Set<string>([...TIME_STEPS[theme], NEUTRAL[theme]]);
      for (const id of Object.keys(s.players)) {
        for (const a of depths.flatMap((depth) => [arc(id, depth), arc(id, depth, true), arc(id, depth, true, true)])) {
          const fill = scale(a);
          expect(known.has(fill), `${theme} ${fill}`).toBe(true); // no colour the summed lens doesn't have
          expect(contrast(INK[scale.ink(a)], fill), `${theme} ${fill}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});

describe("ramps that survive greyscale", () => {
  const ramps = { "court time": TIME_STEPS, seeds: SEED_STEPS };
  const page = { dark: "#0d1014", light: "#f6f4ef" };   // --bg; theme-sync.test.ts ties it to CHROME

  it.each(Object.entries(ramps))("%s: lightness moves one way only, in each theme", (_name, ramp) => {
    for (const theme of ["dark", "light"] as const) {
      const lum = ramp[theme].map(luminance);
      const rising = lum.every((l, i) => i === 0 || l > lum[i - 1]);
      const falling = lum.every((l, i) => i === 0 || l < lum[i - 1]);
      expect(rising || falling, `${theme}: ${lum.map((l) => l.toFixed(3)).join(" ")}`).toBe(true);
      // neighbouring steps are far enough apart to tell apart without hue
      for (let i = 1; i < lum.length; i++) expect(contrast(ramp[theme][i], ramp[theme][i - 1]), `${theme} step ${i}`).toBeGreaterThan(1.3);
    }
  });

  it.each(Object.entries(ramps))("%s: the strongest value is the step furthest from the page", (_name, ramp) => {
    for (const theme of ["dark", "light"] as const) {
      const fromPage = ramp[theme].map((c) => contrast(c, page[theme]));
      expect(fromPage).toEqual([...fromPage].sort((a, b) => a - b));   // climbs with the value
    }
  });

  it("neutral sits closer to the page than any step of either ramp", () => {
    for (const theme of ["dark", "light"] as const) {
      const neutral = contrast(NEUTRAL[theme], page[theme]);
      for (const c of [...TIME_STEPS[theme], ...SEED_STEPS[theme]]) expect(contrast(c, page[theme])).toBeGreaterThan(neutral);
    }
  });
});

describe("ink on a fill", () => {
  const AA = 4.5;
  const fills = (theme: "dark" | "light") =>
    [...TIME_STEPS[theme], ...SEED_STEPS[theme], NEUTRAL[theme], COUNTRY_HL[theme]];

  it("reaches 4.5:1 on every step of both ramps, in both themes", () => {
    for (const theme of ["dark", "light"] as const) {
      for (const fill of fills(theme)) {
        expect(contrast(INK[inkOn(fill)], fill), `${theme} ${fill}`).toBeGreaterThanOrEqual(AA);
      }
    }
  });

  it("is light on the deep steps and dark on the pale ones", () => {
    expect(TIME_STEPS.dark.map(inkOn)).toEqual(["light", "light", "light", "dark", "dark"]);
    expect(TIME_STEPS.light.map(inkOn)).toEqual(["dark", "dark", "dark", "dark", "light"]);
    expect(SEED_STEPS.dark.map(inkOn)).toEqual(["light", "light", "dark", "dark"]);
    expect(SEED_STEPS.light.map(inkOn)).toEqual(["dark", "dark", "dark", "light"]);
    expect(inkOn(NEUTRAL.dark)).toBe("light");
    expect(inkOn(NEUTRAL.light)).toBe("dark");
  });

  it("measures contrast as WCAG does", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#ffffff", "#000000")).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#777777")).toBe(1);
    expect(luminance("#ffffff")).toBeCloseTo(1, 5);
  });

  it("every arc of a draw, in every lens and theme, gets an ink that reaches 4.5:1 on its own fill", () => {
    // every player in every ring, decided and projected, plus a slot nobody has reached: all the fills a
    // wheel can show, without leaning on how the wheel lays its arcs out
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 32, seed: 3 });
    const depths = Array.from({ length: s.rounds.length + 1 }, (_, depth) => depth);
    const arcs = [arc(null), ...Object.keys(s.players).flatMap((id) =>
      depths.flatMap((depth) => [arc(id, depth), arc(id, depth, true), arc(id, depth, true, true)]))];
    const nation = Object.values(s.players)[0].country;
    for (const theme of ["dark", "light"] as const) {
      for (const dim of COLOR_DIMS) {
        const scale = colorScale(dim, s, nation, "seed", theme);
        const seen = new Set<string>();
        for (const a of arcs) {
          const fill = scale(a);
          seen.add(fill);
          expect(contrast(INK[scale.ink(a)], fill), `${theme} ${dim} ${fill}`).toBeGreaterThanOrEqual(AA);
        }
        expect(seen.size, `${theme} ${dim} paints more than one fill`).toBeGreaterThan(1);
      }
    }
  });
});
