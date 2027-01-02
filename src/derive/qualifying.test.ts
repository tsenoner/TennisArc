import { describe, expect, it } from "vitest";
import { drawWith, QUALIFYING } from "../fixtures/qualifying";
import { qualifyingField, qualifyingRoad, qualifyingRoundName } from "./qualifying";

describe("qualifyingRoundName", () => {
  it("names the last round for what it decides, in an event of two rounds or three", () => {
    expect([1, 2, 3].map((r) => qualifyingRoundName(r, 3))).toEqual(["Qualifying round 1", "Qualifying round 2", "Final qualifying round"]);
    expect([1, 2].map((r) => qualifyingRoundName(r, 2))).toEqual(["Qualifying round 1", "Final qualifying round"]);
  });
});

describe("qualifyingRoad", () => {
  it("is a qualifier's wins, first round first", () => {
    const road = qualifyingRoad(drawWith(QUALIFYING), "7");
    expect(road.map((s) => [s.match.round, s.won, s.rival.name])).toEqual([[1, true, "Bea Bond"], [2, true, "Cy Cole"], [3, true, "Dee Dunn"]]);
  });
  it("ends with the defeat for a lucky loser", () => {
    const road = qualifyingRoad(drawWith(QUALIFYING), "9");
    expect(road.map((s) => [s.match.round, s.won, s.rival.name])).toEqual([[1, true, "Eve Ellis"], [2, true, "Fay Ford"], [3, false, "Ann Archer"]]);
  });
  it("is empty for a player who played no qualifying, and for a draw with no data", () => {
    expect(qualifyingRoad(drawWith(QUALIFYING), "1")).toEqual([]);
    expect(qualifyingRoad(drawWith(), "7")).toEqual([]);
  });
});

describe("qualifyingField", () => {
  it("is null for a draw with no qualifying data", () => {
    expect(qualifyingField(drawWith())).toBeNull();
    expect(qualifyingField(drawWith([]))).toBeNull();
  });
  it("has a block per qualifying place, with the matches that won it, latest first", () => {
    const { qualifiers } = qualifyingField(drawWith(QUALIFYING))!;
    expect(qualifiers.map((e) => e.who.name)).toEqual(["Ann Archer", "Gus Gray"]);
    expect(qualifiers[0].steps.map((s) => [s.match.round, s.won])).toEqual([[3, true], [2, true], [1, true]]);
    expect(qualifiers[1].steps.map((s) => s.rival.name)).toEqual(["Jo Jay", "Ian Ives", "Hal Hart"]); // told apart by name: the draw has no id for him
  });
  it("lists whoever lost in qualifying and is in the draw as a lucky loser, their defeat first", () => {
    const { luckyLosers } = qualifyingField(drawWith(QUALIFYING))!;
    expect(luckyLosers.map((e) => e.who.name)).toEqual(["Dee Dunn"]);
    expect(luckyLosers[0].steps.map((s) => [s.match.round, s.won])).toEqual([[3, false], [2, true], [1, true]]);
  });
  it("counts the places by its fullest round, so a final round still being played is seen to be short", () => {
    expect(qualifyingField(drawWith(QUALIFYING))!.places).toBe(2); // two final-round matches, both played
    const partial = QUALIFYING.filter((m) => !(m.round === 3 && m.winner.name === "Gus Gray"));
    const field = qualifyingField(drawWith(partial))!;
    expect([field.qualifiers.length, field.places]).toEqual([1, 2]); // three second-round matches leave two places
    expect(qualifyingField(drawWith(QUALIFYING.filter((m) => m.round < 3)))!.qualifiers).toEqual([]);
  });
  it("does not take a loser for a lucky one when the draw has no such player", () => {
    const stale = QUALIFYING.map((m) => (m.loser.id === "9" ? { ...m, loser: { ...m.loser, id: "gone" } } : m));
    expect(qualifyingField(drawWith(stale))!.luckyLosers).toEqual([]);
  });
});
