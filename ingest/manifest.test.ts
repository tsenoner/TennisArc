import { describe, it, expect } from "vitest";
import { slamStatus, availableSlamOf } from "./manifest";
import { match, player } from "../src/fixtures/entities";
import type { Match, Snapshot } from "../src/model";

function snap(matches: Partial<Match>[], tournament: Partial<Snapshot["tournament"]> = {}): Snapshot {
  const m: Record<string, Match> = {};
  matches.forEach((p, i) => {
    m[String(i)] = match({ id: String(i), slot: i, ...p });
  });
  return {
    schemaVersion: 2, generatedAt: "2026-06-09T00:00:00.000Z", tour: "ATP",
    tournament: { slam: "roland-garros", name: "Roland Garros", year: 2026, surface: "Clay",
      sofaUniqueTournamentId: 2480, sofaSeasonId: 85951, drawSize: 128, ...tournament },
    players: {}, matches: m, rounds: [],
  };
}

// RG 2026 window is [2026-05-18, 2026-06-16) — see SLAMS in ingest/config.ts.
const D = (s: string): Date => new Date(s);

describe("slamStatus", () => {
  it("classifies a past slam with a scheduled (never-decided) final as complete, not live", () => {
    // the issue #19 regression: an unscraped final must not keep an old slam 'live'
    expect(slamStatus(snap([{ nextMatchId: null, status: "scheduled", winner: null }], { year: 2021 }), D("2026-06-12T00:00:00Z"))).toBe("complete");
  });
  it("is live when in-window and a match is in play", () => {
    expect(slamStatus(snap([{ nextMatchId: null, status: "scheduled" }, { id: "1", nextMatchId: "x", status: "live" }]), D("2026-05-25T00:00:00Z"))).toBe("live");
  });
  it("is live when in-window and the draw is up but the final isn't decided", () => {
    expect(slamStatus(snap([{ nextMatchId: null, status: "scheduled" }]), D("2026-05-22T00:00:00Z"))).toBe("live");
  });
  it("is complete when in-window and the final is decided", () => {
    expect(slamStatus(snap([{ nextMatchId: null, status: "finished", winner: "p1" }]), D("2026-06-08T00:00:00Z"))).toBe("complete");
  });
  it("stays live while a match is suspended (paused mid-play counts as in progress)", () => {
    expect(slamStatus(snap([
      { nextMatchId: null, status: "finished", winner: "p1" },
      { id: "1", nextMatchId: "x", status: "suspended" },
    ]), D("2026-06-08T00:00:00Z"))).toBe("live");
  });
  it("is upcoming when the event window hasn't opened yet", () => {
    expect(slamStatus(snap([{ nextMatchId: null, status: "scheduled" }], { slam: "us-open", name: "US Open", surface: "Hard" }), D("2026-06-12T00:00:00Z"))).toBe("upcoming");
  });
  it("falls back to the final-decided test for an unknown slam (no window)", () => {
    expect(slamStatus(snap([{ nextMatchId: null, status: "finished", winner: "p1" }], { slam: "atp-finals" }), D("2026-06-12T00:00:00Z"))).toBe("complete");
    expect(slamStatus(snap([{ nextMatchId: null, status: "scheduled" }], { slam: "atp-finals" }), D("2026-06-12T00:00:00Z"))).toBe("live");
  });
});

describe("availableSlamOf", () => {
  it("derives a manifest entry from a snapshot, threading now into status", () => {
    expect(availableSlamOf(snap([{ nextMatchId: null, status: "finished", winner: "p1" }]), D("2026-06-08T00:00:00Z"))).toEqual({
      tour: "ATP", year: 2026, slam: "roland-garros", name: "Roland Garros", surface: "Clay",
      status: "complete", generatedAt: "2026-06-09T00:00:00.000Z", drawSize: 128,
    });
  });

  // The final's `winner` is a side ("p1" / "p2"), not a player: the champion is whoever stands on that side.
  it("names the champion once the final is decided: the player on the winning side", () => {
    const won = (winner: "p1" | "p2") => {
      const s = snap([{ nextMatchId: null, status: "finished", p1: "a", p2: "b", winner }]);
      s.players = { a: player("a", { name: "Jannik Sinner" }), b: player("b", { name: "Carlos Alcaraz" }) };
      return availableSlamOf(s, D("2026-06-08T00:00:00Z")).champion;
    };
    expect(won("p1")).toBe("Jannik Sinner");
    expect(won("p2")).toBe("Carlos Alcaraz");
  });
  it("names no champion while the final is undecided, or when its winner is not among the players", () => {
    const open = snap([{ nextMatchId: null, status: "scheduled", p1: "a", p2: "b", winner: null }]);
    open.players = { a: player("a"), b: player("b") };
    expect(availableSlamOf(open, D("2026-06-08T00:00:00Z"))).not.toHaveProperty("champion");
    const unknown = snap([{ nextMatchId: null, status: "finished", p1: "a", p2: "b", winner: "p1" }]);
    expect(availableSlamOf(unknown, D("2026-06-08T00:00:00Z"))).not.toHaveProperty("champion");
  });
  it("carries a tour event's tier and days, and reads its status from those days", () => {
    const event = (now: string) => availableSlamOf(snap([{ nextMatchId: null, status: "scheduled" }],
      { slam: "halle", name: "Halle", surface: "Grass", drawSize: 32, tier: "500", start: "2026-06-15", end: "2026-06-21" }), D(now));
    expect(event("2026-06-16T00:00:00Z")).toMatchObject({ slam: "halle", tier: "500", start: "2026-06-15", end: "2026-06-21", status: "live" });
    expect(event("2026-06-01T00:00:00Z").status).toBe("upcoming");
    expect(event("2026-07-01T00:00:00Z").status).toBe("complete"); // long over: complete even with its final undecided
  });
  it("names the champion of a decided final: the player on the winning side, not the side", () => {
    const done = snap([{ nextMatchId: null, status: "finished", winner: "p2", p1: "11", p2: "22" }]);
    done.players = { "11": player("11", { name: "Lost It" }), "22": player("22", { name: "Won It" }) };
    expect(availableSlamOf(done, D("2026-06-08T00:00:00Z")).champion).toBe("Won It");
    const open = snap([{ nextMatchId: null, status: "scheduled", winner: null, p1: "11", p2: "22" }]);
    open.players = done.players;
    expect(availableSlamOf(open, D("2026-06-08T00:00:00Z"))).not.toHaveProperty("champion");
  });
});
