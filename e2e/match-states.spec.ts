// How a match stands is said on its card in words, and a match nobody has won picks nobody. Four states the
// other specs do not open: a match with nobody in it yet, a match still to come between two known players,
// a walkover, and (for the name of its tick) a retirement. On the smallest phone and on a laptop: a finger
// and a mouse leave different things on the wheel (controllers/hover.ts).
import type { Page } from "@playwright/test";
import { expect, open, pressArc, settled, test } from "./support/app";
import { PLAYERS, RETIRED, SNAPSHOT, seed, served } from "./support/draws";
import { loserId, winnerId, type Match, type Snapshot } from "../src/model";
import { SCREENS, onScreen } from "./support/viewports";

const MID = served("mid").snapshot!;
/** A match of the draw in play that is still to come and has both its players: read from the draw, not kept
 *  as a number. */
const TO_COME: Match | undefined = Object.values(MID.matches).find((m) => m.status === "scheduled" && m.p1 && m.p2);

/** The finished draw with one match of its fourth round made a walkover, as a feed may send one: with a
 *  score and a length left on it that belong to no play. Built in memory, like the wound-back draws. */
const WALKOVER = "3-2";
function walkedOver(): Snapshot {
  const s = seed();
  Object.assign(s.matches[WALKOVER], { status: "walkover", score: [{ p1: 0, p2: 0 }], durationSec: 5400, durationProvisional: false, setSec: [5400], stats: null });
  return s;
}

/** What is lit once the pointer has left the page: a mouse that stays on the arc it pressed goes on showing
 *  that arc (e2e/README.md), and this is about what the press picked. */
async function lit(page: Page): Promise<{ lit: string[]; dimmed: boolean }> {
  await page.mouse.move(1, -20);
  const { lit, dimmed } = await page.evaluate(() => window.e2e.lit());
  return { lit: [...lit].sort(), dimmed };
}
const picked = (page: Page): string | null => new URL(page.url()).searchParams.get("p");
const rows = (page: Page) => page.locator(".match-card .mc-score tr");

for (const screen of ["se", "lap"] as const) {
  test.describe(`${screen}, mid`, () => {
    test.use({ ...onScreen(SCREENS[screen]), draw: "mid" });

    test("a match nobody is in yet opens a card that names its round, and picks nobody", async ({ page }) => {
      await open(page);
      await pressArc(page, 'path.arc[data-id="r"]'); // the final: its semifinals have nobody yet either
      const card = page.locator(".match-card");
      await expect(card.locator("h2")).toHaveText(/^Final\b/);
      await expect(card).toHaveAttribute("aria-label", "Final: To be decided against To be decided");
      await expect(rows(page)).toHaveCount(2);
      for (const row of await rows(page).all()) {
        await expect(row.locator("th"), "a side nobody holds, said in words").toHaveText("To be decided");
        await expect(row.locator("button, img, .seed, .mc-tick, .mc-end"), "nobody to open, flag, seed or call the winner").toHaveCount(0);
      }
      expect(await lit(page), "the wheel: no path is lit for a player the ratings expect").toEqual({ lit: [], dimmed: false });
      await expect(page.locator(".row-pinned")).toHaveCount(0);
      expect(picked(page), "the player the page's address names").toBeNull();
    });

    test("a match still to come lights both its players, not the one the ratings favour", async ({ page }) => {
      // what this is here for: if the draw the suite winds back changes, keep a match to come with both players
      expect(TO_COME, "a match of the draw in play that is still to come, with both its players").toBeTruthy();
      const { id, p1, p2 } = TO_COME!;
      await open(page);
      const arc = `path.arc.projected[data-match="${id}"]`;
      await expect(page.locator(arc), "the match's own arc, drawn for whoever the ratings expect").toHaveCount(1);
      await pressArc(page, arc);
      await expect(page.locator(".match-card")).toHaveAttribute("aria-label", `${MID.rounds[TO_COME!.roundIndex].name}: ${PLAYERS[p1!]} against ${PLAYERS[p2!]}`);
      expect(await lit(page), "whose path is lit: both players of the match").toEqual({ lit: [p1!, p2!].sort(), dimmed: true });
      await expect(page.locator(".row-pinned")).toHaveCount(0);
      expect(picked(page), "the player the page's address names").toBeNull();
    });
  });

  test.describe(`${screen}, done`, () => {
    test.use({ ...onScreen(SCREENS[screen]), draw: "done" });

    test("a walkover is said as one, and shows nothing of a match that was played", async ({ page }) => {
      const draw = walkedOver(), m = draw.matches[WALKOVER];
      const won = winnerId(m)!, lost = loserId(m)!;
      await page.route(`**/data/${SNAPSHOT}`, (route) => route.fulfill({ json: draw }));
      await open(page);
      await pressArc(page, `path.arc[data-match="${WALKOVER}"][data-occupant="${won}"]`);
      const card = page.locator(".match-card");
      await expect(card.locator(".mc-state")).toHaveText("Walkover");
      await expect(card.locator(".mc-set"), "set columns of a match with no play").toHaveCount(0);
      await expect(card.locator("tr.mc-won .mc-tick")).toHaveAttribute("aria-label", "won by walkover");
      const end = card.locator("tr.mc-lost .mc-end");
      await expect(end).toHaveText("w/o");
      await expect(end).toHaveAttribute("aria-label", "walkover");
      await expect(card.locator(".mc-stats"), "counts of a match with no play").toHaveCount(0);
      await expect(card.locator(".mc-times"), "minutes of sets that were not played").toHaveCount(0);
      // no length of its own: the one line with times on it is each player's time in the rounds before
      // (that the walkover adds nothing to it is src/derive/insight.test.ts's to show)
      const said = await card.evaluate((el) => [...el.children].filter((c) => !c.matches(".mc-court")).map((c) => (c as HTMLElement).innerText).join("\n"));
      expect(said, "the card of a walkover, its on-court line aside: no length of play").not.toMatch(/\d+h|\d+m\b/);
      // the road of the player who withdrew says it too, and gives no score
      await card.locator(`.mc-name[data-player="${lost}"]`).click();
      await settled(page);
      const road = page.locator(`.player-card .road[data-match="${WALKOVER}"]`);
      await expect(road.locator(".road-score")).toHaveText("Walkover");
      await expect(road.locator(".sr-only").first()).toHaveText(/lost to/);
    });

    test("a retirement's tick says how the match was won", async ({ page }) => {
      expect(RETIRED, "a match of the finished draw that ended with a player retiring").toBeTruthy();
      await open(page);
      await pressArc(page, `path.arc[data-match="${RETIRED}"]:not(.tick)`);
      const card = page.locator(".match-card");
      await expect(card.locator(".mc-state")).toHaveText(/^Retired/);
      await expect(card.locator("tr.mc-won .mc-tick")).toHaveAttribute("aria-label", "won by retirement");
      await expect(card.locator("tr.mc-lost .mc-end")).toHaveAttribute("aria-label", "retired");
    });
  });
}
