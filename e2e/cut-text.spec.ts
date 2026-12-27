// A sweep for text that is cut (by `overflow: hidden` or an ellipsis) or runs out of its box, through
// every state a visitor can put the page in: the lenses, the cards, the search, a zoomed section, Help.
// The draws carry the longest names of the tour (Auger-Aliassime, Davidovich Fokina), on purpose.
import type { Page } from "@playwright/test";
import { click, expect, open, test } from "./support/app";
import { SCREENS, onScreen, type ScreenName } from "./support/viewports";

/** Findings on `main` when the suite was written, left for a fix of their own (e2e/README.md). Each is one
 *  element and one kind of text, never a general allowance. */
const KNOWN: RegExp[] = [
  // The court-time list's last column is 44px wide. A time of ten hours or more with the star of a match
  // still in play ("11h52*") is 49px in Apple's system font and hangs 5px into the row's own 8px padding.
  /^SPILLS span\.lb-time: "\d\dh\d\d\*"$/,
];

async function sweep(page: Page, state: string): Promise<void> {
  const found = (await page.evaluate(() => window.e2e.cutText())).filter((f) => !KNOWN.some((known) => known.test(f)));
  expect.soft(found, `cut text, ${state}`).toEqual([]);
}

const SWEPT: ScreenName[] = ["se", "small", "phone", "land", "tab", "lap", "desk"];
const LIGHT: ScreenName[] = ["small", "lap"]; // one phone and one desktop in the light theme

for (const screen of SWEPT) {
  for (const draw of ["done", "mid", "early"] as const) {
    test.describe(`${screen}, ${draw}`, () => {
      test.use({ ...onScreen(SCREENS[screen]), draw, colorScheme: LIGHT.includes(screen) ? "light" : "dark" });

      test("no text is cut, in any state of the page", async ({ page }) => {
        await open(page);
        await sweep(page, "as opened");

        await page.locator('[data-action="find-player"]').locator("visible=true").first().click();
        await page.locator(".find-input").fill("a");
        await expect(page.locator(".find-opt").first()).toBeVisible();
        await sweep(page, "the search, with suggestions");
        await page.keyboard.press("Enter"); // the first suggestion: their latest match goes on the card
        await expect(page.locator(".match-card")).toHaveCount(1);
        await sweep(page, "the match of a player found by name");
        await click(page, ".mc-name[data-player]");
        await expect(page.locator(".player-card")).toHaveCount(1);
        await sweep(page, "a player's card");
        await page.keyboard.press("Escape");
        await expect(page.locator(".player-card")).toHaveCount(0);
        await sweep(page, "the card closed again");

        await click(page, ".corner.tr");
        await expect(page.locator(".chart nav")).toHaveCount(1);
        await sweep(page, "zoomed in");
        await click(page, "path.arc", 3);
        await sweep(page, "an arc pressed in the zoomed section");

        await click(page, '[data-dim="seed"]');
        await sweep(page, "the seed list");
        await click(page, '[data-sort="elo"]');
        await sweep(page, "the Elo list");
        await click(page, '[data-dim="country"]');
        await click(page, '[data-action="country"]', 1);
        await expect(page.locator(".ct-expand")).toHaveCount(1);
        await sweep(page, "a nation's players");

        await page.locator('[data-action="toggle-help"]').locator("visible=true").first().click();
        await expect(page.locator(".help-sheet")).toBeVisible();
        const closed = page.locator(".help-sheet details:not([open]) > summary");
        while (await closed.count()) await closed.first().click();
        await sweep(page, "Help, with every section open");
      });
    });
  }
}
