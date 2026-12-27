// The wheel itself: drawn in real pixels, out to the edge of a box as big as the screen allows, with no label
// under 11px and none longer than the arc it is written on, whether it runs along the ring or outwards
// along a spoke. The figures of every run are in the report, as an annotation on the test.
import type { Page, TestInfo } from "@playwright/test";
import { DRAW_PATH, click, expect, open, settled, shoot, test } from "./support/app";
import { ALL_SCREENS, SCREENS, onScreen, type ScreenName } from "./support/viewports";

/** The smallest a label may be on screen (MIN_FONT in src/render/arc-label.ts). */
const MIN_FONT = 11;

async function measure(page: Page, info: TestInfo, screen: ScreenName, arcs: number | null) {
  const wheel = await page.evaluate(() => window.e2e.wheel());
  info.annotations.push({ type: "wheel", description: JSON.stringify(wheel) });
  const { width, height } = SCREENS[screen];
  // px-true: a size of 11 in the drawing is 11 pixels on the screen
  expect(wheel.scale, "screen pixels per unit of the drawing").toBeCloseTo(1, 2);
  expect(wheel.minFont, "the smallest label, in pixels").toBeGreaterThanOrEqual(MIN_FONT);
  expect(wheel.spilled, "labels longer than the room on their arc, or out of it").toEqual([]);
  expect(wheel.labels, "labels on the wheel").toBeGreaterThan(0);
  // never under the 280px it needs to be read, and close to the shorter side of the screen
  expect(wheel.px, "the wheel's size").toBeGreaterThanOrEqual(Math.max(280, Math.floor(0.85 * Math.min(width, height))));
  // That was the box. The drawing itself has to reach it: 2px short on every side, the room kept for the
  // outline of the selected match (view.ts), give or take half a pixel. At the top it may be 2px more: the
  // wheel opens at 12 o'clock, so the highest point of its rim is not drawn. A zoomed section is laid out
  // round the whole circle as well (layout.ts), so it is held to the same.
  for (const [side, most] of [["left", 2.5], ["right", 2.5], ["bottom", 2.5], ["top", 4.5]] as const) {
    expect(wheel.short[side], `pixels the drawing stops short of its box, ${side}`).toBeGreaterThanOrEqual(1.5);
    expect(wheel.short[side], `pixels the drawing stops short of its box, ${side}`).toBeLessThanOrEqual(most);
  }
  if (arcs !== null) expect(wheel.arcs, "arcs").toBe(arcs);
  return wheel;
}

/** The wheels kept as a picture too, at the device's own pixels: screen and draw, and the picture's name. */
const PICTURED: Record<string, string> = {
  "phone, done": "done-phone", "desk, done": "done-desk", "land, done": "land",
  "phone, mid": "mid-phone", "phone, early": "early-phone", "desk, early": "early-desk",
};

for (const screen of ALL_SCREENS) {
  for (const draw of ["done", "mid", "early"] as const) {
    test.describe(`${screen}, ${draw}`, () => {
      test.use({ ...onScreen(SCREENS[screen]), draw });

      test("the wheel is drawn in real pixels, fills its box, and can be read", async ({ page }, info) => {
        await open(page);
        const wheel = await measure(page, info, screen, 255);
        // Most names run outwards along a spoke, and those are judged by where their ends lie. Only the
        // smallest wheel has none: its rings past the names along them are ticks, and its straight labels
        // are the two lines the centre may hold.
        if (screen !== "se") expect(wheel.spokes, "labels written along a spoke").toBeGreaterThan(2);
        // a draw that has got somewhere names the players who got furthest, on any screen
        if (draw !== "early") expect(wheel.named, "players named on the wheel").toBeGreaterThanOrEqual(8);
        const picture = PICTURED[`${screen}, ${draw}`];
        if (picture) await shoot(page, info, `wheel-${picture}`, ".chart");
      });
    });
  }
}

/** The other ways the wheel is drawn: a zoomed section (which has fewer arcs than the draw), another lens,
 *  the other tour in the light theme. Each is kept as a picture too. */
const VIEWS: { name: string; screen: ScreenName; path?: string; light?: boolean; zoom?: boolean }[] = [
  { name: "zoom-phone", screen: "phone", zoom: true },
  { name: "zoom-desk", screen: "desk", zoom: true },
  { name: "country-desk", screen: "desk", path: `${DRAW_PATH}?view=country` },
  { name: "seed-light-tab", screen: "tab", path: "/wta/2026/wimbledon?view=seed", light: true },
];

for (const view of VIEWS) {
  test.describe(`view ${view.name}`, () => {
    test.use({ ...onScreen(SCREENS[view.screen]), colorScheme: view.light ? "light" : "dark" });

    test("the wheel is drawn in real pixels, fills its box, and can be read", async ({ page }, info) => {
      await open(page, view.path);
      if (view.zoom) {
        await click(page, ".corner");
        await expect(page.locator(".chart nav")).toHaveCount(1);
        await settled(page);
      }
      await measure(page, info, view.screen, view.zoom ? null : 255);
      await shoot(page, info, `wheel-${view.name}`, ".chart");
    });
  });
}
