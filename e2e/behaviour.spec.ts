// How the page behaves under a finger, a pointer and a keyboard, on every screen, with a finished draw and
// with one in play.
import type { Locator, Page } from "@playwright/test";
import {
  PLAYERS, arcPoint, boxOf, expect, firstShown, open, press, pressArc, pressAt, pressBare, pressCorner, settled, test, type Draw,
} from "./support/app";
import { narrowCard, only, stillWide, type Known } from "./support/known";
import { ALL_SCREENS, SCREENS, onScreen, type ScreenName } from "./support/viewports";
import { SHORT, fills } from "./support/wheel";

/** Findings on the app as it is, each left for a fix of its own (e2e/README.md, "Known findings"). An excuse
 *  is handed to the one check that finds it, on the screens, the engine and the states of the page where it
 *  happens. Take each away with its fix. */
const KNOWN = {
  // In the header's bar the two year steps are 30px wide (header.css): enough under a pointer, which needs
  // 24px, and too narrow under a finger, which needs 44px. The bar shows from 900px up, and the one touch
  // screen that wide is the tablet held sideways: there the steps are found in every state of the page.
  yearSteps: { finding: /^button\.ctrl\.icon-btn "(?:Previous|Next) year" 30x44$/ },
  // On a tablet held upright the side column is 640px wide, and wider while it holds a card, with the card
  // and the list side by side (stage.css: the rules that begin .side:has(> [data-region="card"]:not(:empty))).
  // When the card's region fills, WebKit gives the card its half and leaves the column and the list as they
  // were: the column 640px wide, the list under the card. When the region empties, the column keeps the
  // width it has by then. Each lasts until something makes the browser work the styles out again. So the
  // column is 640px wide with a card in it, where a fresh layout gives it the screen's 804px, and 804px
  // wide once the card has gone, where a fresh layout gives 640px. The two widths and the two places are
  // the window's doing, not the font's.
  cardFills: { finding: /^the side column is 640px wide \(at 90, .*\), and 804px wide once laid out afresh \(at 8, .*\)$/ },
  cardEmpties: { finding: /^the side column is 804px wide \(at 8, .*\), and 640px wide once laid out afresh \(at 90, .*\)$/ },
  // A corner of the wheel takes a press in what the wheel's rim leaves of its box (wheel.css). On the 320px
  // screen that box is 122px a side, and the largest square in it that answers for the corner is 42 or
  // 43px: a pixel or two under the 44px a finger needs.
  corner: { finding: /^button\.corner\.[\w.-]+ ".*" takes a press in a square of (?<least>\d+)px at most \(its box is 122x122, cut along the wheel's rim\)$/, atLeast: 42 },
} satisfies Record<string, Known>;

/** Where the tip stands while a finger is on the wheel, near the top of a screen (README, "Known findings").
 *  The tip is kept on the screen, so above a finger that is close to the upper edge it has less than its
 *  44px. On the one screen that is low and wide, the wheel's outer rings are so near that edge that the tip
 *  has no room above the finger at all and lies under it: per arc, how far the finger is from the top of
 *  the screen there (the finding's first number) and how far the tip reaches down below it (its second:
 *  the same in both engines and in all three fonts, on a Mac and on the CI runner). With a finger nearer
 *  the edge than that, or a tip that reaches further down, it is reported like anything new. */
const under = (arc: string, atLeast: number, atMost: number): Known =>
  ({ finding: new RegExp(`^the tip lies under the finger on ${arc.replaceAll(".", "\\.")} \\(.*\\): the finger is (?<least>\\d+)(?:\\.\\d)?px from the top of the screen, and the tip reaches down to (?<most>[\\d.]+)px below it$`), atLeast, atMost });
const KNOWN_TIP: Partial<Record<ScreenName, Known[]>> = {
  land: [under("r.0.0.0.0.0.0.0", 12, 66.4), under("r.0.0.0.0.0.0", 21, 57.3), under("r.0.0.0.0.0", 47, 31.1), under("r.1.1.1.1.1.1.1", 12, 66.4)],
};

/** The links that are part of a sentence, and so not measured as controls: the three in the list's foot. */
const IN_A_SENTENCE = ["Tennis Abstract", "Flashscore", "Report a problem"];

/** An arc that stands for a match in every draw (a semi-finalist's, in the second ring: played in the
 *  finished draw, still to come in the one in play), and in the draw in play one of a match being played
 *  and one of a match that has been (a player of the last sixteen, in the fourth ring: an arc opens the
 *  match of its ring). */
const ARC = 'path.arc[data-id="r.0.0"]', LIVE = "path.arc.live", PLAYED = 'path.arc[data-id="r.0.0.0.0"]';

/** What lit() says of a wheel that nothing points at and nobody is picked on. */
const AT_REST = { tip: null, lit: [], dimmed: false };

/** The states a visitor can put the page in, in the order walk() goes through them. */
const STATE = {
  opened: "as opened",
  zoomed: "zoomed in",
  match: "with a match selected",
  live: "with a live match selected",
  played: "with a match selected that has been played",
  closed: "with the card closed again",
  player: "with a player card open",
  seeds: "with the seed list",
  elo: "with the Elo list",
  nations: "with the nations list",
  nation: "with a nation's players",
  menu: "with the draw menu open",
  search: "with the search open and its suggestions",
  // (these two are the wheel test's own to reach, from the search: the others are walk()'s)
  found: "with the match of a player found in the search",
  shut: "with that card put away by its close button",
  help: "with Help open",
} as const;
type State = (typeof STATE)[keyof typeof STATE];

/** Press a corner of the full draw and wait for the wheel to show the section that corner names. The page
 *  says both: the corner where it leads ("Zoom to Sinner's quarter, seed 1"), and the corners of a zoomed
 *  wheel which section they are round ("Zoomed to Sinner's quarter"). A corner that led to another quarter
 *  would zoom all the same. Gives what was scrolled when the corner was pressed. */
async function zoomIn(page: Page, place: "tl" | "tr" | "bl" | "br"): Promise<string> {
  // (in words and in 15 seconds: left to itself, reading the corner's name waits for the corner for the rest of the test)
  await expect(page.locator(`.corner.${place}`), `the wheel's ${place} corner, which is to be pressed`).toBeVisible();
  const says = (await page.locator(`.corner.${place}`).getAttribute("aria-label")) ?? "nothing";
  const scrolled = await pressCorner(page, place);
  await zoomedTo(page, says, `a press on the corner that says "${says}"`);
  return scrolled;
}
/** The wheel says it shows the section a corner named: "Zoom to Sinner's quarter, seed 1", "Next: Zverev's quarter". */
const zoomedTo = (page: Page, says: string, after: string): Promise<void> =>
  expect(page.locator(".chart nav"), `the section a zoomed wheel says it shows (.chart nav), after ${after}`)
    .toHaveAttribute("aria-label", `Zoomed to ${says.replace(/^(?:Zoom to|Next:) (.*?)(?:, seed \d+)?(?:, out)?$/, "$1")}`);

/** The lens switch shows the lens that was asked for as the one taken, and no other beside it. */
const lensIs = (page: Page, dim: "time" | "seed" | "country", after: string): Promise<void> =>
  expect(page.locator('[data-region="lens"] [aria-pressed="true"]'), `the lens its switch shows as taken, after ${after}`).toHaveAttribute("data-dim", dim);

/** Take one page through every state, one change at a time, and call `at` in each with the controls that
 *  state is about. Every change is made with a real press: a tap where the screen is touched, a click of the
 *  mouse where it is not; and one with a key, Escape on the match card. `kept` is what was scrolled just
 *  before the change, in the states that a press on the wheel itself or a key brings: neither scrolls
 *  anything, so there it has to be the same afterwards. The other states are left out of that, because a
 *  real press on a control below the fold scrolls to it first, and the app scrolls back up to the wheel
 *  when a row is picked. `at` may leave the search by picking a player in it. The walk ends with Help open. */
async function walk(page: Page, screen: ScreenName, draw: Draw, at: (state: State, of: string, kept?: string) => Promise<unknown>): Promise<void> {
  await at(STATE.opened, '[data-region="header"] :is(a, button)');

  // Zoomed in comes first, on a page that nothing has scrolled yet. The wheel then shows a part of the draw,
  // and its corners are the ways out: they are measured here, and once a narrow screen has been scrolled
  // down to its list and back, the WebKit this suite runs has the stage's scrollbar over their outer edge
  // (pressCorner in support/app.ts). The way back is the corner that says "Full draw".
  let kept = await zoomIn(page, "tr");
  await settled(page);
  await at(STATE.zoomed, ".chart nav .corner", kept);
  await pressCorner(page, "tl");
  await expect(page.locator(".chart nav"), 'the corners of a zoomed wheel (.chart nav), after a press on "Full draw"').toHaveCount(0);
  await settled(page);

  kept = await pressArc(page, ARC);
  await expect(page.locator(".match-card"), `match cards after a press on ${ARC}`).toHaveCount(1);
  await at(STATE.match, ".match-card :is(a, button)", kept);
  if (draw === "mid") {
    // a match in play: its card is written to in place as the points arrive
    kept = await pressArc(page, LIVE);
    await expect(page.locator(".match-card .mc-live"), `cards of a match in play (.mc-live) after a press on ${LIVE}`).toHaveCount(1);
    await expect(page.locator('.mc-pts[data-side="p1"]'), "the first player's points on the card of a match in play").toHaveText(/\d/);
    await at(STATE.live, ".match-card :is(a, button)", kept);
    // and one that has been played, as every match of the finished draw has: the card with the most on it
    kept = await pressArc(page, PLAYED);
    await expect(page.locator(".match-card .mc-won"), `winners marked on the card (.mc-won) after a press on ${PLAYED}`).toHaveCount(1);
    await at(STATE.played, ".match-card :is(a, button)", kept);
  }
  // A card is put away in two ways. This one goes with Escape; the test of the wheel puts a later one away
  // with its close button (STATE.shut).
  kept = await page.evaluate(() => window.e2e.scrolled());
  await page.keyboard.press("Escape");
  await expect(page.locator(".match-card"), "match cards after Escape").toHaveCount(0);
  await at(STATE.closed, '[data-region="list"] button', kept);

  // a row of the list picks its player: their card, and on a tall screen the page scrolls back to the wheel
  await press(page, page.locator(".lb-row").first());
  await expect(page.locator(".player-card"), "player cards after a press on the first row of the court-time list").toHaveCount(1);
  await at(STATE.player, ".player-card button");
  await press(page, page.locator('[data-dim="seed"]'));
  await expect(page.locator(".seed-panel"), 'seed lists after a press on "Seeds" in the lens bar').toHaveCount(1);
  await lensIs(page, "seed", 'a press on "Seeds" in the lens bar');
  await at(STATE.seeds, ".seed-panel button");
  await press(page, page.locator('[data-sort="elo"]'));
  await expect(page.locator('[data-sort="elo"][aria-pressed="true"]'), "the Elo order taken, after a press on its switch").toHaveCount(1);
  await at(STATE.elo, ".seed-panel button");
  await press(page, page.locator('[data-dim="country"]'));
  await expect(page.locator(".country-panel"), 'nations lists after a press on "Nations" in the lens bar').toHaveCount(1);
  await lensIs(page, "country", 'a press on "Nations" in the lens bar');
  await at(STATE.nations, ".country-panel button");
  // picking a nation lets the player go: the card closes
  await press(page, page.locator('[data-action="country"]').nth(1));
  await expect(page.locator(".ct-expand"), "nations opened (.ct-expand) after a press on the second nation").toHaveCount(1);
  await at(STATE.nation, ".ct-expand button");

  // the draw picker is a menu where the header has no room for its bar
  const menu = firstShown(page, ".only-narrow [data-action=toggle-menu]");
  if (await menu.count()) {
    await press(page, menu);
    await expect(page.locator(".dd-pop"), "draw menus (.dd-pop) after a press on the menu's button").toHaveCount(1);
    await at(STATE.menu, ".dd-pop button");
    await page.keyboard.press("Escape");
    await expect(page.locator(".dd-pop"), "draw menus (.dd-pop) after Escape").toHaveCount(0);
  }
  // every wider screen has to have the bar instead, or neither was looked at
  else await expect(page.locator(".slam-switch.only-wide"), "the header's bar of slams, on a screen that has no draw menu").toBeVisible();

  await press(page, firstShown(page, '[data-action="find-player"]'));
  // (15 seconds and words of its own, as a press has: left to itself, fill() waits for its field for the
  // rest of the test and says only that it did)
  await expect(page.locator(".find-input"), "the search's field, after a press on the Find button").toBeVisible();
  await expect(page.locator(".find-input"), "the search's field can be written in").toBeEditable();
  await page.locator(".find-input").fill("a", { timeout: 15_000 });
  // under a finger, or in a low window, it offers six players and not eight: the keyboard of a phone takes
  // half the screen (controllers/search.ts)
  await expect(page.locator(".find-opt"), 'players the search offers for "a"').toHaveCount(SCREENS[screen].touch || SCREENS[screen].height <= 600 ? 6 : 8);
  await at(STATE.search, ".find-opt");
  if (await page.locator(".find").count()) await page.keyboard.press("Escape");
  await expect(page.locator(".find"), "the search, after Escape or a pick").toHaveCount(0);

  // Help is a chunk of its own, fetched on first use: the page is settled when the sheet is up
  await press(page, firstShown(page, '[data-action="toggle-help"]'));
  await expect(page.locator(".help-sheet"), "Help's sheet, after a press on the Help button").toBeVisible();
  await at(STATE.help, ".help-sheet summary");
}

for (const screen of ALL_SCREENS) {
  for (const draw of ["done", "mid"] as const) {
    test.describe(`${screen}, ${draw}`, () => {
      test.use({ ...onScreen(SCREENS[screen]), draw });
      test.beforeEach(async ({ page }) => { await open(page); });

      test("an arc is pressed at its middle, and no corner covers one", async ({ page }) => {
        const full = await page.evaluate(() => window.e2e.arcs());
        expect(full.arcs, "arcs of a 128 draw").toBe(255);
        expect(full.probed, "arcs with their middle on screen").toBe(full.arcs);
        expect(full.missed, "arcs with something else over their middle").toEqual([]);
        expect(full.cornered, "points on an arc that a corner would take the press for").toBe(0);

        if (SCREENS[screen].touch) {
          // A finger laid on the wheel and slid across it explores the draw (controllers/hover.ts): the
          // tip names the arc under the finger, stands above the finger, which would otherwise cover it,
          // and follows from arc to arc; each player's path is lit in turn. A finger that has gone is done
          // looking: the tip goes, and so does the light, for nobody is picked. Two slides. One over four
          // arcs next to each other across the foot of the wheel, each a player of the round of 16 in every
          // draw, which ends with the finger lifting. One at the top, where the screen's edge is near: from
          // the rim in along the first player's road, ring by ring, and over the wheel's opening to the
          // last player of the draw. That one ends as a slide does that the browser makes a scroll of: the
          // touch is cancelled.
          const foot = ["r.0.1.1.0", "r.0.1.1.1", "r.1.0.0.0", "r.1.0.0.1"];
          const top = ["r.0.0.0.0.0.0.0", "r.0.0.0.0.0.0", "r.0.0.0.0.0", "r.0.0.0.0", "r.1.1.1.1.1.1.1"];
          const [across, down] = await page.evaluate(([foot, top]) => [window.e2e.slide(foot), window.e2e.slide(top, "is cancelled")], [foot, top]);
          expect(across.over.map((stop) => stop.arc), "arcs the finger was slid over, at the foot").toEqual(foot);
          expect(down.over.map((stop) => stop.arc), "arcs the finger was slid over, at the top").toEqual(top);
          // Where the tip has to stand (hover.ts): 44px clear of the finger, give or take the pixel a tip's
          // height is rounded by, and never off the screen: it keeps 8px from the upper edge. Near that
          // edge the two cannot both be had, and the app keeps the tip on the screen, as high as it goes:
          // there it has to be at those 8px, which leaves it less than 44px above the finger. What it may
          // not do is come down over the place the finger is on: it has to end above the middle of the touch.
          const misplaced: string[] = [];
          for (const stop of [...across.over, ...down.over]) {
            const here = `with a finger on ${stop.arc} (${PLAYERS[stop.whose]})`;
            expect(stop.tip ?? "no tip", `the tip, ${here}`).toContain(PLAYERS[stop.whose]);
            expect(stop.across, `the tip is over the finger, not beside it, ${here}`).toBe(true);
            expect(stop.inside, `the tip is on the screen, ${here}`).toBe(true);
            expect(stop.lit, `whose path is lit, ${here}`).toEqual([stop.whose]);
            expect(stop.dimmed, `the other arcs step back, ${here}`).toBe(true);
            const room = stop.at.y - 44 - stop.high! >= 8;
            if (room ? Math.abs(stop.above! - 44) > 1 : stop.top! > 9)
              misplaced.push(`the tip ends ${stop.above}px above the finger on ${stop.arc} (${PLAYERS[stop.whose]}), with its upper edge ${stop.top}px from the top of the screen: ` +
                (room ? "it has room to stand 44px above the finger" : "it has room to stand higher, 8px from the top"));
            else if (stop.above! <= 0)
              misplaced.push(`the tip lies under the finger on ${stop.arc} (${PLAYERS[stop.whose]}): the finger is ${stop.at.y}px from the top of the screen, and the tip reaches down to ${-stop.above!}px below it`);
          }
          only(misplaced, KNOWN_TIP[screen] ?? [], "where the tip stands", "while a finger slides over the wheel");
          expect(new Set(across.over.map((stop) => stop.whose)).size, "players the finger was slid over").toBe(foot.length);
          expect(across.lifted, "the wheel, once the finger has lifted").toEqual(AT_REST);
          expect(down.lifted, "the wheel, once the touch has been cancelled").toEqual(AT_REST);
        } else {
          // A mouse that comes to rest on an arc previews it (hover.ts): the tip names the arc's player and
          // stands beside the pointer, 14px from it each way, on whichever side has the room; the player's
          // path is lit. When the mouse leaves the page, over its upper edge, both go.
          // on a whole pixel: WebKit tells a page where its pointer is in whole pixels
          const middle = await arcPoint(page, 'path.arc[data-id="r.0.1.1.0"]'), on = { x: Math.round(middle.x), y: Math.round(middle.y) };
          await page.mouse.move(on.x, on.y);
          const over = await page.evaluate(([x, y]) => {
            const whose = document.querySelector<SVGElement>('path.arc[data-id="r.0.1.1.0"]')!.dataset.occupant!;
            const r = window.e2e.tipBox();
            return {
              ...window.e2e.lit(), whose,
              beside: r && [Math.min(Math.abs(r.left - x), Math.abs(r.right - x)), Math.min(Math.abs(r.top - y), Math.abs(r.bottom - y))].map(Math.round),
              inside: !!r?.inside,
            };
          }, [on.x, on.y]);
          const here = `with the mouse on r.0.1.1.0 (${PLAYERS[over.whose]})`;
          expect(over.tip ?? "no tip", `the tip, ${here}`).toContain(PLAYERS[over.whose]);
          expect(over.beside, `pixels from the pointer to the tip, across and up or down, ${here}`).toEqual([14, 14]);
          expect(over.inside, `the tip is on the screen, ${here}`).toBe(true);
          expect(over.lit, `whose path is lit, ${here}`).toEqual([over.whose]);
          expect(over.dimmed, `the other arcs step back, ${here}`).toBe(true);
          await page.mouse.move(on.x, -20);
          expect(await page.evaluate(() => window.e2e.lit()), "the wheel, once the mouse has left the page").toEqual(AT_REST);
        }

        // zoomed in, the corners hold the ways out: the same must hold for them
        await zoomIn(page, "tr");
        const zoomed = await page.evaluate(() => window.e2e.arcs());
        expect(zoomed.probed, "arcs of the zoomed section with their middle on screen").toBe(zoomed.arcs);
        expect(zoomed.arcs, "arcs of the zoomed section").toBeGreaterThan(0);
        expect(zoomed.missed, "zoomed: arcs with something else over their middle").toEqual([]);
        expect(zoomed.cornered, "zoomed: points on an arc that a corner would take the press for").toBe(0);

        // And in the Nations lens, where an arc wears a flag in place of a name: a press on the flag has to
        // be the arc's. The zoomed section, and then every arc of the full draw. (Asked here and not on the
        // walk through the states, which gets to this lens with the page scrolled: from then on the
        // WebKit this suite runs has a scrollbar over the wheel's right rim, as pressCorner says.)
        await press(page, page.locator('[data-dim="country"]'));
        await lensIs(page, "country", 'a press on "Nations" in the lens bar');
        const flagged = await page.evaluate(() => window.e2e.arcs());
        expect(flagged.probed, "Nations lens, zoomed: arcs with their middle on screen").toBe(zoomed.arcs);
        expect(flagged.missed, "Nations lens, zoomed: arcs with something else over their middle").toEqual([]);
        await pressCorner(page, "tl");
        await expect(page.locator(".chart nav"), 'the corners of a zoomed wheel (.chart nav), after a press on "Full draw"').toHaveCount(0);
        const flags = await page.evaluate(() => ({ ...window.e2e.arcs(), flags: document.querySelectorAll(".chart image.arc-flag").length }));
        expect(flags.flags, "flags on the wheel, in the Nations lens").toBeGreaterThan(0);
        expect(flags.probed, "Nations lens: arcs with their middle on screen").toBe(full.arcs);
        expect(flags.missed, "Nations lens: arcs with something else over their middle").toEqual([]);
      });

      test("the wheel never moves or resizes, and every control is big enough to press, in any state of the page", async ({ page }) => {
        /** Where the wheel is and what is drawn in it. Its place is counted on the page, not on the screen:
         *  on a tall screen the wheel is part of what scrolls (stage.css), and a press on the list scrolls
         *  it. What is drawn is the wheel's own size and how far the arcs stop short of the box on each
         *  side: a wheel can keep its box and be drawn smaller in it. */
        const look = (of: string, corners: boolean) => page.evaluate(async ([of, corners]) => {
          // once the last press is laid out and painted, and a scroll it started has come to rest: what
          // is on screen to be measured is then the same on every run
          await window.e2e.rested();
          const chart = document.querySelector(".chart")!, stage = document.querySelector(".stage")!;
          const r = chart.getBoundingClientRect(), { px, scale, short } = window.e2e.drawn();
          const place = [r.x + stage.scrollLeft + scrollX, r.y + stage.scrollTop + scrollY, r.width, r.height].map((n) => Math.round(n * 10) / 10);
          return {
            box: `at ${place[0]}, ${place[1]} on the page, ${place[2]} by ${place[3]}px`,
            scrolled: window.e2e.scrolled(),
            sides: `${px}px at ${scale} screen pixels a unit, stopping ${short.left}px short of its box on the left, ${short.right}px on the right, ${short.bottom}px below`,
            top: short.top, zoomed: !!chart.querySelector("nav"),
            found: window.e2e.targets(of, corners),
            // Nothing may hold something wider than itself: not the page, the stage under the wheel or the
            // side column (the one that scrolls where it sits beside the wheel), which would then scroll
            // sideways, and no other box that clips or scrolls (the rule of cut-text.spec.ts, without the text).
            wider: window.e2e.wider(),
            // what the wheel shows of a pick, who the list shows as picked, and whatever of a picked row is
            // written in the colour of its ground (it inverts its colours, and all of it has to)
            lit: window.e2e.lit(),
            picked: [...document.querySelectorAll<HTMLElement>(".row-pinned")].map((row) => row.dataset.player ?? ""),
            blank: [...document.querySelectorAll(".row-pinned")].flatMap((row) => window.e2e.inGround(row).map((part) => `${part} in ${window.e2e.named(row)}`)),
          };
        }, [of, corners] as const);
        type Look = Awaited<ReturnType<typeof look>>;
        let before: Look;
        const held = (now: Look, state: State, kept?: string) => {
          expect.soft(now.box, `the wheel's box, ${state}`).toBe(before.box);
          // On the page, because a real press on the list scrolls it. After a press on the wheel itself, or
          // a key, nothing is scrolled that was not before: there the wheel is where it was on the screen.
          if (kept !== undefined)
            expect.soft(now.scrolled, `what is scrolled, ${state}: a press on the wheel or a key scrolls nothing, so the wheel stays where it is on the screen`).toBe(kept);
          expect.soft(now.sides, `the wheel as it is drawn, ${state}`).toBe(before.sides);
          // The upper side is where the wheel opens for the names of its rounds, so the highest point of
          // its rim is not drawn. How much is missing depends on the rings: the full draw's stay as they
          // were, a zoomed section has rings of its own and is held to what wheel.spec.ts allows any wheel.
          if (!now.zoomed) expect.soft(now.top, `pixels the wheel stops short of its box above, ${state}`).toBe(before.top);
          else {
            expect.soft(now.top, `pixels the zoomed wheel stops short of its box above, ${state}`).toBeGreaterThanOrEqual(SHORT.least);
            expect.soft(now.top, `pixels the zoomed wheel stops short of its box above, ${state}`).toBeLessThanOrEqual(SHORT.most.top);
          }
        };
        /** What a real press on an arc leaves on the wheel, once its card is up (controllers/hover.ts). A
         *  finger has lifted and is done looking: no tip. A mouse is still where it pressed: its tip
         *  stays, on the screen, and says whose arc that is. For an arc that is decided that is the player
         *  on it; for one that is not, the players of its match as far as they are known, never the one
         *  the ratings put there. What is lit goes the same way: the player on a decided arc, and both
         *  players of a match nobody has won yet, whether it is being played or still to come. The one
         *  the ratings expect is never lit alone: a press on their arc picks nobody (src/app.ts). */
        const pressed = async (arc: string, pin: "the player on it" | "both players of its match") => {
          const left = await page.evaluate(([arc, both]) => {
            const whose = (e: Element | null): string => (e as SVGElement | null)?.dataset.occupant ?? "";
            const on = document.querySelector<SVGElement>(arc)!;
            // the two players of a match stand on the two arcs one ring out from its own
            const sides = [0, 1].map((side) => document.querySelector(`path.arc[data-id="${on.dataset.id}.${side}"]`));
            const pinned = both ? sides.map(whose) : [whose(on)];
            // an arc is somebody's once its match is decided; until then it may show who the ratings expect
            const decided = (e: Element | null): boolean => !!e && !e.classList.contains("projected") && !!whose(e);
            return {
              ...window.e2e.lit(), pinned: pinned.sort(),
              // the tip's first line: who it names
              head: document.querySelector(".tip b")?.textContent?.trim() ?? "",
              decided: decided(on), named: decided(on) ? [whose(on)] : sides.filter(decided).map(whose),
              inside: !!window.e2e.tipBox()?.inside,
            };
          }, [arc, pin === "both players of its match"] as const);
          expect(left.pinned.filter(Boolean).length, `players to be lit after a press on ${arc}`).toBe(pin === "the player on it" ? 1 : 2);
          expect(left.lit, `whose path is lit after a press on ${arc}: ${pin}`).toEqual(left.pinned);
          expect(left.dimmed, `the other arcs step back after a press on ${arc}`).toBe(true);
          if (SCREENS[screen].touch) expect(left.tip, `the tip after a tap on ${arc}`).toBeNull();
          else {
            // a decided arc is named in full; an undecided one by the family names of its match, as far
            // as they are known (readout.ts)
            const names = left.named.map((id) => (left.decided ? PLAYERS[id] : PLAYERS[id].split(" ").pop()!));
            const head = left.tip === null ? "no tip" : left.head;
            for (const name of names.length ? names : ["To be decided"]) expect(head, `who the tip names after a click on ${arc}`).toContain(name);
            // "Sinner – Struff", "Sinner – to be decided": with a dash, which no single player's name has
            if (!left.decided && names.length) {
              expect(head, `who the tip names after a click on ${arc}, which nobody has won yet: both sides of its match, not a player`).toContain(" – ");
            }
            expect(left.inside, `the tip is on the screen after a click on ${arc}`).toBe(true);
          }
        };
        /** Measure every control on screen. `of` are the ones this state of the page is here for: they
         *  have to be among those measured, or the state was never looked at. */
        const check = ({ found }: Look, state: State, of: string, corners: boolean) => {
          // the screen is judged as what it is: 44px each way under a finger, 24px under a pointer
          expect(found.coarse, "the page takes the screen for a touch screen").toBe(SCREENS[screen].touch);
          expect(found.checked, `controls on screen, ${state}`).toBeGreaterThan(5);
          expect.soft(found.among, `controls measured of the kind this state is about (${of}), ${state}`).toBeGreaterThan(0);
          // where the known findings are (README): the year steps of the header's bar, in every state; the
          // corners of the smallest wheel, where they are measured
          only(found.small, [...(screen === "tabland" ? [KNOWN.yearSteps] : []), ...(screen === "se" && corners ? [KNOWN.corner] : [])],
            `controls under ${found.least}px`, state);
          expect.soft(found.covered, `controls that something else takes a part of, ${state}`).toEqual([]);
          // a link in a sentence is not measured: these three, and no other link, are left out for that
          expect.soft(found.inSentence, `links left out as part of a sentence, ${state}`).toEqual(IN_A_SENTENCE);
        };
        // One page, opened once and taken through every state, and two things asked in each: is the wheel
        // where it was and drawn as it was, and can everything that shows be pressed. The page is taken as
        // the browser left it after each press, which is what a visitor has: nothing here makes it lay the
        // page out again.
        const seen = async (state: State, of: string, kept?: string): Promise<Look> => {
          // the wheel's corners are measured where they are what the state is about: the four quarters of
          // the full draw, and the ways out of a zoomed section
          const corners = state === STATE.opened || state === STATE.zoomed;
          // Where what is lit is asked, the pointer is taken off the page first, over its upper edge: what
          // the wheel shows is then the pin's alone. A mouse that stays on the arc or the row it pressed
          // goes on previewing that player: without this the screen with a mouse fails. Where the screen
          // is touched it changes nothing as the suite stands (README, "A press is a finger's").
          const pin = state === STATE.closed || state === STATE.player || state === STATE.nation || state === STATE.found || state === STATE.shut;
          if (pin) await page.mouse.move(1, -20);
          const now = await look(of, corners);
          if (state === STATE.opened) before = now; else held(now, state, kept);
          check(now, state, of, corners);
          expect.soft(now.wider, `what holds something wider than itself, ${state}`).toEqual([]);
          // What is lit follows what is picked. A card put away, with Escape or with its close button, lets
          // the player go, and so does a nation picked in the list: nothing is lit, and no arc has stepped
          // back. A player picked in the list has their path lit.
          if (state === STATE.closed || state === STATE.shut || state === STATE.nation)
            expect.soft(now.lit, `the wheel, ${state}: nobody is picked any more`).toEqual(AT_REST);
          expect.soft(now.blank, `what a picked row has written in the colour of its ground, ${state}`).toEqual([]);
          if (state === STATE.player) {
            expect(now.picked.length, `rows the list shows as picked, ${state}`).toBe(1);
            expect.soft(now.lit, `the wheel, ${state}: the path of the player picked in the list is lit`).toEqual({ tip: null, lit: now.picked, dimmed: true });
          }
          if (state === STATE.match) {
            // played in the finished draw, still to come in the one in play (its two players are known)
            await pressed(ARC, draw === "done" ? "the player on it" : "both players of its match");
            // the card has a place of its own: beside the wheel or below it
            const clear = await page.evaluate(() => {
              const card = document.querySelector(".match-card")!.getBoundingClientRect();
              const wheel = document.querySelector(".chart")!.getBoundingClientRect();
              return card.top >= wheel.bottom - 1 || card.left >= wheel.right - 1;
            });
            expect(clear, "the match card is clear of the wheel").toBe(true);
          }
          if (state === STATE.live) await pressed(LIVE, "both players of its match");
          if (state === STATE.search) {
            // a press in the field is a press to write there: the search stays open, with what it found
            const offered = await page.locator(".find-opt").count();
            await press(page, page.locator(".find-input"));
            await expect(page.locator(".find-opt"), "players the search offers, after a press in its field").toHaveCount(offered);
            await expect(page.locator(".find-input"), "the search field, after a press in it").toBeFocused();
            // a press on the search that is not in its field leaves the field the focus, and a phone its keyboard
            await press(page, page.locator(".find-status"));
            await expect(page.locator(".find-input"), "the search field, after a press on the line under the suggestions").toBeFocused();
            // and a press on a suggestion closes the search and opens that player's latest match, with
            // the keyboard on the card it brought (showPlayer in src/app.ts)
            const picked = (await page.locator(".find-opt").nth(1).getAttribute("data-player"))!;
            await press(page, page.locator(".find-opt").nth(1));
            await expect(page.locator(".find"), "the search, after a press on a suggestion").toHaveCount(0);
            await expect(page.locator(`.match-card .mc-name[data-player="${picked}"]`), "the card of the player pressed in the search").toHaveCount(1);
            await expect(page.locator(".match-card .card-close"), "keyboard focus after a press on a suggestion of the search: on the close button of the card it brought").toBeFocused();
            // The app scrolls back up to the wheel and the card now, and in WebKit that scroll is lost
            // some of the time when the match found is being played (README, "What the presses and the
            // walk do not see"). So the wheel is brought back here, as before a press on it: what is on
            // screen to be measured is then the card, on every run. A run in which the app's own scroll
            // did not come says so in its report, and on CI in the job's log: it is not pinned, and this
            // is the one place its rate can be read.
            const lost = await page.evaluate(async () => {
              await window.e2e.rested();
              const left = window.e2e.scrolled();
              await window.e2e.wheelBack();
              return left === window.e2e.scrolled() ? null : left;
            });
            if (lost) {
              const seenIt = `${STATE.found}: the app's scroll back up to the wheel did not come (it left ${lost})`;
              test.info().annotations.push({ type: "seen, not pinned", description: seenIt });
              if (process.env.CI) console.log(`seen, not pinned, ${seenIt}`);
            }
            const found = await seen(STATE.found, ".match-card :is(a, button)");
            expect.soft(found.lit.lit, `whose path is lit, ${STATE.found}`).toContain(picked);
            expect.soft(found.lit.dimmed, `the other arcs step back, ${STATE.found}`).toBe(true);
            // This card goes with its close button, where the first went with Escape: the wheel has to be
            // left alone either way.
            await press(page, page.locator(".card-close"));
            await expect(page.locator(".match-card"), "match cards after a press on the card's close button").toHaveCount(0);
            await seen(STATE.shut, '[data-region="list"] button');
          }
          return now;
        };
        await walk(page, screen, draw, seen);
        // a section of Help is a control like any other: the first one that is closed opens under a press
        const closed = await page.locator(".help-sec").evaluateAll((all) => all.findIndex((section) => !(section as HTMLDetailsElement).open));
        const section = page.locator(".help-sec").nth(closed);
        await press(page, section.locator("summary"));
        await expect(section, "the section of Help that was pressed, closed until then").toHaveAttribute("open", "");
        await press(page, page.locator(".help-close"));
        await expect(page.locator(".help-sheet"), "Help's sheets after a press on its cross").toHaveCount(0);
        // No double-tap zoom: two quick presses of a year step are two presses. And a finger slid over the
        // wheel is the wheel's, to read the draw with, where the browser would make a scroll of it:
        // sideways on every screen, and up and down too where the wheel is beside its list (wheel.css).
        // Where it is on top of its list it is part of what scrolls, and up and down is the page's (stage.css).
        // Which of the two it is is measured, not taken from the screen's shape: the side column starts
        // where the wheel's box ends, or beside it. (The nine screens are stacked when held upright.)
        const touch = await page.evaluate(() => {
          const wheel = document.querySelector(".chart")!.getBoundingClientRect(), side = document.querySelector(".side")!.getBoundingClientRect();
          return {
            page: getComputedStyle(document.body).touchAction, wheel: getComputedStyle(document.querySelector(".chart > svg")!).touchAction,
            stacked: side.top >= wheel.bottom - 1,
          };
        });
        expect(touch.page, "the page's touch-action").toBe("manipulation");
        expect(touch.stacked, "the wheel is on top of its list, not beside it").toBe(SCREENS[screen].height > SCREENS[screen].width);
        expect(touch.wheel, `the wheel's touch-action, ${touch.stacked ? "on top of its list" : "beside its list"}`).toBe(touch.stacked ? "pan-y pinch-zoom" : "pinch-zoom");
      });

      test("the page is laid out as its styles say, after every change", async ({ page, browserName }) => {
        // Was the page laid out as its styles say? After a change of state the browser is made to work every
        // style out again and lay the page out by the result: no element may then be anywhere else, or
        // another size. One that is had been left as it was before the change, which is what a visitor
        // sees until something else redraws the page. (A picture would not show it: taking a screenshot
        // makes WebKit lay the page out again.)
        // Asking repairs the page: after it, the page IS laid out as its styles say. So every step here
        // starts from a page that is right and makes one change. A fault that needs two changes in a row
        // with nothing between them to put the page right is not seen here, and no other test of this
        // file asks, so that theirs is the page a visitor has.
        // Where the known finding is (README): on the tablet held upright, in WebKit, whenever the card's
        // region fills and whenever it empties. It is excused where the column is measured as the finding
        // says, before the page is laid out afresh: 640px wide with a card in it, 804px without one. A
        // WebKit that does not leave the column so has nothing to excuse, and anything it reports is new.
        // And it is a WebKit in which the fault is gone: that fails here too, in words that say which
        // excuses to take away, because the ones in the two other files only go quiet.
        const stale: Partial<Record<State, Known>> = screen === "tab" && browserName === "webkit"
          ? { [STATE.match]: KNOWN.cardFills, [STATE.closed]: KNOWN.cardEmpties, [STATE.player]: KNOWN.cardFills, [STATE.nation]: KNOWN.cardEmpties }
          : {};
        /** Lay the page out afresh in a state, and hold what that moves against the finding known there.
         *  `demanded`: whether the finding has to be found, or is only excused where it is. */
        const afresh = async (state: State, known = stale[state], demanded = true) => {
          const { side, found } = await page.evaluate(() => {
            const side = window.e2e.sideColumn();
            return { side, found: window.e2e.afresh() };
          });
          const left = known === KNOWN.cardFills ? narrowCard(side) : stillWide(side);
          only(found, known && left ? [known] : [], "what a fresh layout moves or resizes", state);
          if (known && demanded) expect.soft(left ? "left stale" : `as its styles say, ${side.width}px wide ${side.card ? "with a card in it" : "without a card"}`,
            `the side column of the tablet held upright, ${state}, where WebKit has left it stale until now (README, Known findings, 7). ` +
            "Found as its styles say, the fault is fixed: take KNOWN.cardFills and KNOWN.cardEmpties away from this file, " +
            'the "tab, narrow card" rooms from cut-text.spec.ts and names.spec.ts, and the entry from e2e/README.md').toBe("left stale");
        };
        await walk(page, screen, draw, (state) => afresh(state));
        // The walk puts its card away with Escape. Its close button is the other way, and what that leaves
        // is laid out afresh here, once Help is closed: a card is opened for it, the page is put right
        // (that state is the walk's), and the one change is the press on the button. The known finding is
        // excused there where it is found, and not demanded: the four states above are where it is held.
        await press(page, page.locator(".help-close"));
        await expect(page.locator(".help-sheet"), "Help's sheets after a press on its cross").toHaveCount(0);
        await pressArc(page, ARC);
        await expect(page.locator(".match-card"), `match cards after a press on ${ARC}`).toHaveCount(1);
        await page.evaluate(() => { window.e2e.afresh(); });
        await press(page, page.locator(".match-card .card-close"));
        await expect(page.locator(".match-card"), "match cards after a press on the card's close button").toHaveCount(0);
        await afresh(STATE.shut, stale[STATE.closed], false);
      });

      test("the keyboard never loses its place, and Help gives it back", async ({ page }) => {
        // A press redraws part of the page, and the element that had the focus is replaced. The app hands
        // the focus on (paint() in src/app.ts): to the same control in the new markup, and only when that
        // is gone or can't be pressed any more to a landing place (the card's close button, the slam on
        // screen), and failing that to the wheel. Every one of those can be seen, so "focus is on something
        // visible" is true of a page that has stopped handing it back: each step says where it has to be.
        type Lands =
          | "itself" // the control pressed is still there after the redraw: the focus is back on it
          | { on: string; pressed: "gone" | "still there" }; // what the code promises the focus instead
        const WHEEL = '.chart[data-region="chart"]';
        const held = async (after: string, same: string, lands: Lands, shows = false) => {
          // once the redraw is laid out and painted
          const now = await page.evaluate(async ([same, landing]) => { await window.e2e.frames(2); return window.e2e.focusAfter(same, landing); },
            [same, lands === "itself" ? null : lands.on] as const);
          // whether the control is still there is part of what a step expects: a landing place is only
          // right while the control is gone, and a step that expects the control has to find it
          expect(now.there, `the control pressed (${same}) is on screen and can be pressed, after ${after}`)
            .toBe(lands === "itself" || lands.pressed === "still there");
          const wanted = lands === "itself" ? `the control pressed, ${same}` : lands.on;
          expect((lands === "itself" ? now.back : now.landed) ? wanted : now.on, `keyboard focus after ${after}`).toBe(wanted);
          // Whoever uses the keyboard has to see where they are: an outline round the control
          // (:focus-visible in base.css), a double line round the arc the wheel's keys are on (a11y.css).
          // A browser shows the first only while the keyboard is what is being used, and each engine has
          // its own idea of when that is once a press has come between: so it is asked (`shows`) where a
          // step has seen to it that both agree.
          if (shows) expect(now.ring, `what has the focus shows that it has, after ${after}: an outline (on the wheel, the double line round the arc its keys are on)`).toBe(true);
        };
        /** Press a control and ask where the keyboard is then; `arrived` waits for what the press brings.
         *  With "Enter" the keyboard is put on the control and Enter pressed. With "a press" the control
         *  is pressed for real, a click of the mouse or a tap of a finger, and nothing puts the keyboard
         *  on it first: WebKit does not focus a button it is told to press, so the app does (the click
         *  handler in src/app.ts), or its redraw would have no focus to hand on. Either way the focus has
         *  to end where the code promises. False when the control is not on this screen. */
        type Arrived = (after: string) => Promise<void>;
        const act = async (how: "Enter" | "a press", control: Locator, after: string, lands: Lands, arrived?: Arrived, shows = false): Promise<boolean> => {
          if (!(await control.count())) return false;
          // (`shows`: the Tab key first, until it has put the focus on something. It is how a keyboard
          // gets to a control, and where it stops on the way is each engine's and each system's own. What
          // counts here is that a key was the last thing to move the focus: WebKit shows no outline on a
          // focus the page gives while a press was.)
          if (shows) {
            let on = "BODY";
            for (let i = 0; i < 3 && on === "BODY"; i++) {
              await page.keyboard.press("Tab");
              on = await page.evaluate(() => window.e2e.focusAfter("body", null).on);
            }
            expect(on, "where the Tab key puts the keyboard, pressed up to three times (BODY: on nothing)").not.toBe("BODY");
          }
          const same = await control.evaluate((el, focus) => { if (focus) (el as HTMLElement).focus(); return window.e2e.sameAs(el); }, how === "Enter");
          if (how === "Enter") await page.keyboard.press("Enter"); else await press(page, control);
          const by = how === "Enter" ? after : `${after}, with a real press`;
          await arrived?.(by);
          await held(by, same, lands, shows);
          return true;
        };
        const enter = (control: Locator, after: string, lands: Lands, arrived?: Arrived, shows = false) => act("Enter", control, after, lands, arrived, shows);
        const real = (control: Locator, after: string, lands: Lands, arrived?: Arrived) => act("a press", control, after, lands, arrived);
        const must = async (pressed: Promise<boolean>, what: string) => expect(await pressed, `${what} is on screen`).toBe(true);
        const count = (selector: string, n: number): Arrived => (after) => expect(page.locator(selector), `how many of ${selector} there are after ${after}`).toHaveCount(n);
        /** A change of lens has arrived: its list is up, and the switch shows that lens as the one taken. */
        const lens = (dim: "seed" | "country", panel: string): Arrived => async (after) => { await count(panel, 1)(after); await lensIs(page, dim, after); };
        const first = (selector: string): Locator => firstShown(page, selector);

        // What every draw is put through is what a keyboard does. The real presses, and the controls that
        // are the same in any draw, are gone through with the finished draw alone: each of them costs a
        // redraw or a fetch, and a draw in play has nothing to add to them.
        const all = draw === "done";

        if (all) await test.step("Help", async () => {
          // Help opens with the keyboard inside it, and gives it back to the button that opened it
          // (controllers/help-overlay.ts), however it is opened and closed.
          const help = first(".ctrl.help");
          await help.focus();
          await page.keyboard.press("Enter");
          // Help is a chunk of its own, fetched on first use: the page is settled when the sheet is up
          const sheet = page.locator(".help-sheet");
          await expect(sheet, "Help's sheet, after Enter on the Help button").toBeVisible();
          await expect(sheet, "keyboard focus on Help's sheet, opened with Enter").toBeFocused();
          expect(await page.locator(".help-body ul").first().evaluate((ul) => getComputedStyle(ul).listStyleType),
            "list markers in Help").toBe("disc");
          await page.keyboard.press("Escape");
          await expect(sheet, "Help's sheets after Escape").toHaveCount(0);
          await expect(help, "keyboard focus on the Help button, after Escape on the sheet").toBeFocused();
          // and the same with real presses: on the Help button, and on the sheet's cross
          await press(page, help);
          await expect(sheet, "Help's sheet, after a real press on the Help button").toBeVisible();
          await expect(sheet, "keyboard focus on Help's sheet, opened with a real press").toBeFocused();
          await press(page, page.locator(".help-close"));
          await expect(sheet, "Help's sheets after a real press on its cross").toHaveCount(0);
          await expect(help, "keyboard focus on the Help button, after a real press on the sheet's cross").toBeFocused();
        });

        await test.step("zooming in, across and out", async () => {
          // A corner is the same control wherever the wheel is zoomed to: its data-key is its place, and
          // zooming changes only what it does (quarters.ts). A quarter's corner becomes "Zoom out", the
          // next section's stays the next section's, "Full draw" becomes a quarter's again.
          // and the wheel then shows the section the corner named
          const named = async (corner: string): Promise<Arrived> => {
            // (a corner that is not there is said by the step that presses it, at once: its name is not waited for)
            const says = (await first(corner).count()) ? (await first(corner).getAttribute("aria-label")) ?? "nothing" : "nothing";
            return (after) => zoomedTo(page, says, `${after} (the corner said "${says}")`);
          };
          await must(enter(first(".corner.tr"), "zooming in", "itself", await named(".corner.tr")), "a quarter's corner");
          await must(enter(first(".corner.br"), "going to the next section", "itself", await named(".corner.br")), "the next section's corner");
          await must(enter(first(".corner.tl"), "zooming out", "itself", count(ARC, 1)), "the way back to the full draw");
        });

        await test.step("the cards", async () => {
          await pressArc(page, ARC);
          // "Zoom in here" is on the card only while there is somewhere to zoom to: once the wheel shows
          // the match's part of the draw the button is gone, and the card's landing place has the focus
          if (all) await must(enter(first('.match-card [data-key="zoom"]'), "zooming in from the match card",
            { on: ".match-card .card-close", pressed: "gone" }, count(".chart nav", 1)), "Zoom in here, on the match card");
          // with Enter, and then the same two with a real press
          for (const by of all ? [enter, real] : [enter]) {
            // the player's card takes the match card's place and has no button for the player in it: the
            // card region's landing place is its close button
            await must(by(first(".match-card button.mc-name"), "picking a player on the match card",
              { on: ".player-card .card-close", pressed: "gone" }, count(".player-card", 1)), "a name on the match card");
            // and the match card takes the road's place: its close button again
            await must(by(first(".road"), "opening a match from a player's road",
              { on: ".match-card .card-close", pressed: "gone" }, count(".match-card", 1)), "a match on the player's road");
          }
          if (all) {
            // and the close button itself: nothing is left in the card's region to land on, so the wheel
            // has the focus
            await must(real(first(".match-card .card-close"), "closing the card",
              { on: WHEEL, pressed: "gone" }, count(".match-card", 0)), "the card's close button");
            // with no card left to close, Escape leaves the zoomed section: the wheel is drawn again, and
            // still has the focus
            await page.keyboard.press("Escape");
            await expect(page.locator(".chart nav"), "the corners of a zoomed wheel (.chart nav), after Escape with no card open").toHaveCount(0);
            await held("Escape on the zoomed wheel", WHEEL, "itself");
            await pressArc(page, ARC);
          }
          const name = first(".match-card .mc-name");
          const same = await name.evaluate((el) => { (el as HTMLElement).focus(); return window.e2e.sameAs(el); });
          await page.keyboard.press("Escape");
          await expect(page.locator(".match-card"), "match cards after Escape, with the keyboard on a name in the card").toHaveCount(0);
          // nothing is left in the card's region to land on: the wheel has it
          await held("Escape on the match card", same, { on: WHEEL, pressed: "gone" });
        });

        await test.step("the wheel's own keys", async () => {
          // The wheel is one stop for the keyboard, and it has the focus now. Inside it one arc is the one
          // the keys are on (controllers/keys.ts): Home goes to the centre, the down arrow one ring out,
          // to the first finalist's arc, r.0. That arc wears a double line (a11y.css), and Enter presses
          // it: the card of the match it stands for, which the page's address then names and the wheel
          // outlines by its two players' arcs. With the final played that is the final, r.0 and r.1;
          // before the semifinal that fills the arc is played it is that semifinal, r.0.0 and r.0.1.
          await page.keyboard.press("Home");
          await page.keyboard.press("ArrowDown");
          const on = page.locator('.chart path.arc[data-id="r.0"]');
          const d = (id: string): Promise<string | null> => page.locator(`.chart path.arc[data-id="${id}"]`).getAttribute("d");
          for (const line of [".arc-focus", ".arc-focus-gap"])
            await expect(page.locator(`.chart ${line}`), `the arc the keys are on after Home and the down arrow (${line}): the first finalist's, r.0`).toHaveAttribute("d", (await d("r.0"))!);
          await held("Home and the down arrow on the wheel", WHEEL, "itself", true);
          const match = (await on.getAttribute("data-match"))!;
          const sides = draw === "done" ? ["r.0", "r.1"] : ["r.0.0", "r.0.1"];
          await page.keyboard.press("Enter");
          await expect(page.locator(".match-card"), "match cards after Enter on the wheel, with its keys on r.0").toHaveCount(1);
          await expect(page, `the page's address after Enter on the wheel, with its keys on r.0: the match that arc stands for, ${match}`).toHaveURL(new RegExp(`[?&]match=${match}(&|$)`));
          await expect(page.locator(".chart .arc-sel"), `the match outlined on the wheel after Enter on r.0: by the arcs of its two players, ${sides.join(" and ")}`)
            .toHaveAttribute("d", `${await d(sides[0])}${await d(sides[1])}`);
          await held("Enter on the wheel", WHEEL, "itself", true);
          await page.keyboard.press("Escape");
          await expect(page.locator(".match-card"), "match cards after Escape, with the keyboard on the wheel").toHaveCount(0);
          await held("Escape on a card opened from the wheel", WHEEL, "itself", true);
        });

        await test.step("the lists and their switches", async () => {
          // A row is redrawn as the picked one, or its list is redrawn round it, and a switch is redrawn
          // with another choice taken: each is the same control after it (everything it is wired to is
          // the same), so the focus is back on it.
          if (all) await must(real(first(".lb-row"), "picking a player in the court-time list", "itself", count(".player-card", 1)), "a row of the court-time list");
          // what the list opens with: who won a finished draw, or the matches of one in play. Its card
          // opens beside a list that is not redrawn at all.
          await must(enter(first('[data-region="list"] [data-action="open-match"]'), "opening a match from the top of the list", "itself",
            count(".match-card", 1)), "a match at the top of the list");
          // (the one place where a control of the page is asked for its outline)
          await must(enter(first('[data-dim="seed"]'), "changing the lens", "itself", lens("seed", ".seed-panel"), true), "the lens switch");
          if (!all) return;
          await must(real(first('[data-sort="elo"]'), "changing the order of the seed list", "itself",
            count('[data-sort="elo"][aria-pressed="true"]', 1)), "the sort switch");
          await must(enter(first(".sp-row"), "picking a player in the seed list", "itself", count(".sp-row.row-pinned", 1)), "a row of the seed list");
          await must(real(first('[data-dim="country"]'), "changing the lens", "itself", lens("country", ".country-panel")), "the lens switch");
          await must(real(page.locator(".ct-row").nth(1), "picking a nation", "itself", count(".ct-expand", 1)), "a row of the nations list");
          await must(enter(first(".ct-pl"), "picking a player of a nation", "itself", count(".player-card", 1)), "a player in a nation's list");
        });

        if (all) await test.step("the theme and the search", async () => {
          // the theme switch says what it will do next, so its label changes when it is pressed: it is
          // still the same control
          await must(real(first('[data-action="theme"]'), "changing the theme", "itself",
            (after) => expect(page.locator("html"), `the page's theme after ${after}`).toHaveAttribute("data-theme", "light")), "the theme switch");
          // The search takes the keyboard into its field and gives it back to what opened it
          // (controllers/search.ts), whichever way it is closed: Escape, or its cross.
          const find = first('[data-action="find-player"]');
          const opener = await find.evaluate((el) => window.e2e.sameAs(el));
          await press(page, find);
          await expect(page.locator(".find-input"), "keyboard focus in the search's field, after a real press on Find").toBeFocused();
          await page.keyboard.press("Escape");
          await expect(page.locator(".find"), "the search, after Escape").toHaveCount(0);
          await held("Escape on the search", opener, "itself");
          await press(page, find);
          await expect(page.locator(".find-input"), "keyboard focus in the search's field, after a second real press on Find").toBeFocused();
          await must(real(page.locator(".find-close"), "closing the search",
            { on: '[data-region="header"] [data-action="find-player"]', pressed: "gone" }, count(".find", 0)), "the search's cross");
        });

        await test.step("the draw picker", async () => {
          // a menu on a narrow screen, a row of buttons in the bar on a wide one
          // The menu takes the keyboard in with it, to the slam on screen (menus.ts): its trigger is still
          // there, and rightly without the focus.
          const trigger = first(".only-narrow [data-action=toggle-menu]");
          const inMenu: Lands = { on: '.dd-pop .slam.active[aria-checked="true"]', pressed: "still there" };
          const menu = await enter(trigger, "opening the draw menu", inMenu, count(".dd-pop", 1));
          const slam = `${menu ? ".dd-pop" : ".slam-switch"} .slam.active`;
          const step = (dir: "left" | "right", lands: Lands, how: "Enter" | "a press" = "Enter") => async (): Promise<boolean> => {
            const control = first(`[data-key="year-${dir}"]:not([disabled])`);
            const year = (await control.count()) ? await control.getAttribute("data-year") : null;
            // the other year's draw has to be fetched: the page is settled when its wheel is up
            return act(how, control, `a year ${dir === "left" ? "back" : "on"}, to ${year}`, lands, async (after) => {
              await expect(page, `the page's title after ${after}`).toHaveTitle(new RegExp(`\\b${year}\\b`));
              await settled(page);
            });
          };
          // A year step is the same control in every year (its data-key), so the focus stays on it for as
          // long as there is a year to step to: back to 2025, 2024 and 2023 (the draws go back to 2009),
          // on to 2024 and 2025. The step on to 2026 arrives at the latest year, where "Next year" is
          // disabled and can't take the focus: the header's landing place is the slam on screen. One step
          // each way is a real press. The draw in play is left and come back to, one step each way: the
          // years between are the finished draw's.
          const latest: Lands = { on: slam, pressed: "gone" };
          const steps = all
            ? [step("left", "itself"), step("left", "itself", "a press"), step("left", "itself"),
              step("right", "itself", "a press"), step("right", "itself"), step("right", latest), step("right", latest)]
            : [step("left", "itself"), step("right", latest), step("right", latest)];
          let taken = 0;
          for (const take of steps) if (await take()) taken++;
          // every one of them but the last, which the latest year has no button for
          expect(taken, "year steps taken").toBe(steps.length - 1);
          await page.keyboard.press("Escape");
          if (menu) await expect(page.locator(".dd-pop"), "draw menus (.dd-pop) after Escape").toHaveCount(0);
          // Escape puts the menu away and gives the keyboard back to its trigger (menus.ts). The bar has
          // nothing for Escape to close by now, so there the focus stays on the slam it was left on.
          await held("Escape on the draw picker", `[data-region="header"] ${slam}`,
            menu ? { on: ".only-narrow [data-action=toggle-menu]", pressed: "gone" } : "itself");
          if (!all) return;

          if (menu) {
            // A press outside the open menu closes it and does nothing else (menus.ts): the arc under the
            // press is not selected. The menu goes without its trigger being asked, so the focus it held
            // has nowhere in the header to land, and the wheel has it. The arc is one the menu does not
            // lie over.
            await must(real(trigger, "opening the draw menu", inMenu, count(".dd-pop", 1)), "the draw menu's trigger");
            const outside = await page.evaluate(() => [...document.querySelectorAll<SVGGeometryElement>(".chart path.arc:not(.tick)")]
              .map((arc) => ({ arc, ...window.e2e.arcMiddle(arc) })).reverse()
              .find(({ arc, x, y }) => document.elementFromPoint(x, y) === arc)!.arc.dataset.id!);
            await pressArc(page, `path.arc[data-id="${outside}"]`);
            await expect(page.locator(".dd-pop"), `draw menus (.dd-pop) after a press outside the menu, on ${outside}`).toHaveCount(0);
            await held(`a press outside the draw menu, on ${outside}`, `[data-region="header"] ${slam}`, { on: WHEEL, pressed: "gone" });
            expect(await page.locator(".match-card, .player-card").count(), `cards opened by a press outside the draw menu, on ${outside}`).toBe(0);
            expect(await page.evaluate(() => window.e2e.lit()), `the wheel after a press outside the draw menu, on ${outside}`).toEqual(AT_REST);
          }

          // Another slam of the year. In the bar its button is redrawn as the one on screen: the same
          // control. In the menu, picking closes the menu, and the keyboard goes back to its trigger.
          const other = `${menu ? ".dd-pop" : ".slam-switch"} .slam:not(.active):not([disabled])`;
          if (menu) await press(page, trigger);
          const name = await first(other).innerText();
          await must(real(first(other), `picking ${name}`, menu ? { on: ".only-narrow [data-action=toggle-menu]", pressed: "gone" } : "itself", async (after) => {
            await expect(page, `the page's title after ${after}`).toHaveTitle(new RegExp(`^${name} `));
            await settled(page);
          }), "another slam of the year");
          // and the other tour: the same button, now the one taken
          await must(real(first('[data-tour="WTA"]'), "changing the tour", "itself", async (after) => {
            await expect(page, `the page's address after ${after}`).toHaveURL(/\/wta\//);
            await expect(page.locator(".chart > svg"), "wheels drawn after changing the tour").toHaveCount(1);
            await settled(page);
          }), "the tour switch");
        });
      });

      test("a picked row stays readable, and a redraw never changes the scroll position", async ({ page }) => {
        /** Press at the end of whatever scrolls and see that the redraw left it there. The press is a real
         *  one, on the last control of its kind that can be reached with the page scrolled to its end.
         *  False when the page is short enough to need no scrolling. */
        const stays = async (pressed: string, state: string): Promise<boolean> => {
          const end = await page.evaluate((selector) => window.e2e.toEnd(selector), pressed);
          if (!end) return false;
          expect(end.before, `scrolled down before the press, ${state}`).toBeGreaterThan(0);
          await pressAt(page, end.x, end.y);
          const moved = await page.evaluate(() => window.e2e.redrawn());
          // where it was, or as far as the redrawn page still goes
          expect(Math.abs(moved.after - Math.min(end.before, moved.max)),
            `pixels ${end.scroller} jumped (${end.before} to ${moved.after}, of ${moved.max}), ${state}`).toBeLessThanOrEqual(2);
          return true;
        };
        /** A picked row, or the choice taken in a switch, inverts ink and ground: nothing in it may end up
         *  written in the ground's colour, the row's own text or any part of it. */
        const readable = async (row: Locator, which: string) => {
          await expect(row, `picked rows on the page, ${which}`).toHaveCount(1);
          const unreadable = await row.evaluate((row) => window.e2e.inGround(row));
          expect(unreadable, `what is written in the colour of its ground, ${which}`).toEqual([]);
        };

        await press(page, page.locator('[data-dim="seed"]'));
        await lensIs(page, "seed", 'a press on "Seeds" in the lens bar');
        await expect(page.locator(".sp-row.on").first(), "the first player of the seed list who is still in").toBeVisible();
        const wheel = await page.locator(".chart > svg").elementHandle();
        await press(page, page.locator(".sp-row.on").first());
        await readable(page.locator(".row-pinned"), "a player who is still in");
        expect(await wheel!.evaluate((svg) => svg.isConnected), "picking a row left the wheel as it was drawn").toBe(true);

        // The last row of the list is the one a finger can reach with the list scrolled to its end. Picking
        // it brings the wheel back into view on a tall screen (showWheel in src/app.ts); letting it go
        // again redraws the list and takes the player's card away, and that must leave the list where it
        // is. The seed list is longer than any of these screens, so here there is always something to scroll.
        await press(page, page.locator(".sp-row").last());
        await readable(page.locator(".sp-row.row-pinned:not(.on)"), "a player who is out");
        expect(await stays(".row-pinned", "letting a picked row go"), "the seed list scrolls").toBe(true);

        // with a match card open, a change of lens redraws the list under it (the court-time list is short:
        // on the largest screen it and the card fit without scrolling). The lens switch stays put while
        // its list scrolls, so it can be pressed at the end of the list.
        await pressArc(page, draw === "mid" ? LIVE : 'path.arc[data-id="r.0"]');
        await expect(page.locator(".match-card"), "match cards after a press on an arc").toHaveCount(1);
        expect(await stays('[data-dim="time"]', "changing the lens with a card open"), "the seed list scrolls, with a card open").toBe(true);
        await lensIs(page, "time", 'a press on "Court time" at the end of the seed list');
        // (on the largest screen the court-time list and the card fit, and there is nothing to press at the
        // end of: the report says so, where it happens)
        if (await stays('[data-dim="seed"]', "changing the lens back with a card open")) await lensIs(page, "seed", 'a press on "Seeds" at the end of the court-time list');
        else test.info().annotations.push({ type: "not asked", description: "changing the lens back with a card open: nothing scrolls on this screen with the court-time list" });

        // A nation picked at the end of its list: its players are listed under it, and the list stays
        // where it is. The card is put away first: a nation picked with a card open closes it, and where
        // the card is above the list the page gets shorter by it, which is not the jump asked about here.
        // It is put away with a press on a part of the wheel where nothing is drawn, the third way there
        // is: that lets go of the card and of whoever is picked, like the two others.
        await pressBare(page);
        await expect(page.locator(".match-card"), "match cards after a press on a part of the wheel where nothing is drawn").toHaveCount(0);
        expect(await page.evaluate(() => window.e2e.lit()), "the wheel after a press on a part of it where nothing is drawn").toEqual(AT_REST);
        await press(page, page.locator('[data-dim="country"]'));
        await lensIs(page, "country", 'a press on "Nations" in the lens bar');
        expect(await stays('[data-action="country"]', "picking a nation at the end of its list"), "the nations list scrolls").toBe(true);
        // and a player of that nation: with the rows of the court-time list (asked on the walk through
        // the states) and of the seed list, that is every kind of row that can be picked
        await press(page, page.locator(".ct-pl").first());
        await readable(page.locator(".ct-pl.row-pinned"), "a player in a nation's list");
        await readable(page.locator('[data-region="lens"] .ctrl.active'), "the lens taken, in its switch");

        // The other theme has an ink and a ground of its own for what is picked (base.css): the same row
        // and the same switch again, once the theme switch has been pressed.
        await press(page, firstShown(page, '[data-action="theme"]'));
        await expect(page.locator("html"), "the page's theme after a press on the theme switch").toHaveAttribute("data-theme", "light");
        await readable(page.locator(".ct-pl.row-pinned"), "a player in a nation's list, in the light theme");
        await readable(page.locator('[data-region="lens"] .ctrl.active'), "the lens taken, in its switch, in the light theme");
      });
    });
  }
}

// A screen that changes size under the page: a phone turned on its side, a window made smaller. The wheel is
// drawn in real pixels, so it has to be drawn again for its new box (the ResizeObserver in src/app.ts): left
// as it was, it would only be scaled, its 11px type with it.
const RESIZED: { name: string; from: ScreenName; to: ScreenName[] }[] = [
  { name: "a phone turned on its side and back", from: "phone", to: ["land", "phone"] },
  { name: "a desktop window made smaller", from: "desk", to: ["lap"] },
];
for (const { name, from, to } of RESIZED) {
  test.describe(name, () => {
    test.use({ ...onScreen(SCREENS[from]), draw: "done" });

    test("the wheel is drawn again for the size its box has now", async ({ page }) => {
      await open(page);
      for (const [turn, size] of to.entries()) {
        const { width, height } = SCREENS[size], now = `at ${width}x${height}, after ${turn + 1} ${turn ? "changes" : "change"} of size`;
        await page.setViewportSize({ width, height });
        // drawn for its box: this waits for exactly that, and says what it saw instead when it never comes
        await settled(page);
        const wheel = await page.evaluate(() => window.e2e.drawn());
        // in real pixels, and out to its box: what wheel.spec.ts holds every wheel to
        fills(wheel, { width, height }, `, ${now}`);
        expect(wheel.arcs, `arcs, ${now}`).toBe(255);
        expect(await page.evaluate(() => window.e2e.wider()), `what holds something wider than itself, ${now}`).toEqual([]);
      }
      // and it is the wheel a page opened at that size has: the same box, to a tenth of a pixel
      const turned = await boxOf(page, ".chart");
      await open(page);
      expect(turned, "the wheel's box after the changes of size, against a page opened at that size").toBe(await boxOf(page, ".chart"));
    });
  });
}
