// A tour event's draw, not a Grand Slam's: a sheet of 32 lines with four byes and one of 64, both best of
// three for the men. The wheel and everything read off the draw has to hold for them: the rounds are named
// for their own sizes, a bye's empty line is no open slot and no match, and the key reads the hours of a
// best-of-three draw. The draws are built in memory (src/fixtures/synthetic.ts) and handed to the page in
// place of the seed's file, as the wound-back draws are (support/draws.ts): nothing in public/data is touched.
import type { Page } from "@playwright/test";
import { makeSyntheticTourSnapshot } from "../src/fixtures/synthetic";
import type { Snapshot } from "../src/model";
import { DRAW_PATH, click, expect, open, painted, pressArc, shoot, test } from "./support/app";
import { SNAPSHOT } from "./support/draws";
import { SCREENS, onScreen, type Screen } from "./support/viewports";

const SHEET_32 = makeSyntheticTourSnapshot({ tour: "ATP", drawSize: 32, byes: 4, bestOf: 3, drawOrder: "rebuilt" });
const SHEET_64 = makeSyntheticTourSnapshot({ tour: "ATP", drawSize: 64, byes: 8, bestOf: 3, tier: "500" });

/** Hand the page `snapshot` where it asks for the suite's draw. (A route of the page is asked before the
 *  context's own, so the manifest stays the suite's and only the draw is another.) */
const serve = async (page: Page, snapshot: Snapshot): Promise<void> => {
  await page.route(`**/data/${SNAPSHOT}`, (route) => route.fulfill({ json: snapshot }));
};

/** The rounds the wheel names at 12 o'clock, rim first. */
const ringNames = (page: Page): Promise<string[]> => page.locator("text.ring-label").allTextContents();

/** The byes of a draw, by the match they stand in for. */
const byesOf = (s: Snapshot) => Object.values(s.matches).filter((m) => m.status === "bye");

const SIZES: Record<string, Screen> = { "320x640": { width: 320, height: 640, dpr: 2, touch: true }, "390x844": SCREENS.phone, "1280x800": SCREENS.lap };

test.describe("a sheet of 32 with four byes", () => {
  test.use(onScreen(SCREENS.lap));
  test.beforeEach(async ({ page }) => { await serve(page, SHEET_32); });

  test("the wheel is the whole sheet, its rounds named for their own sizes", async ({ page }) => {
    await open(page);
    await expect(page, "the page's title").toHaveTitle("Synthetic Open 2026 — TennisArc");
    expect(await page.locator("path.arc").count(), "arcs: 32 lines and every round inwards to the champion").toBe(63);
    expect(await ringNames(page), "the rounds named on the wheel").toEqual(expect.arrayContaining(["R32", "R16", "QF", "SF", "F"]));
    expect((await ringNames(page)).filter((name) => /R128|R64/.test(name)), "rounds this sheet does not have").toEqual([]);
    expect(await page.locator(".corner").count(), "the corners of the four quarters").toBe(4);
  });

  test("a bye's empty line is no open slot: no colour, no name, and the word where it fits", async ({ page }) => {
    await open(page);
    const empty = page.locator("path.arc.bye");
    await expect(empty, "empty lines on the wheel").toHaveCount(byesOf(SHEET_32).length);
    for (const line of await empty.all()) {
      expect(await line.getAttribute("fill"), "the fill of an empty line").toBe("none");
      expect(await line.getAttribute("data-occupant"), "who an empty line says is on it").toBe("");
      expect(await line.getAttribute("class"), "an empty line is not one still to be played").not.toContain("projected");
    }
    await expect(page.locator("text.arc-bye-word").first(), "the word on an empty line").toHaveText("Bye");
    for (const size of await page.locator("text.arc-bye-word").evaluateAll((all) => all.map((t) => Number(t.getAttribute("font-size")))))
      expect(size, "the size of the word on an empty line").toBeGreaterThanOrEqual(11);
    // the finished draw has nothing left to play: the key must not point at a bye's two lines as "not played
    // yet", in the lens of court time (where the player's own line has no time) or in that of the seeds
    await expect(page.locator(".legend-pending"), "the key's swatch for a slot not played yet, by court time").toHaveCount(0);
    await page.goto(`${DRAW_PATH}?view=seed`);
    await expect(page.locator("path.arc.bye").first()).toBeAttached();
    await expect(page.locator(".legend-pending"), "the key's swatch for a slot not played yet").toHaveCount(0);
    await expect(page.getByRole("img", { name: /4 byes in the first round/ }), "the wheel's name for a screen reader").toBeAttached();
  });

  test("a press on the empty line picks the player it lets through, and opens no match", async ({ page }) => {
    await open(page);
    const bye = byesOf(SHEET_32)[0];
    const through = SHEET_32.players[bye.p1!];
    const ink = (): Promise<string> => page.locator("text.arc-bye-word").first().evaluate((word) => getComputedStyle(word).fill + " / " + getComputedStyle(word).stroke);
    const atRest = await ink();
    await pressArc(page, `path.arc.bye[data-bye="${through.id}"]`);
    await expect(page.locator(".player-card"), "the card of the player who goes through").toHaveAttribute("aria-label", through.name);
    // the player's path is lit now and every other name takes the page's ink: the word on an empty line keeps its own
    await expect(page.locator(".sunburst.arc-dim-mode"), "the wheel with a path lit").toHaveCount(1);
    expect(await ink(), "the ink of the word on an empty line, while a path is lit").toBe(atRest);
    await expect(page.locator(".match-card"), "match cards after a press on a bye").toHaveCount(0);
    // their road: the bye is one plain row, with nothing to press
    const row = page.locator(".road-list .road-bye");
    await expect(row, "the bye on the player's road").toHaveCount(1);
    await expect(row).toHaveText(/R32\s*Bye/);
    expect(await row.evaluate((e) => e.tagName), "the bye's row is not a button").toBe("DIV");
    // the player's own first-round arc does the same
    await click(page, ".card-close");
    await pressArc(page, `path.arc[data-match="${bye.id}"][data-occupant="${through.id}"]`);
    await expect(page.locator(".player-card")).toHaveCount(1);
    await expect(page.locator(".match-card")).toHaveCount(0);
  });

  test("a link to a bye shows the player, never an empty match card", async ({ page }) => {
    const bye = byesOf(SHEET_32)[1];
    await open(page, `${DRAW_PATH}?match=${bye.id}`);
    await expect(page.locator(".player-card"), "the card a link to a bye opens").toHaveAttribute("aria-label", SHEET_32.players[bye.p1!].name);
    await expect(page.locator(".match-card")).toHaveCount(0);
  });

  test("by keyboard the empty line is said to be a bye", async ({ page }) => {
    await open(page);
    const bye = byesOf(SHEET_32)[0];
    const empty = await page.locator(`path.arc.bye[data-bye="${bye.p1}"]`).getAttribute("data-id");
    await page.locator(".chart").focus();
    // from the centre out to the rim along the line's own path: each step down lands on the first child
    for (const step of empty!.split(".").slice(1)) {
      await page.keyboard.press("ArrowDown");
      if (step === "1") await page.keyboard.press("ArrowRight");
    }
    await expect(page.locator(".arc-status"), "what is said on the empty line").toHaveText(/^Bye\. .+ goes through to the round of 16 without a match/);
    // Enter picks the player, and says so: the focus stays on the wheel, so nothing else would
    await page.keyboard.press("Enter");
    await expect(page.locator(".arc-status"), "what is said after Enter on the empty line").toHaveText(`Bye. Player card opened: ${SHEET_32.players[bye.p1!].name}`);
    await expect(page.locator(".match-card")).toHaveCount(0);
  });

  test("a match is best of three: two or three sets, and the key reads a best-of-three draw's hours", async ({ page }) => {
    await open(page);
    await pressArc(page, 'path.arc[data-id="r.0"]');
    await expect(page.locator(".match-card")).toHaveCount(1);
    const sets = await page.locator(".mc-score tr").first().locator("td.mc-set").count();
    expect(sets, "sets on the final's card").toBeGreaterThanOrEqual(2);
    expect(sets, "sets on the final's card").toBeLessThanOrEqual(3);
    await expect(page.locator(".legend"), "the key of court time").toContainText("2 to 4h");
    await expect(page.locator(".legend")).not.toContainText("10 to 15h");
  });

  test("the draw says, once and quietly, that its line order is rebuilt", async ({ page }) => {
    await open(page);
    await expect(page.locator(".draw-order")).toHaveText(/^Line order rebuilt from results/);
    await expect(page.locator(".draw-order")).toHaveCount(1);
  });
});

test.describe("a sheet of 64", () => {
  test.use(onScreen(SCREENS.lap));
  test.beforeEach(async ({ page }) => { await serve(page, SHEET_64); });

  test("the wheel is the whole sheet, and a quarter of it can be zoomed into and left again", async ({ page }) => {
    await open(page);
    expect(await page.locator("path.arc").count(), "arcs of the full sheet").toBe(127);
    expect(await ringNames(page), "the rounds named on the wheel").toEqual(expect.arrayContaining(["R64", "R32", "R16", "QF", "SF", "F"]));
    await expect(page.locator(".draw-order"), "a note on the line order of a draw that has its real one").toHaveCount(0);
    await click(page, ".corner");
    await expect(page.locator("path.arc"), "arcs of one quarter").toHaveCount(31);
    expect(await ringNames(page), "the rounds named in a quarter").toEqual(expect.arrayContaining(["R64", "R32", "R16"]));
    await click(page, '.corner[data-id=""]');
    await expect(page.locator("path.arc")).toHaveCount(127);
  });

  test("the list by Elo is as long as the draw has seeds", async ({ page }) => {
    await open(page, `${DRAW_PATH}?view=seed&sub=elo`);
    await expect(page.locator(".seed-panel h2"), "the heading of the Elo list").toHaveText("How far the top 16 by Elo got");
    await expect(page.locator(".sp-row")).toHaveCount(16);
  });
});

// Pictures, for a person to look at (screenshots.spec.ts says why): both sheets on the smallest phone, a
// phone and a laptop, dark and light.
for (const [sheet, snapshot] of [["32", SHEET_32], ["64", SHEET_64]] as const) {
  for (const [size, screen] of Object.entries(SIZES)) {
    for (const light of [false, true]) {
      test.describe(`sheet of ${sheet}, ${size}, ${light ? "light" : "dark"}`, () => {
        test.use({ ...onScreen(screen), colorScheme: light ? "light" : "dark" });
        test("a picture of the draw, and of a bye's player picked", async ({ page }, info) => {
          await serve(page, snapshot);
          await open(page);
          expect(await page.locator("path.arc.bye").count(), "empty lines drawn").toBe(byesOf(snapshot).length);
          // nothing on the wheel is written under the floor, on any of these screens
          const sizes = await page.locator(".chart > svg text").evaluateAll((all) => all.map((t) => Number(t.getAttribute("font-size"))));
          expect(sizes.length, "texts on the wheel").toBeGreaterThan(5);
          expect(Math.min(...sizes), "the smallest text on the wheel, in px").toBeGreaterThanOrEqual(11);
          await painted(page);
          const name = `small-${sheet}-${size}${light ? "-light" : ""}`;
          await shoot(page, info, name);
          await shoot(page, info, `${name}-wheel`, ".chart");
          await click(page, "path.arc.bye");
          await expect(page.locator(".player-card")).toHaveCount(1);
          await painted(page);
          await shoot(page, info, `${name}-bye`);
        });
      });
    }
  }
}
