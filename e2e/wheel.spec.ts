// The wheel itself: drawn in real pixels, as big as its box allows, with no label under 11px and none longer
// than the arc it is written on. The figures of every run are in the report, as an annotation on the test.
import type { Page, TestInfo } from "@playwright/test";
import { click, expect, open, settled, shoot, test, type Draw } from "./support/app";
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
  expect(wheel.spilled, "labels longer than the room on their arc").toEqual([]);
  expect(wheel.labels, "labels on the wheel").toBeGreaterThan(0);
  // never under the 280px it needs to be read, and close to the shorter side of the screen
  expect(wheel.px, "the wheel's size").toBeGreaterThanOrEqual(Math.max(280, Math.floor(0.85 * Math.min(width, height))));
  if (arcs !== null) expect(wheel.arcs, "arcs").toBe(arcs);
  return wheel;
}

for (const screen of ALL_SCREENS) {
  for (const draw of ["done", "mid", "early"] as const) {
    test.describe(`${screen}, ${draw}`, () => {
      test.use({ ...onScreen(SCREENS[screen]), draw });

      test("the wheel is drawn in real pixels, fills its box, and can be read", async ({ page }, info) => {
        await open(page);
        const wheel = await measure(page, info, screen, 255);
        // a draw that has got somewhere names the players who got furthest, on any screen
        if (draw !== "early") expect(wheel.named, "players named on the wheel").toBeGreaterThanOrEqual(8);
      });
    });
  }
}

/** The other ways the wheel is drawn. Each is kept as a picture too, at the device's own pixels. */
const VIEWS: { name: string; screen: ScreenName; draw?: Draw; path?: string; light?: boolean; zoom?: boolean; arcs: number | null }[] = [
  { name: "done-phone", screen: "phone", arcs: 255 },
  { name: "done-desk", screen: "desk", arcs: 255 },
  { name: "mid-phone", screen: "phone", draw: "mid", arcs: 255 },
  { name: "early-phone", screen: "phone", draw: "early", arcs: 255 },
  { name: "early-desk", screen: "desk", draw: "early", arcs: 255 },
  { name: "land", screen: "land", arcs: 255 },
  { name: "zoom-phone", screen: "phone", zoom: true, arcs: null },
  { name: "zoom-desk", screen: "desk", zoom: true, arcs: null },
  { name: "country-desk", screen: "desk", path: "/atp/2026/wimbledon?view=country", arcs: 255 },
  { name: "seed-light-tab", screen: "tab", path: "/wta/2026/wimbledon?view=seed", light: true, arcs: 255 },
];

for (const view of VIEWS) {
  test.describe(`view ${view.name}`, () => {
    test.use({ ...onScreen(SCREENS[view.screen]), draw: view.draw ?? "done", colorScheme: view.light ? "light" : "dark" });

    test("the wheel is drawn in real pixels, fills its box, and can be read", async ({ page }, info) => {
      await open(page, view.path);
      if (view.zoom) {
        await click(page, ".corner");
        await expect(page.locator(".chart nav")).toHaveCount(1);
        await settled(page);
      }
      await measure(page, info, view.screen, view.arcs);
      await shoot(page, info, `wheel-${view.name}`, ".chart");
    });
  });
}
