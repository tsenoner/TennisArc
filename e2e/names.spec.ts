// A name that may not fit is written once with a shorter form beside it (fitName in src/render/html.ts, .fit
// in src/styles/base.css), and the page shows whichever fits its line. In every list and card, on every
// screen: exactly one form shows, it is not cut, and it does not run into what follows it.
import type { Page } from "@playwright/test";
import { click, expect, open, shoot, test } from "./support/app";
import { ALL_SCREENS, NARROW_SIDE, SCREENS, onScreen } from "./support/viewports";

/** A finding on `main` when the suite was written, left for a fix of its own (e2e/README.md). The card of a
 *  match in play has a column for the points. On a 320px screen, in a font as wide as DejaVu Sans (what
 *  WebKit falls back to on the Linux CI runner), the longest surname on the tour does not fit beside it even
 *  in its short form. It fits in Apple's font and in Chromium's on Linux, so everywhere else stays strict. */
const KNOWN_IN_A_WIDE_FONT: RegExp[] = [/^SHORT NAME CUT button\.mc-name "Davidovich Fokina" \(\d+px in \d+px\)$/];

async function look(page: Page, where: string, known: RegExp[] = []): Promise<void> {
  const { boxes, problems } = await page.evaluate(() => window.e2e.names());
  expect.soft(boxes, `name boxes on screen, ${where}`).toBeGreaterThan(0);
  expect.soft(problems.filter((problem) => !known.some((k) => k.test(problem))), `name boxes, ${where}`).toEqual([]);
}

for (const screen of ALL_SCREENS) {
  for (const draw of ["done", "mid"] as const) {
    test.describe(`${screen}, ${draw}`, () => {
      test.use({ ...onScreen(SCREENS[screen]), draw });

      test("every name shows in one form, whole", async ({ page, browserName }) => {
        const wideFont = process.platform === "linux" && browserName === "webkit";
        const known = wideFont && screen === "se" && draw === "mid" ? KNOWN_IN_A_WIDE_FONT : [];
        await open(page);
        await look(page, "court-time list");
        await click(page, draw === "mid" ? "path.arc.live" : 'path.arc[data-id="r.0"]');
        // the card stays open under the lists that follow
        await look(page, "match card", known);
        await click(page, '[data-dim="seed"]');
        await look(page, "seed list", known);
        await click(page, '[data-sort="elo"]');
        await look(page, "Elo list", known);
        await click(page, '[data-dim="country"]');
        for (const nation of [0, 1, 2]) {
          await click(page, '[data-action="country"]', nation);
          await look(page, `players of nation ${nation + 1}`);
        }
      });
    });
  }
}

for (const [size, screen] of Object.entries(NARROW_SIDE)) {
  test.describe(`side column beside the wheel, ${size}`, () => {
    test.use({ ...onScreen(screen), draw: "done" });

    test("every name shows in one form, whole", async ({ page }, info) => {
      await open(page);
      // what these sizes are here for: if the layout stops giving them a 300px column, pick sizes that do
      const side = await page.evaluate(() => {
        const column = document.querySelector(".side")!.getBoundingClientRect(), wheel = document.querySelector(".chart")!.getBoundingClientRect();
        return { width: Math.round(column.width), beside: column.left > wheel.right - 5 };
      });
      expect(side, "the side column").toEqual({ width: 300, beside: true });

      await look(page, "court-time list");
      await click(page, '[data-dim="seed"]');
      await look(page, "seed list");
      await click(page, '[data-sort="elo"]');
      await look(page, "Elo list");
      // the rows with the most in them: a name, "unseeded" under it, and the figures
      await page.locator(".sp-tag:not(.upset)").first().evaluate((tag) => tag.closest("li")!.scrollIntoView({ block: "center" }));
      await shoot(page, info, `side-${size}`);
      await click(page, 'path.arc[data-id="r.0"]');
      await look(page, "match card");
    });
  });
}
