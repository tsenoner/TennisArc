// Pictures of the page in the states worth looking at, in both engines. They are not compared with anything:
// CI uploads them (and the contact sheets made from them, support/contact-sheets.ts) for a person to look at.
// A measurement only proves what it measures; some faults have only ever been seen in a picture.
// The states are reached with clicks sent straight to the element (click in support/app.ts), not with real
// presses: a picture is of the state alone, and a real press on a mouse screen would leave the pointer's tip
// and its hover in it. That every one of these controls can be pressed is behaviour.spec.ts's to show.
import type { Page } from "@playwright/test";
import { DRAW_PATH, arcPoint, click, expect, open, painted, shoot, test, type Staged } from "./support/app";
import { ALL_SCREENS, SCREENS, onScreen, type ScreenName } from "./support/viewports";

interface Shot { name: string; screen: ScreenName; draw?: Staged; light?: boolean; path?: string; then?: (page: Page) => Promise<void>; }

const arc = (id: string) => (page: Page) => click(page, `path.arc[data-id="${id}"]`);
const browse = (view: "season" | "champions") => async (page: Page) => {
  await click(page, '[data-action="browse"]');
  if (view === "champions") await click(page, '[data-tb="view"][data-view="champions"]');
  await expect(page.locator(view === "season" ? ".tb-slams" : ".tb-board")).toBeVisible();
};
const card = async (page: Page) => { await expect(page.locator(".match-card")).toHaveCount(1); };

const SHOTS: Shot[] = [
  // the finished draw on every screen, and in the light theme
  ...ALL_SCREENS.map((screen): Shot => ({ name: `done-${screen}`, screen })),
  { name: "done-phone-light", screen: "phone", light: true },
  { name: "done-desk-light", screen: "desk", light: true },
  // a draw in play, and one on its first day
  { name: "mid-phone", screen: "phone", draw: "mid" },
  { name: "mid-desk", screen: "desk", draw: "mid" },
  { name: "mid-desk-light", screen: "desk", draw: "mid", light: true },
  { name: "early-phone", screen: "phone", draw: "early" },
  { name: "early-desk", screen: "desk", draw: "early" },
  // the other two lenses
  ...(["seed", "country"] as const).flatMap((view): Shot[] => [
    { name: `${view}-desk`, screen: "desk", path: `${DRAW_PATH}?view=${view}` },
    { name: `${view}-phone`, screen: "phone", path: `${DRAW_PATH}?view=${view}` },
    { name: `${view}-desk-light`, screen: "desk", light: true, path: `${DRAW_PATH}?view=${view}` },
  ]),
  // a match on the card: finished, live, suspended, still to be played
  ...(["phone", "land", "tab", "desk"] as const).map((screen): Shot => ({ name: `match-${screen}`, screen, then: arc("r.0.0") })),
  { name: "match-desk-light", screen: "desk", light: true, then: arc("r.0.0") },
  ...(["phone", "desk", "se"] as const).map((screen): Shot => ({
    name: `live-${screen}`, screen, draw: "mid",
    then: async (page) => {
      await click(page, "path.arc.live", 1);
      await expect(page.locator('.mc-pts[data-side="p1"]')).toHaveText(/\d/); // the current game has arrived
    },
  })),
  { name: "susp-phone", screen: "phone", draw: "mid", then: (page) => click(page, "path.arc.suspended") },
  { name: "sched-phone", screen: "phone", draw: "mid", then: arc("r.0") },
  // zoomed in: by a corner, and by pressing a selected arc again
  { name: "zoom-phone", screen: "phone", then: (page) => click(page, ".corner") },
  { name: "zoom-desk", screen: "desk", then: (page) => click(page, ".corner") },
  { name: "zoom3-phone", screen: "phone", then: async (page) => { await arc("r.0.1.1")(page); await arc("r.0.1.1")(page); } },
  // a picked player, a nation, Help, the tip under the pointer, the end of the list
  { name: "player-phone", screen: "phone", then: (page) => click(page, ".lb-row") },
  { name: "player-desk", screen: "desk", then: (page) => click(page, ".lb-row") },
  { name: "nation-desk", screen: "desk", path: `${DRAW_PATH}?view=country`, then: (page) => click(page, ".ct-row") },
  {
    name: "help-phone", screen: "phone",
    then: async (page) => { await click(page, '[data-action="toggle-help"]'); await expect(page.locator(".help-sheet")).toBeVisible(); },
  },
  {
    name: "hover-desk", screen: "desk",
    then: async (page) => {
      const { x, y } = await arcPoint(page, 'path.arc[data-id="r.0.1.0"]');
      await page.mouse.move(x, y);
      await expect(page.locator(".tip")).toBeVisible();
    },
  },
  // the tournament browser, with a whole season to show: its season view and its Grand Slam champions
  ...(["se", "phone", "tab", "lap"] as const).flatMap((screen): Shot[] => [
    { name: `browser-season-${screen}`, screen, draw: "season", then: browse("season") },
    { name: `browser-champions-${screen}`, screen, draw: "season", then: browse("champions") },
  ]),
  { name: "browser-season-phone-light", screen: "phone", draw: "season", light: true, then: browse("season") },
  { name: "browser-champions-phone-light", screen: "phone", draw: "season", light: true, then: browse("champions") },
  { name: "browser-season-lap-light", screen: "lap", draw: "season", light: true, then: browse("season") },
  { name: "browser-champions-lap-light", screen: "lap", draw: "season", light: true, then: browse("champions") },
  // and as the seed's own manifest has it: Grand Slams alone, with no champion named
  { name: "browser-slams-only-phone", screen: "phone", then: browse("season") },
  { name: "browser-slams-only-champions-phone", screen: "phone", then: browse("champions") },
  { name: "listend-phone", screen: "phone", then: (page) => page.locator(".stage").evaluate((stage) => stage.scrollTo(0, 99999)) },
];

for (const shot of SHOTS) {
  test.describe(shot.name, () => {
    test.use({ ...onScreen(SCREENS[shot.screen]), draw: shot.draw ?? "done", colorScheme: shot.light ? "light" : "dark" });

    test("screenshot", async ({ page }, info) => {
      await open(page, shot.path);
      await shot.then?.(page);
      if (/^(match|live|susp|sched)-/.test(shot.name)) await card(page);
      await painted(page);
      await shoot(page, info, shot.name);
    });
  });
}
