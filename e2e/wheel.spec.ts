// The wheel itself: drawn in real pixels, out to the edge of a box as big as the screen allows, with no label
// under 11px, none out of the arc it is written on and none upside down, whether it runs along the ring or
// outwards along a spoke. The figures of every run are in the report, as an annotation on the test.
import type { Page, TestInfo } from "@playwright/test";
import { DRAW_PATH, click, expect, open, settled, shoot, test } from "./support/app";
import { ALL_SCREENS, SCREENS, onScreen, type ScreenName } from "./support/viewports";

/** The smallest a label may be on screen (MIN_FONT in src/render/arc-label.ts). */
const MIN_FONT = 11;

/** The fewest of each kind of label a wheel may carry: written straight (outwards along a spoke, or across
 *  the centre), along a ring, and as a flag. */
interface Floor { spokes: number; rings: number; flags?: number; }

/** Per screen, about half of what the app draws on it in the draw and the font that give it fewest (Apple's
 *  font in both engines, DejaVu Sans in WebKit and Arimo in Chromium, as on the CI runner): a wider font
 *  writes fewer names, and half leaves it the room. What the app draws, fewest to most over the three draws:
 *  320px 0 to 2 straight and 15 to 46 along a ring, 360px 8 to 34 and 7 to 14, 390px 16 to 66 and 15 to 46,
 *  844x390 24 to 98 and 7 to 14, and from the tablet up 112 to 276 and 16 to 30. The smallest wheel has no
 *  ring wide enough for a spoke: all it writes straight is the final's time, in a draw that has one. */
const FLOOR: Record<ScreenName, Floor> = {
  se: { spokes: 0, rings: 7 }, small: { spokes: 4, rings: 3 }, phone: { spokes: 8, rings: 7 }, land: { spokes: 12, rings: 3 },
  tab: { spokes: 56, rings: 8 }, tabland: { spokes: 56, rings: 8 }, lap: { spokes: 56, rings: 8 }, desk: { spokes: 56, rings: 8 },
  wide: { spokes: 56, rings: 8 },
};

async function measure(page: Page, info: TestInfo, screen: ScreenName, arcs: number | null, floor: Floor) {
  const wheel = await page.evaluate(() => window.e2e.wheel());
  info.annotations.push({ type: "wheel", description: JSON.stringify(wheel) });
  const { width, height } = SCREENS[screen];
  // px-true: a size of 11 in the drawing is 11 pixels on the screen
  expect(wheel.scale, "screen pixels per unit of the drawing").toBeCloseTo(1, 2);
  expect(wheel.minFont, "the smallest label, in pixels").toBeGreaterThanOrEqual(MIN_FONT);
  expect(wheel.spilled, "labels longer than the room on their arc, or out of it").toEqual([]);
  expect(wheel.turned, "labels written upside down, or from right to left").toEqual([]);
  // A wheel with nothing written on it has no label that is out of its arc. The rounds' names at 12 o'clock
  // are labels too, so a count of all of them says little: each kind has to be there.
  expect(wheel.labels, "labels on the wheel").toBeGreaterThan(0);
  expect(wheel.spokes, "labels written straight: along a spoke, or across the centre").toBeGreaterThanOrEqual(floor.spokes);
  expect(wheel.rings, "labels written along their ring").toBeGreaterThanOrEqual(floor.rings);
  expect(wheel.flags, "flags on the wheel").toBeGreaterThanOrEqual(floor.flags ?? 0);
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
        const wheel = await measure(page, info, screen, 255, FLOOR[screen]);
        // a draw that has got somewhere names the players who got furthest, on any screen
        if (draw !== "early") expect(wheel.named, "players named on the wheel").toBeGreaterThanOrEqual(8);
        const picture = PICTURED[`${screen}, ${draw}`];
        if (picture) await shoot(page, info, `wheel-${picture}`, ".chart");
      });
    });
  }
}

/** The other ways the wheel is drawn: a zoomed section (which has fewer arcs than the draw), another lens,
 *  the other tour in the light theme. Each is kept as a picture too, and each has its own floor, again
 *  about half of what the app draws in the font that gives it fewest: 24 to 27 straight labels and 7 along a
 *  ring in the section on the phone, 17 or 18 and 15 in the one on the desktop, 112 to 114 and 15 for the
 *  other tour. The country lens writes no names at all: a player is a flag there, 127 of them. */
const VIEWS: { name: string; screen: ScreenName; path?: string; light?: boolean; zoom?: boolean; floor: Floor }[] = [
  { name: "zoom-phone", screen: "phone", zoom: true, floor: { spokes: 12, rings: 3 } },
  { name: "zoom-desk", screen: "desk", zoom: true, floor: { spokes: 8, rings: 7 } },
  { name: "country-desk", screen: "desk", path: `${DRAW_PATH}?view=country`, floor: { spokes: 0, rings: 0, flags: 63 } },
  { name: "seed-light-tab", screen: "tab", path: "/wta/2026/wimbledon?view=seed", light: true, floor: { spokes: 56, rings: 7 } },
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
      await measure(page, info, view.screen, view.zoom ? null : 255, view.floor);
      await shoot(page, info, `wheel-${view.name}`, ".chart");
    });
  });
}

// The final's time is written across the middle of the centre disc, and Chromium does not always say that a
// point on that line is in the disc (see within() in support/probes.ts): whether it does depends on where
// on the screen the wheel is. On the suite's screens the wheel sits on a whole pixel. Here the header is made
// a fraction of a pixel higher, as a font with another line height would make it, and the wheel under it
// 12px smaller: the time is 79px long in a disc 93px across, and has to be found there all the same.
for (const draw of ["mid", "early"] as const) {
  test.describe(`lap, ${draw}, the wheel a fraction of a pixel down`, () => {
    test.use({ ...onScreen(SCREENS.lap), draw });

    test("the final's time is found in the centre disc wherever the wheel is on the screen", async ({ page }) => {
      await open(page);
      const before = await page.evaluate(() => window.e2e.wheel().px);
      await page.evaluate(() => { document.querySelector<HTMLElement>(".controls")!.style.paddingBottom = "20.3px"; });
      await expect.poll(() => page.evaluate(() => window.e2e.wheel().px), "the wheel's size under the higher header").toBe(before - 12);
      await settled(page);
      const at = await page.evaluate(() => {
        const top = document.querySelector(".chart")!.getBoundingClientRect().top;
        return { fraction: top % 1 !== 0, time: [...document.querySelectorAll(".chart text.arc-center")].map((t) => t.textContent) };
      });
      expect(at.fraction, "the wheel is a fraction of a pixel down the screen").toBe(true);
      expect(at.time, "the final's time, across the centre").not.toEqual([]);
      const wheel = await page.evaluate(() => window.e2e.wheel());
      expect(wheel.spilled, "labels longer than the room on their arc, or out of it").toEqual([]);
      expect(wheel.turned, "labels written upside down, or from right to left").toEqual([]);
    });
  });
}
