// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { scoreLine } from "../derive/insight";
import { surname } from "../derive/player";
import { longestMatches, type LeaderRow, type LongMatchRow, type NationRow, type SeedProgress } from "../derive/standings";
import { makeSyntheticSnapshot } from "../fixtures/synthetic";
import { otherSide, type Match, type Snapshot } from "../model";
import {
  onNow, renderChampionLine, renderCountryPanel, renderLeaderboard, renderLongestMatches, renderOnNow, renderSeedPanel,
} from "./panels";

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
  { playerId: "a", name: "Carlos Alcaraz", short: "Alcaraz", country: "ESP", sec: 12000, provisional: false },
  { playerId: "b", name: "Jannik <Sinner>", short: "<Sinner>", country: "ITA", sec: 6000, provisional: true },
  { playerId: "c", name: "Casper Ruud", short: "Ruud", country: "NOR", sec: 3000, provisional: false },
];

describe("a name in a list", () => {
  it("is written whole and as the family name alone, so the row can show whichever fits; the text is there once", () => {
    const html = renderLeaderboard(rows, null);
    expect(html).toContain(`<span class="nm fit" data-short="Alcaraz"><span class="nm-full">Carlos Alcaraz</span></span>`);
    expect(html.match(/Carlos Alcaraz/g)).toHaveLength(1);
  });
});

describe("renderSeedPanel", () => {
  const prog: SeedProgress = {
    mode: "seed", total: 32, remaining: 1,
    rows: [
      { rank: 1, seed: 1, playerId: "a", name: "Sinner", short: "Sinner", elo: 2107.6, roundReached: 7, alive: true, upset: false },
      { rank: 6, seed: 6, playerId: "b", name: "Medvedev", short: "Medvedev", elo: 1980.2, roundReached: 1, alive: false, upset: true },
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
        { rank: 1, seed: null, playerId: "c", name: "Surger", short: "Surger", elo: 2010, roundReached: 2, alive: true, upset: false },
        { rank: 2, seed: 3, playerId: "d", name: "Djokovic", short: "Djokovic", elo: 1990, roundReached: 1, alive: false, upset: false },
      ],
    };
    const html = renderSeedPanel(eloProg, SLAM_ROUNDS, null);
    expect(html).toContain("Top 32 by Elo");
    expect(html).toContain("unseeded");   // the unseeded ELO #1 is flagged
    expect(html).toContain('<span class="sr-only">in the </span>R32');
    expect(html).toContain('<span class="sr-only">out in the </span>R64');
  });

  it("names the ratings' source and day under the toggle of the Elo list, and only there", () => {
    const eloList = (meta: Parameters<typeof renderSeedPanel>[4]) => renderSeedPanel({ ...prog, mode: "elo" }, SLAM_ROUNDS, null, false, meta);
    const caption = (html: string) => /<\/div><p class="sp-src" title="([^"]+)">([^<]+)<\/p><div class="seeds-in">/.exec(html)?.slice(1);
    expect(caption(eloList({ source: "ta-board", asOf: "2026-08-24" }))).toEqual([
      "Tennis Abstract's weekly ratings, frozen when the first match began — they do not change during the tournament.",
      "Elo · Tennis Abstract, as of 24 Aug",
    ]);
    expect(caption(eloList({ source: "replay", asOf: "2025-06-30" }))).toEqual([
      "Our own replay of every tour match up to the day before this tournament began.",
      "Elo · pre-tournament, as of 30 Jun",
    ]);
    expect(caption(eloList({ source: "replay", asOf: null }))?.[1]).toBe("Elo · pre-tournament");
    // a board read once play was under way is dated all the same, and not called frozen or pre-tournament
    const late = eloList({ source: "ta-board", asOf: "2026-07-13", afterStart: true });
    expect(caption(late)).toEqual([
      "Tennis Abstract's weekly ratings, read after this tournament had begun — they can include its results.",
      "Elo · Tennis Abstract, as of 13 Jul",
    ]);
    expect(late).toContain('title="Surface Elo"');
    expect(late).not.toContain("before the tournament");
    expect(eloList({ source: "ta-board", asOf: "2026-08-24" })).toContain('title="Surface Elo before the tournament"');
    expect(eloList(null)).not.toContain("sp-src");
    expect(eloList(undefined)).not.toContain("sp-src");
    expect(renderSeedPanel(prog, SLAM_ROUNDS, null, false, { source: "ta-board", asOf: "2026-08-24" })).not.toContain("sp-src");
  });
});

describe("renderCountryPanel", () => {
  const rows: NationRow[] = [
    { country: "ITA", entrants: 4, stillIn: 1, players: [{ id: "x", name: "Sinner", short: "Sinner", roundReached: 5, alive: true }] },
  ];
  it("renders a nation row with flag, counts and select action; expands the selected one", () => {
    const html = renderCountryPanel(rows, "ITA", SLAM_ROUNDS, null);
    expect(html).toMatch(/<span><img class="flag" src="[^"]*it[^"]*\.svg"/); // bundled SVG, not emoji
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
    // the star of a time still running, in a place of its own after the digits (.lb-est in panels.css)
    expect(html).toContain(`<span class="lb-time"><span class="lb-dur">1h40</span><span class="lb-est">*</span></span>`);
    expect(html).toContain(`<span class="lb-time"><span class="lb-dur">3h20</span></span>`); // 12000s = 200m = 3h20
    expect(html).toContain("width:100%");
  });
});

// Monday noon of a slam's second week (tests run in UTC), and a 16 draw with its first round played:
// the four quarterfinals have both players, the semifinals and the final nobody yet.
const NOW = Date.UTC(2026, 6, 6, 12, 0) / 1000;
const at = (h: number, m = 0, day = 0) => NOW + (day * 24 + h - 12) * 3600 + m * 60;
const midSlam = (): Snapshot => makeSyntheticSnapshot({ tour: "ATP", drawSize: 16, seed: 3, completedRounds: 1 });
const set = (s: Snapshot, id: string, over: Partial<Match>): Match => Object.assign(s.matches[id], over);
/** A quarterfinal being played, one held over, one with a published slot, and one with only its round's nominal day. */
function busyDay(): Snapshot {
  const s = midSlam();
  set(s, "1-0", { status: "live", score: [{ p1: 6, p2: 7, tb: 5 }, { p1: 3, p2: 2 }] });
  set(s, "1-1", { status: "suspended", score: [{ p1: 6, p2: 3 }, { p1: 2, p2: 2 }], scheduledStart: at(15, 40), scheduledCourt: "Court 12" });
  set(s, "1-2", { status: "scheduled", scheduledStart: at(17), scheduledPrecise: true, scheduledCourt: "Centre <Court>" });
  set(s, "1-3", { status: "notstarted", scheduledStart: at(11, 0, 1) });
  return s;
}
const names = (s: Snapshot, id: string) => [s.matches[id].p1!, s.matches[id].p2!].map((p) => surname(s.players[p].name));
const rowOf = (html: string, id: string) => html.split("<li>").find((r) => r.includes(`data-match="${id}"`)) ?? "";

describe("renderOnNow", () => {
  it("names what is on in three parts, in order: on court now, suspended, next", () => {
    const s = busyDay(), html = renderOnNow(s, NOW);
    const [live, held, next] = ["On court now", "Suspended", "Next"].map((h) => html.indexOf(`${h}</h2>`));
    expect(live).toBeGreaterThan(-1);
    expect(held).toBeGreaterThan(live);
    expect(next).toBeGreaterThan(held);
    // one row per match, each under its own heading, each a button that opens that match
    expect(html.match(/<button class="on-row" data-action="open-match" data-match="[^"]+"/g)).toHaveLength(3);
    expect(html.indexOf('data-match="1-0"')).toBeGreaterThan(live);
    expect(html.indexOf('data-match="1-0"')).toBeLessThan(held);
    expect(html.indexOf('data-match="1-1"')).toBeGreaterThan(held);
    expect(html.indexOf('data-match="1-1"')).toBeLessThan(next);
    expect(html.indexOf('data-match="1-2"')).toBeGreaterThan(next);
    expect(html).not.toContain('data-match="1-3"'); // a round's nominal day is not a published slot
    expect(html).not.toContain("data-occupant");    // a match row previews nobody's path
  });

  it("a live row carries both names with flag and seed, the sets so far, and the round", () => {
    const s = busyDay(), row = rowOf(renderOnNow(s, NOW), "1-0");
    const [a, b] = names(s, "1-0");
    const m = s.matches["1-0"];
    expect(row).toContain(`<span class="nm">${a}</span> <span class="seed"><span class="sr-only">seed </span>${s.players[m.p1!].seed}</span>`);
    expect(row).toContain(`<span class="nm">${b}</span> <span class="seed"><span class="sr-only">seed </span>${s.players[m.p2!].seed}</span>`);
    expect(row.match(/<img class="flag"/g)).toHaveLength(2);
    expect(row).toContain(`<span class="on-rd">QF</span>`);
    // player 1 lost the tiebreak 5-7: the 5 sits on their 6, and the set is player 2's
    expect(row).toContain(`<span class="on-set">6<sup>5</sup></span><span class="on-set">3</span>`);
    expect(row).toContain(`<span class="on-set won">7</span><span class="on-set">2</span>`);
    // and the same in a sentence, since the columns read out as a string of digits
    expect(row).toContain(`aria-label="Quarterfinal: ${a} against ${b}, 6-7(5) 3-2"`);
  });

  it("a suspended row says when it resumes, when that is known", () => {
    const s = busyDay();
    const [a, b] = names(s, "1-1");
    const row = rowOf(renderOnNow(s, NOW), "1-1");
    expect(row).toContain(`<span class="on-note">Resumes Today 15:40, Court 12</span>`);
    expect(row).toContain(`aria-label="Quarterfinal: ${a} against ${b}, 6-3 2-2, resumes Today 15:40, Court 12"`);
    delete s.matches["1-1"].scheduledStart;
    expect(rowOf(renderOnNow(s, NOW), "1-1")).not.toContain("Resumes");
  });

  it("a next row gives its time and court, escaped", () => {
    const row = rowOf(renderOnNow(busyDay(), NOW), "1-2");
    expect(row).toContain(`<span class="on-slot"><span>Today 17:00</span><span class="on-court">Centre &lt;Court&gt;</span></span>`);
    expect(row).not.toContain("Centre <Court>");
  });

  it("leaves a part out, heading and all, when nothing is in it", () => {
    const quiet = midSlam();
    expect(renderOnNow(quiet, NOW)).toBe(""); // nothing live, held over or given a slot
    const onlyLive = midSlam();
    set(onlyLive, "1-0", { status: "live", score: [{ p1: 1, p2: 0 }] });
    const html = renderOnNow(onlyLive, NOW);
    expect(html).toContain("On court now");
    expect(html).not.toContain("Suspended");
    expect(html).not.toContain("Next");
    expect(html.match(/<h2>/g)).toHaveLength(1);
  });
});

describe("onNow", () => {
  it("next is the soonest six with a published slot that still stands and someone to name", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 16, seed: 3, completedRounds: 0 });
    const first = s.rounds[0].matchIds; // eight, all with both players
    first.forEach((id, i) => set(s, id, { status: "scheduled", scheduledStart: at(20 - i), scheduledPrecise: true }));
    set(s, "1-0", { status: "notstarted", scheduledStart: at(12, 30), scheduledPrecise: true }); // nobody has reached it
    set(s, first[7], { scheduledStart: at(1) });                                                 // 11h ago: the slot has lapsed
    const { live, suspended, next } = onNow(s, NOW);
    expect(live).toEqual([]);
    expect(suspended).toEqual([]);
    expect(next.map((m) => m.id)).toEqual([6, 5, 4, 3, 2, 1].map((i) => first[i]));
  });

  it("a match the feed already decided is not on court, whatever its status still says", () => {
    const s = midSlam();
    set(s, "1-0", { status: "live", winner: "p1" });
    expect(onNow(s, NOW).live).toEqual([]);
  });
});

describe("renderChampionLine", () => {
  it("names the champion and the final's score, read from the winner's side, on a button that opens the final", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3 });
    const final = s.matches[s.rounds[s.rounds.length - 1].matchIds[0]];
    const champ = s.players[final[final.winner!]!], runnerUp = s.players[final[otherSide(final.winner!)]!];
    const html = renderChampionLine(s);
    expect(html).toContain(`data-action="open-match" data-match="${final.id}"`);
    expect(html).toContain(`<b>${champ.name}</b> beat ${surname(runnerUp.name)} in the final, ` +
      `<span class="champ-score">${scoreLine(final.score, final.winner!)}</span>`);
    expect(html).not.toContain("still in");
  });

  it("says how a final that was not played out ended, and nothing while there is no winner", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3 });
    const final = s.matches[s.rounds[s.rounds.length - 1].matchIds[0]];
    final.status = "retired";
    expect(renderChampionLine(s)).toContain("</span> (retired)");
    Object.assign(final, { status: "walkover", score: null });
    expect(renderChampionLine(s)).toContain("in the final by walkover</span>");
    final.winner = null;
    expect(renderChampionLine(s)).toBe("");
  });
});

describe("the lens lists of a finished draw", () => {
  it("never say 'still in': the seeds are named for how far they got, a nation for how many it sent", () => {
    const prog: SeedProgress = {
      mode: "seed", total: 32, remaining: 1,
      rows: [{ rank: 1, seed: 1, playerId: "a", name: "Sinner", short: "Sinner", elo: 2107.6, roundReached: 7, alive: true, upset: false }],
    };
    const seeds = renderSeedPanel(prog, SLAM_ROUNDS, null, true);
    expect(seeds).toContain("<h2>How far the seeds got</h2>");
    expect(seeds).not.toContain("1 / 32");
    expect(renderSeedPanel({ ...prog, mode: "elo" }, SLAM_ROUNDS, null, true)).toContain("<h2>How far the top 32 by Elo got</h2>");
    const nations: NationRow[] = [
      { country: "ITA", entrants: 4, stillIn: 1, players: [] },
      { country: "NOR", entrants: 1, stillIn: 0, players: [] },
    ];
    const html = renderCountryPanel(nations, undefined, SLAM_ROUNDS, null, true);
    expect(html).toContain("<b>4</b> players");
    expect(html).toContain("<b>1</b> player<");
    for (const out of [seeds, html]) expect(out).not.toContain("still in");
    // while it is being played, both still count who is left
    expect(renderCountryPanel(nations, undefined, SLAM_ROUNDS, null)).toContain("<b>1</b> of 4 still in");
  });
});

describe("the court-time lens's own switch", () => {
  /** The switch as a list of [what it picks, its words, whether it is the one picked]. */
  const toggle = (html: string) => {
    const group = /<div class="seg wide" role="group" aria-label="Court time shows">(.*?)<\/div>/.exec(html)![1];
    return [...group.matchAll(/data-action="time-mode" data-mode="(\w+)" aria-pressed="(\w+)">([^<]+)</g)].map((m) => [m[1], m[3], m[2]]);
  };
  it("heads both lists, with the list on show marked as the one picked", () => {
    expect(toggle(renderLeaderboard(rows, null))).toEqual([["total", "Total so far", "true"], ["match", "This match", "false"]]);
    expect(toggle(renderLongestMatches([], SLAM_ROUNDS))).toEqual([["total", "Total so far", "false"], ["match", "This match", "true"]]);
  });
  it("is there when the list has nothing to rank, so the other list can still be reached", () => {
    expect(toggle(renderLeaderboard([], null))).toHaveLength(2);
    expect(renderLeaderboard(rows, null).indexOf("Court time shows")).toBeLessThan(renderLeaderboard(rows, null).indexOf("<h2>"));
  });
});

describe("renderLongestMatches", () => {
  const long: LongMatchRow[] = [
    { matchId: "6-0", roundIndex: 6, names: ["Sinner", "Zverev"], sec: 15120, provisional: false },
    { matchId: "4-2", roundIndex: 4, names: ["<Alcaraz>", "Davidovich Fokina"], sec: 7560, provisional: true },
    { matchId: "0-17", roundIndex: 0, names: ["Ruud", "Paul"], sec: 6000, provisional: false },
  ];
  const listOf = (html: string) => {
    const el = document.createElement("div");
    el.innerHTML = html;
    return el;
  };
  it("is one row per match, in the order given: rank, the two family names, the round, a bar, the time", () => {
    const el = listOf(renderLongestMatches(long, SLAM_ROUNDS));
    expect(el.querySelector("h2")!.textContent).toBe("Longest matches");
    const said = [...el.querySelectorAll("ol > li > button")].map((b) => [...b.children].map((c) => c.textContent).join(" | "));
    expect(said).toEqual(["1 | Sinner – ZverevF |  | 4h12", "2 | <Alcaraz> – Davidovich FokinaQF |  | 2h06*", "3 | Ruud – PaulR128 |  | 1h40"]);
    expect([...el.querySelectorAll(".lm-rd")].map((r) => r.textContent)).toEqual(["F", "QF", "R128"]);
    expect([...el.querySelectorAll<HTMLElement>(".bar i")].map((i) => i.style.width)).toEqual(["100%", "50%", "40%"]);
    expect(el.querySelector(".lm-names i, .lm-names alcaraz")).toBeNull(); // a name is text, never markup
  });
  it("lays a row out as the leaderboard lays out a player, time and star included", () => {
    const html = renderLongestMatches(long, SLAM_ROUNDS);
    expect((html.match(/<button class="row lb-row lm-row"/g) ?? [])).toHaveLength(3);
    expect(html).toContain(`<span class="lb-time"><span class="lb-dur">2h06</span><span class="lb-est">*</span></span>`);
    expect(html).toContain(`<span class="lb-time"><span class="lb-dur">4h12</span></span>`);
  });
  it("makes each row a button that opens its match, and says the row in a sentence", () => {
    const buttons = [...listOf(renderLongestMatches(long, SLAM_ROUNDS)).querySelectorAll<HTMLElement>("button.lm-row")];
    expect(buttons.map((b) => [b.dataset.action, b.dataset.match])).toEqual([["open-match", "6-0"], ["open-match", "4-2"], ["open-match", "0-17"]]);
    expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual([
      "Final: Sinner against Zverev, 4h12", "Quarterfinal: <Alcaraz> against Davidovich Fokina, about 2h06", "Round of 128: Ruud against Paul, 1h40",
    ]);
    expect(buttons.every((b) => !b.hasAttribute("data-player"))).toBe(true); // a match, not a player to pin
  });
  it("says there is nothing to rank when fewer than three matches have a time, as the leaderboard does", () => {
    for (const sparse of [long.slice(0, 2), []]) {
      const html = renderLongestMatches(sparse, SLAM_ROUNDS);
      expect(html).not.toContain("lm-row");
      expect(html).toContain(`<div class="panel-empty">No match times for this draw yet</div>`);
    }
  });
  it("lists a real draw's matches longest first, a walkover and an untimed match left out", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 16, seed: 4 });
    const [first, second] = longestMatches(s).map((r) => r.matchId);
    s.matches[first] = { ...s.matches[first], status: "walkover" };
    s.matches[second] = { ...s.matches[second], durationSec: null };
    const el = listOf(renderLongestMatches(longestMatches(s), s.rounds));
    const ids = [...el.querySelectorAll<HTMLElement>("button.lm-row")].map((b) => b.dataset.match!);
    expect(ids).toHaveLength(10);
    expect(ids).not.toContain(first);
    expect(ids).not.toContain(second);
    const secs = ids.map((id) => s.matches[id].durationSec!);
    expect(secs).toEqual([...secs].sort((a, b) => b - a));
  });
});
