import { describe, expect, it } from "vitest";
import type { LeaderRow, NationRow, SeedProgress } from "../derive/standings";
import { renderCountryPanel, renderLeaderboard, renderSeedPanel } from "./panels";

const SLAM_ROUNDS = [
  { index: 0, name: "Round of 128", size: 128, matchIds: [] },
  { index: 1, name: "Round of 64", size: 64, matchIds: [] },
  { index: 2, name: "Round of 32", size: 32, matchIds: [] },
  { index: 3, name: "Round of 16", size: 16, matchIds: [] },
  { index: 4, name: "Quarterfinal", size: 8, matchIds: [] },
  { index: 5, name: "Semifinal", size: 4, matchIds: [] },
  { index: 6, name: "Final", size: 2, matchIds: [] },
];
const rows: LeaderRow[] = [
  { playerId: "a", name: "Carlos Alcaraz", country: "ESP", sec: 12000, provisional: false },
  { playerId: "b", name: "Jannik <Sinner>", country: "ITA", sec: 6000, provisional: true },
  { playerId: "c", name: "Casper Ruud", country: "NOR", sec: 3000, provisional: false },
];

describe("renderSeedPanel", () => {
  const prog: SeedProgress = {
    mode: "seed", total: 32, remaining: 1,
    rows: [
      { rank: 1, seed: 1, playerId: "a", name: "Sinner", elo: 2107.6, roundReached: 7, alive: true, upset: false },
      { rank: 6, seed: 6, playerId: "b", name: "Medvedev", elo: 1980.2, roundReached: 1, alive: false, upset: true },
    ],
  };
  it("shows the seeds-in count, the champion, ELO, and a fallen seed's exit round (not the giant-killer)", () => {
    const html = renderSeedPanel(prog, SLAM_ROUNDS, "a");
    expect(html).toContain("1 / 32");
    expect(html).toContain("Seeds still in");
    expect(html).toContain("Sinner");
    expect(html).toContain("Champion");        // roundReached 7 ≥ rounds.length
    expect(html).toContain("Medvedev");
    expect(html).toContain("R64");             // fell in the Round of 64
    expect(html).toContain(">upset</span>");   // without naming who beat them
    expect(html).toContain("2108");            // surface ELO, rounded, shown persistently
    // the picked player's row, and only theirs, is marked — for the eye and for a screen reader
    expect(html).toMatch(/row-pinned" data-action="player" data-player="a" data-occupant="a" aria-pressed="true"/);
    expect(html).toMatch(/data-player="b" data-occupant="b" aria-pressed="false"/);
    expect(html).toContain('data-action="seed-sort"'); // the Seed | ELO toggle is present
  });

  it("Elo sort retitles the panel, tags unseeded contenders, and says in words who is still in", () => {
    const eloProg: SeedProgress = {
      mode: "elo", total: 32, remaining: 2,
      rows: [
        { rank: 1, seed: null, playerId: "c", name: "Surger", elo: 2010, roundReached: 2, alive: true, upset: false },
        { rank: 2, seed: 3, playerId: "d", name: "Djokovic", elo: 1990, roundReached: 1, alive: false, upset: false },
      ],
    };
    const html = renderSeedPanel(eloProg, SLAM_ROUNDS, null);
    expect(html).toContain("Top 32 by Elo");
    expect(html).toContain("unseeded");   // the unseeded ELO #1 is flagged
    expect(html).toContain('<span class="sr-only">in the </span>R32');
    expect(html).toContain('<span class="sr-only">out in the </span>R64');
  });
});

describe("renderCountryPanel", () => {
  const rows: NationRow[] = [
    { country: "ITA", entrants: 4, stillIn: 1, players: [{ id: "x", name: "Sinner", roundReached: 5, alive: true }] },
  ];
  it("renders a nation row with flag, counts and select action; expands the selected one", () => {
    const rounds = [
      { index: 0, name: "Round of 128", size: 128, matchIds: [] },
      { index: 1, name: "Round of 64", size: 64, matchIds: [] },
      { index: 2, name: "Round of 32", size: 32, matchIds: [] },
      { index: 3, name: "Round of 16", size: 16, matchIds: [] },
      { index: 4, name: "Quarterfinal", size: 8, matchIds: [] },
      { index: 5, name: "Semifinal", size: 4, matchIds: [] },
      { index: 6, name: "Final", size: 2, matchIds: [] },
    ];
    const html = renderCountryPanel(rows, "ITA", rounds, null);
    expect(html).toMatch(/<span class="ct-flag"><img class="flag" src="[^"]*it[^"]*\.svg"/); // bundled SVG, not emoji
    expect(html).toContain('data-action="country"');
    expect(html).toContain('data-country="ITA"');
    expect(html).toContain("Sinner"); // expanded because ITA is selected
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('data-action="player" data-player="x" data-occupant="x"');
  });
});

describe("renderLeaderboard", () => {
  it("shows an empty state (no rows) when fewer than 3 players qualify (too sparse to rank honestly)", () => {
    for (const sparse of [rows.slice(0, 2), []]) {
      const html = renderLeaderboard(sparse, null);
      expect(html).not.toContain("lb-row"); // no ranking rendered
      expect(html).toContain("panel-empty"); // explains the absence instead of a 1-2 row "leaderboard"
    }
  });

  it("renders one row per leader with rank, escaped name, bar and formatted time", () => {
    const html = renderLeaderboard(rows, null);
    expect((html.match(/<button class="row lb-row"/g) ?? []).length).toBe(3);
    expect(html).toContain("Carlos Alcaraz");
    expect(html).toContain("Jannik &lt;Sinner&gt;"); // escaped, no raw <
    expect(html).not.toContain("Jannik <Sinner>");
    expect(html).toContain("3h20"); // 12000s = 200m = 3h20
    expect(html).toContain("*"); // provisional marker on the live leader
    expect(html).toContain("width:100%");
  });
});
