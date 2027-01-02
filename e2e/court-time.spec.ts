// Court time one match at a time, and how long each set took. The court-time lens has a switch over its
// list, "Total so far | This match": it changes the list, the key and the wheel's colours, and the page's
// address carries it (`?sub=match`), so a reload, a shared link and the browser's Back bring the same view.
// And the card of a match whose sets were timed has a row of their minutes under the score, which may take
// no room from the two names. The unit tests hold the words and the address; here a real browser is asked
// what only it can say: that the switch takes a press, that a reload and Back restore the view, that the
// wheel stays where it is, and how wide a column is.
import type { Page } from "@playwright/test";
import { timeBandLabels } from "../src/color";
import { boxOf, click, expect, open, painted, press, settled, test } from "./support/app";
import { DRAW_PATH, PLAYERS, served } from "./support/draws";
import { SCREENS, onScreen } from "./support/viewports";

/** The finished draw with a time for every set. Its matches and their lengths are the seed's own, so what
 *  the list has to show is read from here for both draws: nothing is kept as a number. */
const DRAW = served("timed").snapshot!;
const TIMED = Object.values(DRAW.matches).filter((m) => m.durationSec != null);
const lengthOf = (id: string): number => DRAW.matches[id]?.durationSec ?? -1;

/** The card a row of set times is tightest on: the most sets, and of those the longest match. */
const MATCH = Object.values(DRAW.matches).filter((m) => m.setSec)
  .sort((a, b) => b.setSec!.length - a.setSec!.length || b.durationSec! - a.durationSec!)[0];

const SWITCH = (mode: "total" | "match"): string => `[data-action="time-mode"][data-mode="${mode}"]`;

/** The page's address, without its host: what a visitor would copy. */
const address = (page: Page): string => { const url = new URL(page.url()); return url.pathname + url.search + url.hash; };

/** What the court-time lens shows now: the list's heading, which side of the switch is taken, the key's
 *  steps in words, the colour of every arc, and the matches its rows open (none in the list of players). */
const shown = (page: Page) => page.evaluate(() => ({
  heading: document.querySelector(".leaderboard h2")?.textContent ?? "no list",
  taken: [...document.querySelectorAll<HTMLElement>('[data-action="time-mode"]')].filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.dataset.mode),
  key: [...document.querySelectorAll(".legend .legend-step")].map((step) => step.parentElement!.textContent!.toLowerCase()),
  fills: [...document.querySelectorAll(".chart path.arc")].map((arc) => getComputedStyle(arc).fill),
  rows: [...document.querySelectorAll<HTMLElement>(".leaderboard .lm-row")].map((row) => row.dataset.match!),
  players: document.querySelectorAll('.leaderboard .lb-row[data-action="player"]').length,
}));
type Shown = Awaited<ReturnType<typeof shown>>;

/** Each player's time summed so far: the list of players, under the summed hours' key. */
function summed(now: Shown, where: string): void {
  expect(now.heading, `the list's heading, ${where}`).toBe("Most time on court");
  expect(now.taken, `the side of the switch that is taken, ${where}`).toEqual(["total"]);
  expect(now.key, `the key's steps, ${where}`).toEqual(timeBandLabels(DRAW.tour, "total"));
  expect(now.players, `players in the list, ${where}`).toBeGreaterThan(2);
  expect(now.rows, `rows that open a match, ${where}`).toEqual([]);
}

/** One match at a time: the draw's longest matches, longest first, under the key for a single match. */
function byMatch(now: Shown, where: string): void {
  expect(now.heading, `the list's heading, ${where}`).toBe("Longest matches");
  expect(now.taken, `the side of the switch that is taken, ${where}`).toEqual(["match"]);
  expect(now.key, `the key's steps, ${where}`).toEqual(timeBandLabels(DRAW.tour, "match"));
  expect(now.players, `rows that pick a player, ${where}`).toBe(0);
  expect(now.rows.length, `matches in the list, ${where}`).toBe(Math.min(10, TIMED.length));
  const lengths = now.rows.map(lengthOf);
  expect(lengths, `the lengths of the matches listed, which have to be the draw's longest, longest first, ${where}`)
    .toEqual(TIMED.map((m) => m.durationSec!).sort((a, b) => b - a).slice(0, lengths.length));
}

for (const screen of ["se", "lap"] as const) {
  test.describe(`${screen}, done`, () => {
    test.use({ ...onScreen(SCREENS[screen]), draw: "done" });

    test("the court-time switch changes the list, the key and the wheel, and the address brings the view back", async ({ page }) => {
      // what this is here for: if the seed's draw changes, keep enough timed matches in it for a list
      expect(TIMED.length, "matches of the finished draw with a length on record").toBeGreaterThan(10);
      await open(page);
      const wheel = await boxOf(page, ".chart"), first = await shown(page);
      summed(first, "as opened");
      expect(address(page), "the address, as opened").toBe(DRAW_PATH);

      // a real press: a finger's on the phone, where the switch is under the wheel and has to be scrolled to
      await press(page, page.locator(SWITCH("match")));
      await expect(page.locator(".leaderboard h2"), 'the list\'s heading after a press on "This match"').toHaveText("Longest matches");
      const match = await shown(page);
      byMatch(match, 'after a press on "This match"');
      expect(address(page), 'the address after a press on "This match"').toBe(`${DRAW_PATH}?sub=match`);
      expect(match.fills.length, "arcs on the wheel, one match at a time").toBe(first.fills.length);
      expect(match.fills, "the colours of the wheel's arcs, one match at a time: some arc has to have another").not.toEqual(first.fills);
      // The owner's first rule: the wheel is where it was and the size it was, and nothing is cut or too
      // wide. The press scrolled a phone down to the switch, so the wheel is brought back first.
      await page.evaluate(() => window.e2e.wheelBack());
      expect(await boxOf(page, ".chart"), "the wheel, with the longest matches listed").toBe(wheel);
      expect(await page.evaluate(() => [...window.e2e.cutText(), ...window.e2e.wider()]), "text that is cut and boxes that hold something wider, with the longest matches listed").toEqual([]);

      // the address is the whole of the view: a reload (as a shared link would) comes back to it
      await page.reload();
      await settled(page);
      byMatch(await shown(page), "after a reload at ?sub=match");
      expect(address(page), "the address after a reload at ?sub=match").toBe(`${DRAW_PATH}?sub=match`);
      expect((await shown(page)).fills, "the colours of the wheel's arcs after a reload at ?sub=match").toEqual(match.fills);

      await press(page, page.locator(SWITCH("total")));
      await expect(page.locator(".leaderboard h2"), 'the list\'s heading after a press on "Total so far"').toHaveText("Most time on court");
      const back = await shown(page);
      summed(back, 'after a press on "Total so far"');
      expect(address(page), 'the address after a press on "Total so far"').toBe(DRAW_PATH);
      expect(back.fills, 'the colours of the wheel\'s arcs after a press on "Total so far"').toEqual(first.fills);

      // each press on the switch is a step of its own in the browser's history
      await page.goBack();
      await expect(page.locator(".leaderboard h2"), "the list's heading after the browser's Back").toHaveText("Longest matches");
      byMatch(await shown(page), "after the browser's Back");
      expect(address(page), "the address after the browser's Back").toBe(`${DRAW_PATH}?sub=match`);
      await page.goForward();
      await expect(page.locator(".leaderboard h2"), "the list's heading after the browser's Forward").toHaveText("Most time on court");
      summed(await shown(page), "after the browser's Forward");
      expect(address(page), "the address after the browser's Forward").toBe(DRAW_PATH);

      await page.reload();
      await settled(page);
      summed(await shown(page), "after a reload at the bare address");

      // the seed was written before sets were timed: its cards have no row of minutes (the next test's draw has)
      await click(page, `path.arc[data-match="${MATCH.id}"]`);
      await expect(page.locator(".match-card"), `match cards after a press on the arc of match ${MATCH.id}`).toHaveCount(1);
      await expect(page.locator(".match-card .mc-times"), "rows of set times on a card whose sets were not timed").toHaveCount(0);
    });
  });

  test.describe(`${screen}, timed`, () => {
    test.use({ ...onScreen(SCREENS[screen]), draw: "timed" });

    test("a match whose sets were timed has their minutes under the score, and the names keep their room", async ({ page }) => {
      const sets = MATCH.score!.length;
      // what this is here for: if the seed's draw changes, keep a match of five sets with a length in it
      expect(sets, `sets of match ${MATCH.id}, the longest score the draw has with a time for every set`).toBe(5);
      await open(page);
      const wheel = await boxOf(page, ".chart");
      await click(page, `path.arc[data-match="${MATCH.id}"]`);
      const card = page.locator(".match-card");
      await expect(card, `the card that a press on the arc of match ${MATCH.id} brings`)
        .toHaveAttribute("aria-label", `${DRAW.rounds[MATCH.roundIndex].name}: ${PLAYERS[MATCH.p1!]} against ${PLAYERS[MATCH.p2!]}`);
      await painted(page);

      const row = card.locator("tr.mc-times");
      await expect(row.locator("th"), "what the row of set times is headed").toHaveText("Minutes");
      await expect(row.locator("td"), "the minutes each set took, under the score").toHaveText(MATCH.setSec!.map((sec) => String(Math.round(sec / 60))));
      await expect(card.locator(".mc-court"), "the line under the score: both players' time on court in the whole draw").toHaveText(/^On court so far: \S.* · \S/);
      expect(await boxOf(page, ".chart"), "the wheel, with the card of a timed match open").toBe(wheel);

      // The row is part of the scoreboard, so a figure wider than a set's games would widen that set's
      // column, and the names pay for every pixel: on a phone they step down a form, and the last form is
      // cut. So the card is measured as it is and again with the row taken out of it: each figure ends
      // where its set's games end, every set is as wide either way, and so is what the names show.
      const measure = () => card.evaluate((el) => {
        const edges = (cells: NodeListOf<Element>): string[] => [...cells].map((cell) => cell.getBoundingClientRect().right.toFixed(1));
        const names = window.e2e.names(el);
        return {
          sets: [...el.querySelectorAll("tr:first-child td.mc-set")].map((cell) => cell.getBoundingClientRect().width.toFixed(1)),
          ends: edges(el.querySelectorAll("tr:first-child td.mc-set")), times: edges(el.querySelectorAll("tr.mc-times td")),
          names: names.shown, cut: names.problems,
          room: [...el.querySelectorAll("button.mc-name")].map((name) => name.getBoundingClientRect().width.toFixed(1)),
        };
      });
      const withRow = await measure();
      expect(withRow.sets.length, "sets on the card").toBe(sets);
      expect(withRow.times, "where each set's minutes end: at the right edge of that set's games").toEqual(withRow.ends);
      await row.evaluate((el) => el.remove());
      await painted(page);
      const without = await measure();
      expect(without.times, "set times on the card, once the row is taken out").toEqual([]);
      expect(withRow.sets, "how wide each set's column is with the row of minutes, against the card without it").toEqual(without.sets);
      expect(withRow.room, "the room each name has with the row of minutes, against the card without it").toEqual(without.room);
      expect(withRow.names, "what the names show with the row of minutes, against the card without it").toEqual(without.names);
      expect(withRow.cut, "names that are cut with the row of minutes, against the card without it").toEqual(without.cut);
    });
  });
}
