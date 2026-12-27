// A name that may not fit is written once with a shorter form beside it (fitName in src/render/html.ts, .fit
// in src/styles/base.css), and the page shows whichever fits its line. In every list and card, on every
// screen: exactly one form shows, it is not cut, and it does not run into what follows it on its line,
// whatever that is: a bar, figures, a round, a seed, a set. On the match card a family name of several parts
// has a third form, "D-Fokina", for a line that holds neither.
import type { Page } from "@playwright/test";
import { click, expect, open, shoot, test, wideFont } from "./support/app";
import { ALL_SCREENS, NARROW_SIDE, SCREENS, onScreen } from "./support/viewports";

/** A finding on the app as it is, left for a fix of its own (e2e/README.md, "Known findings"). The card of a
 *  match in play in its third set, with "break point" over the points, leaves a name 67px on a 320px screen,
 *  and 79px on a tablet held upright in WebKit. In a font as wide as DejaVu Sans (WebKit on the CI runner)
 *  "de Minaur" needs 85px and has no shorter form to give way to, so it ends in an ellipsis. It fits in
 *  Apple's font and in Chromium's on Linux, so everywhere else stays strict. */
const KNOWN_IN_A_WIDE_FONT = /^SHORT NAME CUT button\.mc-name "de Minaur" \(\d+px in \d+px\)$/;

/** The rows a place is looked at for: a name in one of them has something after it on its line. */
const ROWS = { time: "button.row.lb-row", seeds: "button.row.sp-row", nation: "button.row.ct-pl", card: "button.mc-name" };

/** `known` are the findings excused in this place, here (e2e/README.md, "Known findings"): each has to be
 *  found, or the excuse has outlived its fault and would hide the next one. */
async function look(page: Page, where: string, rows: keyof typeof ROWS, known: RegExp[] = []): Promise<void> {
  const { boxes, problems, beside } = await page.evaluate(() => window.e2e.names());
  expect.soft(boxes, `name boxes on screen, ${where}`).toBeGreaterThan(0);
  expect.soft(problems.filter((problem) => !known.some((k) => k.test(problem))), `name boxes, ${where}`).toEqual([]);
  expect.soft(known.filter((k) => !problems.some((problem) => k.test(problem))).map(String), `excuses for nothing, ${where}: take them away`).toEqual([]);
  // a name can only be seen to run into its neighbour where the check found the neighbour
  expect.soft(beside.filter((row) => row.startsWith(ROWS[rows])).length, `names of ${ROWS[rows]} with a neighbour on their line, ${where}`).toBeGreaterThan(0);
}

/** Every card of a draw in play that is not the first one: the match held over, then each match in play from
 *  the last to the second. A card's names have the room its score leaves them, and a match in play has a
 *  column for the points as well, wider while a label ("break point") stands over them: so the card of a
 *  third set, with that label, is the narrowest there is. The first match in play is left to the caller,
 *  whose card stays open. `knownInTheThirdSet` are the findings excused on that narrowest card. */
async function cardsInPlay(page: Page, knownInTheThirdSet: RegExp[]): Promise<void> {
  const card = page.locator(".match-card");
  /** Open the card of an arc and wait until it is that match's, not the one before. */
  const openCard = async (arc: string, nth: number): Promise<void> => {
    const before = (await card.count()) ? await card.getAttribute("aria-label") : null;
    await click(page, arc, nth);
    await expect(card).toHaveCount(1);
    if (before !== null) await expect(card).not.toHaveAttribute("aria-label", before);
  };

  await openCard("path.arc.suspended", 0);
  await expect(card.locator(".mc-susp")).toHaveCount(1);
  await look(page, "card of the match held over", "card");

  const inPlay = await page.locator("path.arc.live").count();
  const seen: number[] = [];
  let labelled = 0;
  for (let nth = inPlay - 1; nth > 0; nth--) {
    await openCard("path.arc.live", nth);
    // the points are written onto the card when they arrive, and the label over them with them
    await expect(card.locator('.mc-pts[data-side="p1"]')).toHaveText(/\d/);
    const sets = await card.locator("tr").first().locator(".mc-set").count();
    seen.push(sets);
    labelled += await card.locator(".mc-chip:not([hidden])").count();
    await look(page, `card of a match in play, ${sets} sets in`, "card", sets === 3 ? knownInTheThirdSet : []);
  }
  // what this is here for: if the draw the suite winds back changes, keep a third set with a label in it
  expect(seen, "sets in, on the cards of the matches in play after the first").toEqual([3, 2]);
  expect(labelled, "cards in play with a label over their points").toBeGreaterThan(0);
}

for (const screen of ALL_SCREENS) {
  for (const draw of ["done", "mid"] as const) {
    test.describe(`${screen}, ${draw}`, () => {
      test.use({ ...onScreen(SCREENS[screen]), draw });

      test("every name shows in one form, whole", async ({ page, browserName }) => {
        await open(page);
        await look(page, "court-time list", "time");
        if (draw === "mid") await cardsInPlay(page, wideFont(browserName) && (screen === "se" || screen === "tab") ? [KNOWN_IN_A_WIDE_FONT] : []);
        await click(page, draw === "mid" ? "path.arc.live" : 'path.arc[data-id="r.0"]');
        await expect(page.locator(".match-card")).toHaveCount(1);
        // the card stays open under the lists that follow
        await look(page, "match card", "card");
        await click(page, '[data-dim="seed"]');
        await look(page, "seed list", "seeds");
        await click(page, '[data-sort="elo"]');
        await look(page, "Elo list", "seeds");
        await click(page, '[data-dim="country"]');
        for (const nation of [0, 1, 2]) {
          await click(page, '[data-action="country"]', nation);
          await look(page, `players of nation ${nation + 1}`, "nation");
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

      await look(page, "court-time list", "time");
      await click(page, '[data-dim="seed"]');
      await look(page, "seed list", "seeds");
      await click(page, '[data-sort="elo"]');
      await look(page, "Elo list", "seeds");
      // the rows with the most in them: a name, "unseeded" under it, and the figures
      await page.locator(".sp-tag:not(.upset)").first().evaluate((tag) => tag.closest("li")!.scrollIntoView({ block: "center" }));
      await shoot(page, info, `side-${size}`);
      await click(page, 'path.arc[data-id="r.0"]');
      await look(page, "match card", "card");
    });
  });
}

// Which form a line has room for depends on the font, so the screens above may never get as far as the third
// one: Apple's font fits "Davidovich Fokina" where DejaVu Sans, on the CI runner, does not. Here the line is
// taken away a pixel at a time instead, and the name has to step down through its forms in order, one whole
// form at every width, until the last of them no longer fits.
test.describe("a name's line, narrowed", () => {
  test.use({ ...onScreen(SCREENS.phone), draw: "mid" });

  test("a name steps down through its forms, one whole form at every width", async ({ page }) => {
    await open(page);
    await click(page, "path.arc.live");
    const stepped = await page.evaluate(() => {
      const boxes = () => [...document.querySelectorAll<HTMLElement>(".fit")].filter((box) => box.getClientRects().length);
      return [...document.querySelectorAll<HTMLElement>(".match-card button.mc-name")].map((name) => {
        const forms: string[] = [];
        const at = boxes().indexOf(name.querySelector<HTMLElement>(".fit")!);
        let ends = "nothing";
        name.style.flex = "none";
        for (let width = Math.ceil(name.getBoundingClientRect().width) + 40; width > 0 && ends === "nothing"; width--) {
          name.style.width = `${width}px`;
          const { shown, problems } = window.e2e.names();
          const mine = problems.filter((problem) => problem.includes("button.mc-name"));
          if (mine.length) ends = mine.join("; ").replace(/ \(.*/, "");
          else if (shown[at] !== forms.at(-1)) forms.push(shown[at]);
        }
        name.style.flex = name.style.width = ""; // the next name is measured on a card as it was
        return { forms, ends };
      });
    });
    expect(stepped).toEqual([
      { forms: ["Felix Auger-Aliassime", "Auger-Aliassime", "A-Aliassime"], ends: 'SHORT NAME CUT button.mc-name "A-Aliassime"' },
      { forms: ["Alejandro Davidovich Fokina", "Davidovich Fokina", "D-Fokina"], ends: 'SHORT NAME CUT button.mc-name "D-Fokina"' },
    ]);
  });
});
