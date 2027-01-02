// The foot of the list says how far the scores can be trusted, in words, and must say it within the width
// of the screen: a finished draw is final, with the day it was written and nothing to press; a draw in play
// whose live scores stop answering says so after three reads in a row, and stops saying so at the next good
// one. The third thing it owns up to, a copy from the archive while the data host is down, needs a build
// made for a data host, which the suite's server is not (playwright.config.ts): that one is held by the unit
// tests (src/app.interaction.test.ts, "when the data host doesn't answer").
import { expect, open, painted, shoot, test } from "./support/app";
import { SCREENS, onScreen } from "./support/viewports";

const SIZES = { se: SCREENS.se, lap: SCREENS.lap };
const DOWN = "Live scores are unavailable. The scores here update every 30 minutes.";

/** The foot's lines that reach past the screen's right edge or the page's width, by their text. */
const spilling = (): string[] =>
  [...document.querySelectorAll<HTMLElement>(".status > *")]
    .filter((el) => el.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5 || el.scrollWidth > el.clientWidth)
    .map((el) => el.textContent ?? "");

for (const [size, screen] of Object.entries(SIZES)) {
  test.describe(`${size}, done`, () => {
    test.use({ ...onScreen(screen), draw: "done" });

    test("a finished draw's foot says 'Final results' with its day, and offers nothing to press", async ({ page }, info) => {
      await open(page);
      const foot = page.locator(".status");
      await expect(foot.locator(".status-final"), "the foot's line about the results").toHaveText(/^Final results, as of \d{1,2} [A-Z][a-z]{2} \d{4}$/);
      await expect(foot.locator("button"), "buttons in the foot of a finished draw").toHaveCount(0);
      await expect(foot.locator(".status-note"), "notices in the foot of a finished draw").toHaveCount(0);
      await expect(foot, "the foot never gives an age").not.toContainText(/\bago\b/);
      expect(await page.evaluate(spilling), "lines of the foot that do not fit the screen").toEqual([]);
      await foot.scrollIntoViewIfNeeded();
      await painted(page);
      await shoot(page, info, `status-${size}-final`);
    });
  });

  test.describe(`${size}, mid`, () => {
    test.use({ ...onScreen(screen), draw: "mid" });

    test("live scores that stop answering are owned up to after three reads, until the next good one", async ({ page }, info) => {
      test.setTimeout(150_000); // the app reads the live scores every 15 seconds: three misses, then one answer
      // the function's own words for "my source failed": still a 200, an empty list, and the reason
      const failing = "**/api/live*";
      await page.route(failing, (route) => route.fulfill({ json: { matches: [], upstream: 403 } }));
      await open(page);
      const foot = page.locator(".status"), note = foot.locator(".status-note");
      await expect(note, "notices in the foot before three reads have failed").toHaveCount(0);
      await expect(note, "the notice, once the live scores have gone unanswered three times in a row").toHaveText(DOWN, { timeout: 60_000 });
      await expect(foot.locator(".status-label"), "the chip under the notice still says when the data was written").toHaveText(/^Updated /);
      if (screen.touch) { // a finger's target; under a mouse the app's controls are lower by design
        const chip = await foot.locator(".status-refresh").boundingBox();
        expect(chip!.height, "height of the refresh chip under the notice").toBeGreaterThanOrEqual(44);
      }
      expect(await page.evaluate(spilling), "lines of the foot that do not fit the screen").toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "px the page is wider than the screen").toBeLessThanOrEqual(0);
      await foot.scrollIntoViewIfNeeded();
      await painted(page);
      await shoot(page, info, `status-${size}-live-down`);

      await page.unroute(failing); // the suite's own stand-in answers again
      await expect(note, "the notice, after the live scores answered again").toHaveCount(0, { timeout: 45_000 });
    });
  });
}
