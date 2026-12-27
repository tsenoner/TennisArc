// A name that may not fit is written once with a shorter form beside it (fitName in src/render/html.ts, .fit
// in src/styles/base.css), and the page shows whichever fits its line. In every list and card, on every
// screen: exactly one form shows, it is not cut, and it does not run into anything that follows it on its
// line: a bar, figures, a round, a seed, a set's score. On the match card a family name of several parts
// has a third form, "D-Fokina", for a line that holds neither.
import type { Page } from "@playwright/test";
import { click, expect, fontOf, open, shoot, test, type Font } from "./support/app";
import { RETIRED } from "./support/draws";
import { narrowCard, only, pinned, type Pinned } from "./support/known";
import { ALL_SCREENS, NARROW_SIDE, SCREENS, onScreen, type ScreenName } from "./support/viewports";

/** Where a finding is: on a screen, or in the 300px side column beside the wheel. The tablet held upright
 *  is two places. While its side column is left 640px wide with a card in it (README, Known findings, 7) the
 *  card is 300px wide, not the 382px its styles give it, and a name on it has 82px less. That is WebKit's
 *  doing today, on a Mac and on the CI runner; whether it is so is measured at each look, not taken from the
 *  engine's name. */
type Place = ScreenName | "tab, narrow card" | "beside the wheel";

/** Findings on the app as it is, each left for a fix of its own (e2e/README.md, "Known findings"): the
 *  message, the room in pixels the name has where it is found, by font and place, and the width in pixels
 *  its last form needs, by font. A name with less room than that, or one that needs more, is cut worse than
 *  the finding says, and is reported like anything new. Nothing here is a general allowance: a font or a
 *  place that is not listed gets no excuse. */
type Finding = Pinned<Partial<Record<Font, Partial<Record<Place, number>>>>, Font>;
const KNOWN = {
  // The card of a match in play in its third set, with "break point" over the points. "de Minaur" needs
  // 85px in DejaVu Sans and has no shorter form to give way to, so it ends in an ellipsis. It fits in
  // Apple's font and in Liberation Sans.
  thirdSet: {
    finding: /^SHORT NAME CUT button\.mc-name "de Minaur" \((?<most>\d+)px in (?<least>\d+)px\)$/,
    needs: { dejavu: 85 },
    room: { dejavu: { se: 67, "tab, narrow card": 79 } },
  },
  // The card of the finished draw's longest match: five sets, three of them with a tiebreak. The last form
  // of "Felix Auger-Aliassime" needs 90px in Apple's font and 99px in DejaVu Sans. In Liberation Sans it
  // needs 86px and the score is narrower: it fits (rehearsed with Arimo, which has Liberation's widths).
  fiveSets: {
    finding: /^SHORT NAME CUT button\.mc-name "A-Aliassime" \((?<most>\d+)px in (?<least>\d+)px\)$/,
    needs: { apple: 90, dejavu: 99 },
    room: { apple: { se: 87 }, dejavu: { se: 85, "tab, narrow card": 97, "beside the wheel": 97 } },
  },
} satisfies Record<string, Finding>;

/** The rows a place is looked at for: every name in one of them has something after it on its line. */
const ROWS = { time: "button.row.lb-row", seeds: "button.row.sp-row", nation: "button.row.ct-pl", card: "button.mc-name" };

/** A nation's row in the list of nations: pressed, it holds that nation's players. */
const NATION = '[data-action="country"]';

/** Where a test is, for its looks: the screen (or the side column beside the wheel) and the font. */
interface Here { at: ScreenName | "beside the wheel"; font: Font }

/** One look at every name on the page. `rows` is the kind of row this place is looked at for. `may` are the
 *  findings that are known in this place of the page: one of them is excused where its table says it is,
 *  and there it has to be found, or the excuse has outlived its fault and would hide the next one. `mark`
 *  is something this card has after a name that no other card has: a name has to have been held against it. */
async function look(page: Page, here: Here, where: string, rows: keyof typeof ROWS, may: Finding[] = [], mark?: string): Promise<void> {
  const { boxes, problems, beside, sets, side, there } = await page.evaluate((kind) => ({
    ...window.e2e.names(), sets: document.querySelectorAll(".match-card td.mc-set").length, side: window.e2e.sideColumn(),
    there: document.querySelectorAll(kind).length,
  }), ROWS[rows]);
  const place: Place = here.at === "tab" && narrowCard(side) ? "tab, narrow card" : here.at;
  expect.soft(boxes, `name boxes on screen, ${where}`).toBeGreaterThan(0);
  only(problems, pinned(may, here.font, (room) => room[here.font]?.[place]), "name boxes", where);
  // A name can only be seen to run into something that the check found after it. So every row of the
  // kind this place is looked at for has to have had its name looked at, the name has to have been held
  // against something, and on the match card against a set's score: the seed and the tick move with the
  // name, the score is what it runs into.
  const held = beside.filter(({ row }) => row.startsWith(ROWS[rows]));
  expect.soft(there, `rows of ${ROWS[rows]} on the page, ${where}`).toBeGreaterThan(0);
  expect.soft(held.length, `names that were looked at in the ${there} rows of ${ROWS[rows]}, one in each, ${where}`).toBe(there);
  expect.soft(held.filter(({ after }) => !after.length).map(({ name }) => name),
    `names of ${ROWS[rows]} with nothing after them on their line to be held against, ${where}`).toEqual([]);
  if (rows !== "card") return;
  // (every card the suite opens has a score: one without would have nothing here to hold a name against)
  expect.soft(sets, `set scores on the card, ${where}`).toBeGreaterThan(0);
  expect.soft(held.filter(({ after }) => !after.some((e) => e.startsWith("td.mc-set"))).map(({ name }) => name),
    `names on the card that were not held against a set's score, ${where}`).toEqual([]);
  if (mark) expect.soft(held.filter(({ after }) => after.includes(mark)).length, `names on the card that were held against ${mark}, ${where}`).toBe(1);
}

/** Choose a lens, an order or a nation by a click sent straight to its control, and wait until the control
 *  says it is chosen (a switch is pressed, a nation's row is expanded): a look that follows a click that
 *  did nothing would be a second look at the list before. */
async function choose(page: Page, control: string, what: string, nth = 0): Promise<void> {
  await click(page, control, nth);
  const says = control === NATION ? "aria-expanded" : "aria-pressed";
  await expect(page.locator(control).nth(nth), `${what}, once it is pressed`).toHaveAttribute(says, "true", { timeout: 15_000 });
}

/** Open the card of an arc and wait until it is that match's, not the one before. */
async function openCard(page: Page, arc: string, nth = 0): Promise<void> {
  const card = page.locator(".match-card");
  const before = (await card.count()) ? await card.getAttribute("aria-label") : null;
  await click(page, arc, nth);
  await expect(card).toHaveCount(1);
  if (before !== null) await expect(card).not.toHaveAttribute("aria-label", before);
}

/** Every card of a draw in play: the match held over, then each match in play, the first of them last (its
 *  card is the one left open). A card's names have the room its score leaves them, and a match in play has
 *  a column for the points as well, wider while a label ("break point") stands over them: so the card of a
 *  third set, with that label, is the narrowest there is. */
async function cardsInPlay(page: Page, here: Here): Promise<void> {
  const card = page.locator(".match-card");
  await openCard(page, "path.arc.suspended");
  await expect(card.locator(".mc-susp")).toHaveCount(1);
  await look(page, here, "card of the match held over", "card");

  const seen: { sets: number; label: string }[] = [];
  for (let nth = (await page.locator("path.arc.live").count()) - 1; nth >= 0; nth--) {
    await openCard(page, "path.arc.live", nth);
    // the points are written onto the card when they arrive, and the label over them with them
    await expect(card.locator('.mc-pts[data-side="p1"]')).toHaveText(/\d/);
    const sets = await card.locator("tr").first().locator(".mc-set").count();
    seen.push({ sets, label: (await card.locator(".mc-chip:not([hidden])").allInnerTexts()).join(", ") });
    await look(page, here, `card of a match in play, in set ${sets}`, "card", sets === 3 ? [KNOWN.thirdSet] : []);
  }
  // what this is here for: if the draw the suite winds back changes, keep a third set, and the label on it
  expect(seen.map(({ sets }) => sets), "the set each match in play is in, last match first").toEqual([3, 2, 1]);
  expect(seen[0].label, "the label over the points on the card of the third set").toBe("break point");
}

/** The three cards of the finished draw: its longest match, where a name has least room (the fourth round's
 *  five sets, three of them with a tiebreak), a match that ended with a player retiring, where "ret." stands
 *  after that player's name, and then the final, which is the card left open. */
async function cardsOfTheFinishedDraw(page: Page, here: Here): Promise<void> {
  const card = page.locator(".match-card");
  await openCard(page, 'path.arc[data-match="3-2"]');
  // what this is here for: if the seed's draw changes, open the match with the longest score it has
  await expect(card.locator("tr").first().locator(".mc-set"), "sets of the fourth round's longest match").toHaveCount(5);
  await look(page, here, "card of a match of five sets", "card", [KNOWN.fiveSets]);
  expect(RETIRED, "a match of the finished draw that ended with a player retiring (the seed has none: take this card away)").toBeTruthy();
  await openCard(page, `path.arc[data-match="${RETIRED}"]`);
  await expect(card.locator(".mc-end"), "the mark of how the match ended, after the name of the player who retired").toHaveText("ret.");
  await look(page, here, "card of a match that ended with a player retiring", "card", [], "span.mc-end");
  await openCard(page, 'path.arc[data-id="r.0"]');
  await look(page, here, "match card", "card");
}

for (const screen of ALL_SCREENS) {
  for (const draw of ["done", "mid"] as const) {
    test.describe(`${screen}, ${draw}`, () => {
      test.use({ ...onScreen(SCREENS[screen]), draw });

      test("every name shows in one form, whole", async ({ page, browserName }) => {
        const here: Here = { at: screen, font: fontOf(browserName) };
        await open(page);
        await look(page, here, "court-time list", "time");
        if (draw === "mid") await cardsInPlay(page, here);
        else await cardsOfTheFinishedDraw(page, here);
        // the card stays open under the lists that follow
        await choose(page, '[data-dim="seed"]', "the seed lens");
        await look(page, here, "seed list", "seeds");
        await choose(page, '[data-sort="elo"]', "the switch to the Elo order of the seed list");
        await look(page, here, "Elo list", "seeds");
        await choose(page, '[data-dim="country"]', "the country lens");
        for (const nation of [0, 1, 2]) {
          await choose(page, NATION, `nation ${nation + 1} of the list`, nation);
          await look(page, here, `players of nation ${nation + 1}`, "nation");
        }
      });
    });
  }
}

for (const [size, screen] of Object.entries(NARROW_SIDE)) {
  test.describe(`side column beside the wheel, ${size}`, () => {
    test.use({ ...onScreen(screen), draw: "done" });

    test("every name shows in one form, whole", async ({ page, browserName }, info) => {
      const here: Here = { at: "beside the wheel", font: fontOf(browserName) };
      await open(page);
      // what these sizes are here for: if the layout stops giving them a 300px column, pick sizes that do
      const side = await page.evaluate(() => {
        const column = document.querySelector(".side")!.getBoundingClientRect(), wheel = document.querySelector(".chart")!.getBoundingClientRect();
        return { width: Math.round(column.width), beside: column.left > wheel.right - 5 };
      });
      expect(side, "the side column").toEqual({ width: 300, beside: true });

      await look(page, here, "court-time list", "time");
      await choose(page, '[data-dim="seed"]', "the seed lens");
      await look(page, here, "seed list", "seeds");
      await choose(page, '[data-sort="elo"]', "the switch to the Elo order of the seed list");
      await look(page, here, "Elo list", "seeds");
      // the rows with the most in them: a name, "unseeded" under it, and the figures
      await page.locator(".sp-tag:not(.upset)").first().evaluate((tag) => tag.closest("li")!.scrollIntoView({ block: "center" }));
      await shoot(page, info, `side-${size}`);
      await cardsOfTheFinishedDraw(page, here);
    });
  });
}

// Which form a line has room for depends on the font, so the screens above may never get as far as the third
// one: Apple's font fits "Davidovich Fokina" where DejaVu Sans, on the CI runner, does not. Here the line is
// taken away a pixel at a time instead, and the name has to step down through its forms in order, one whole
// form at every width and always the longest the line has room for, until the last of them no longer fits.
test.describe("a name's line, narrowed", () => {
  test.use({ ...onScreen(SCREENS.phone), draw: "mid" });

  test("a name steps down through its forms, one whole form at every width", async ({ page }) => {
    await open(page);
    await click(page, "path.arc.live");
    const stepped = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".match-card button.mc-name")].map((name) => {
      const box = name.querySelector<HTMLElement>(".fit")!;
      // the three forms, longest first, each with the width it needs on a line
      const forms = window.e2e.forms(box).map((text) => ({ text, needs: window.e2e.lineWidth(box, text) }));
      const seen: string[] = [], early: string[] = [];
      let ends = "nothing";
      name.style.flex = "none";
      for (let width = Math.ceil(forms[0].needs) + 40; width > 0 && ends === "nothing"; width--) {
        name.style.width = `${width}px`;
        // (asked about the name alone: the line is made wider than its row here, so what the name then lies
        // over in that row is this test's doing, not the card's)
        const { shown: [form], problems } = window.e2e.names(name);
        if (problems.length) ends = problems.join("; ").replace(/ \(.*/, "");
        else if (form !== seen.at(-1)) seen.push(form);
        // Where each form gives way: the line has this much room, and the longest form that fits in it
        // must not have given way yet, to a shorter one or to an ellipsis.
        const room = name.clientWidth, longest = forms.find(({ needs }) => needs <= room);
        const now = problems.length ? ends : `"${form}"`;
        const gaveWay = !!longest && (problems.length > 0 || forms.findIndex(({ text }) => text === form) > forms.indexOf(longest));
        if (gaveWay && !early.some((line) => line.startsWith(now))) early.push(`${now} at ${room}px, where "${longest.text}" (${Math.round(longest.needs)}px) fits`);
      }
      name.style.flex = name.style.width = ""; // the next name is measured on a card as it was
      return { forms: seen, ends, early };
    }));
    expect(stepped).toEqual([
      { forms: ["Felix Auger-Aliassime", "Auger-Aliassime", "A-Aliassime"], ends: 'SHORT NAME CUT button.mc-name "A-Aliassime"', early: [] },
      { forms: ["Alejandro Davidovich Fokina", "Davidovich Fokina", "D-Fokina"], ends: 'SHORT NAME CUT button.mc-name "D-Fokina"', early: [] },
    ]);
  });
});
