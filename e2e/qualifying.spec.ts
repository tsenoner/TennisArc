// Qualifying (#1): a qualifier's road through it on their card, and the list of who came through it beside
// the wheel. On the smallest phone and on a desktop, where the list is a 440px column beside the wheel.
import type { Page } from "@playwright/test";
import { expect, open, press, test, DRAW_PATH, PLAYERS } from "./support/app";
import { QUALIFYING, serveNoQualifying, serveQualifying } from "./support/qualifying";
import { SCREENS, onScreen } from "./support/viewports";

const { snapshot, qualifiers, luckyLosers } = QUALIFYING;
const nameOf = (id: string): string => PLAYERS[id];
/** The wheel's size, and where it is across the page. (How far down it is changes with the scroll: on a
 *  phone the list is under the wheel, and a press on a row of it brings that row into view.) */
const wheelOf = (page: Page): Promise<string> =>
  page.locator(".chart").evaluate((e) => { const r = e.getBoundingClientRect(); return `${r.left} ${r.width}x${r.height}`; });
const roadOf = (id: string) => snapshot.qualifying!.filter((m) => m.winner.id === id || m.loser.id === id);

/** What is wrong with the qualifying rows on the page: a name box that shows no whole form or runs into
 *  what is beside it, a box that cuts its text, a row wider than what holds it. */
const faults = (): string[] => {
  const found: string[] = [];
  for (const part of document.querySelectorAll<HTMLElement>(".qual-road, .qualifying")) {
    found.push(...window.e2e.names(part).problems);
    for (const el of part.querySelectorAll<HTMLElement>("*")) {
      if (el.closest(".fit, .sr-only")) continue;
      if (getComputedStyle(el).overflowX !== "visible" && el.scrollWidth > el.clientWidth + 1)
        found.push(`CUT ${el.className}: "${el.textContent}" (${el.scrollWidth}px in ${el.clientWidth}px)`);
    }
    const hold = part.getBoundingClientRect();
    for (const row of part.querySelectorAll<HTMLElement>(".road, .row")) {
      const box = row.getBoundingClientRect();
      if (box.left < hold.left - 0.5 || box.right > hold.right + 0.5) found.push(`a row of ${part.className} reaches out of it: "${row.textContent}"`);
    }
  }
  return [...found, ...window.e2e.wider()];
};

for (const screen of ["se", "lap"] as const) {
  test.describe(`${screen}, a draw with its qualifying`, () => {
    test.use({ ...onScreen(SCREENS[screen]), colorScheme: screen === "se" ? "dark" : "light" });
    test.beforeEach(({ context }) => serveQualifying(context));

    test("a qualifier's card has their qualifying matches above the main draw's, every name whole", async ({ page }) => {
      expect(qualifiers.length, "players the draw marks as qualifiers").toBeGreaterThan(0);
      for (const id of qualifiers) {
        await open(page, `${DRAW_PATH}?p=${id}`);
        const card = page.locator(".player-card");
        await expect(card, `the card of ${nameOf(id)}`).toHaveAttribute("aria-label", nameOf(id));
        const rows = card.locator('ol[aria-label="Qualifying matches"] > li');
        await expect(rows, `qualifying rows on the card of ${nameOf(id)}`).toHaveCount(roadOf(id).length);
        await expect(rows.locator(".road-rd [aria-hidden]")).toHaveText(["Q1", "Q2", "Q3"]);
        expect(await rows.locator(".road.won").count(), "rows of a qualifier that are wins").toBe(3);
        const [qualifying, main] = await Promise.all(['ol[aria-label="Qualifying matches"]', 'ol[aria-label="Matches"]']
          .map((list) => card.locator(list).evaluate((e) => e.getBoundingClientRect().top)));
        expect(qualifying, "the qualifying road is above the main draw's").toBeLessThan(main);
        await expect(card.locator("h3")).toHaveText(["Qualifying", "Main draw"]);
        expect(await page.evaluate(faults), `qualifying rows on the card of ${nameOf(id)}`).toEqual([]);
      }
    });

    test("a lucky loser's qualifying ends with the match they lost", async ({ page }) => {
      expect(luckyLosers.length, "players the draw marks as lucky losers").toBeGreaterThan(0);
      const id = luckyLosers[0];
      await open(page, `${DRAW_PATH}?p=${id}`);
      const rows = page.locator('.player-card ol[aria-label="Qualifying matches"] > li');
      await expect(rows).toHaveCount(3);
      await expect(rows.last()).toContainText(`Final qualifying round: lost to ${nameOf(roadOf(id).at(-1)!.winner.id!)}`);
      await expect(rows.last().locator(".road")).not.toHaveClass(/won/);
      expect(await page.evaluate(faults), "qualifying rows on a lucky loser's card").toEqual([]);
    });

    test("the list's qualifying line opens who came through, and a name there picks that player", async ({ page }) => {
      await open(page);
      const wheel = await wheelOf(page);
      const toggle = page.locator(".ql-toggle");
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expect(toggle).toContainText(`${qualifiers.length} qualifiers, ${luckyLosers.length} lucky losers`);
      await expect(page.locator(".ql-list")).toHaveCount(0);

      await press(page, toggle);
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(page.locator('ol[aria-label="Qualifiers"] > li')).toHaveCount(qualifiers.length);
      await expect(page.locator('ol[aria-label="Lucky losers"] > li')).toHaveCount(luckyLosers.length);
      // a block is its player, then the matches that got them there, the latest round first
      await expect(page.locator('ol[aria-label="Qualifiers"] > li').first().locator(".road-rd [aria-hidden]")).toHaveText(["Q3", "Q2", "Q1"]);
      expect(await wheelOf(page), "the wheel, with the list opened").toBe(wheel);
      expect(await page.evaluate(faults), "the opened list").toEqual([]);
      const controls = await page.evaluate(() => window.e2e.targets(".ql-toggle, button.ql-who", false));
      expect(controls.among, "the list's own controls among those measured").toBe(1 + qualifiers.length + luckyLosers.length);
      expect([...controls.small, ...controls.covered].filter((finding) => finding.includes("ql-")), "the list's controls").toEqual([]);

      const row = page.locator("button.ql-who").first();
      const id = (await row.getAttribute("data-player"))!;
      await press(page, row);
      await expect(page.locator(".player-card"), "the card a press on a qualifier brings").toHaveAttribute("aria-label", nameOf(id));
      await expect(page.locator(`button.ql-who[data-player="${id}"]`)).toHaveAttribute("aria-pressed", "true");
      await expect(toggle, "the list stays open when a player is picked").toHaveAttribute("aria-expanded", "true");
      expect(await wheelOf(page), "the wheel, with a qualifier picked").toBe(wheel);

      await press(page, toggle);
      await expect(page.locator(".ql-list")).toHaveCount(0);
    });
  });
}

test.describe("a draw without qualifying data", () => {
  test.use({ ...onScreen(SCREENS.se) });
  test.beforeEach(({ context }) => serveNoQualifying(context));
  test("has no qualifying line, and a qualifier's card is as it was", async ({ page }) => {
    await open(page, `${DRAW_PATH}?p=${qualifiers[0]}`);
    await expect(page.locator(".player-card")).toHaveAttribute("aria-label", nameOf(qualifiers[0]));
    await expect(page.locator(".ql-toggle, .qual-road, .road-hd")).toHaveCount(0);
  });
});
