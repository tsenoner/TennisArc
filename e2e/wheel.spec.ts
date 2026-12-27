// The wheel itself: drawn in real pixels, out to the edge of a box as big as the screen allows, with no label
// under 11px, none out of the arc it is written on and none upside down, whether it runs along the ring or
// outwards along a spoke, every one of them painted where it can be seen, and every player named who has an
// arc wide enough. The figures of every run are in the report, as an annotation on the test.
import type { Page, TestInfo } from "@playwright/test";
import { DRAW_PATH, PLAYERS, click, expect, open, settled, shoot, test, type Draw } from "./support/app";
import { ALL_SCREENS, SCREENS, onScreen, type ScreenName } from "./support/viewports";
import { fills } from "./support/wheel";

/** The smallest a label may be on screen (MIN_FONT in src/render/arc-label.ts). */
const MIN_FONT = 11;

/** The largest it may be (emitArcLabel and centreSched in src/render): written straight, and along its ring. */
const MAX_FONT = { spokes: 13, rings: 15 };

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

/** The players a wheel names, by screen and draw: a number no font changes, because a name gives way to a
 *  shorter form of itself and the last of them is three letters. Every player is named once, on the
 *  furthest arc they reached (labelAnchors in src/derive/bracket.ts), where that ring is wide enough to
 *  write on: the last 16 on the two smallest wheels, the last 32 on the two other phones, all 128 from the
 *  tablet up. The champion of a finished draw is named by the pill at the centre instead, and in a draw
 *  that has only begun the rings a phone writes on are not decided yet. */
const NAMED: Record<ScreenName, Record<Draw, number>> = {
  se: { done: 15, mid: 16, early: 0 }, small: { done: 15, mid: 16, early: 0 },
  phone: { done: 31, mid: 32, early: 0 }, land: { done: 31, mid: 32, early: 0 },
  tab: { done: 127, mid: 128, early: 128 }, tabland: { done: 127, mid: 128, early: 128 }, lap: { done: 127, mid: 128, early: 128 },
  desk: { done: 127, mid: 128, early: 128 }, wide: { done: 127, mid: 128, early: 128 },
};

/** `names`: the players by id, where the wheel is the suite's own draw with names on it: each label is then
 *  held against the player whose arc it is on. */
async function measure(page: Page, info: TestInfo, screen: ScreenName, arcs: number | null, floor: Floor, names?: Readonly<Record<string, string>>) {
  // (where the letters of a label along its ring stand can be measured in Chromium alone: see wheel() in support/probes.ts)
  const letters = page.context().browser()?.browserType().name() === "chromium";
  const wheel = await page.evaluate((ask) => window.e2e.wheel(ask), { letters, names });
  info.annotations.push({ type: "wheel", description: JSON.stringify(wheel) });
  fills(wheel, SCREENS[screen]);
  expect(wheel.minFont, "the smallest label, in pixels").toBeGreaterThanOrEqual(MIN_FONT);
  expect(wheel.largest.spokes, "the largest label written straight, in pixels").toBeLessThanOrEqual(MAX_FONT.spokes);
  expect(wheel.largest.rings, "the largest label along its ring, in pixels").toBeLessThanOrEqual(MAX_FONT.rings);
  expect(wheel.unseen, "what is written on the wheel and cannot be seen").toEqual([]);
  expect(wheel.spilled, "labels longer than the room on their arc, or out of it").toEqual([]);
  expect(wheel.turned, "labels written upside down, or from right to left").toEqual([]);
  expect(wheel.misnamed, "labels that are not the name of the player whose arc they are on").toEqual([]);
  if (wheel.pill) expect(wheel.pill.off, `pixels the pill at the centre ("${wheel.pill.says}") is off the middle of the wheel`).toBeLessThanOrEqual(1);
  // A wheel with nothing written on it has no label that is out of its arc. The rounds' names at 12 o'clock
  // are labels too, so a count of all of them says little: each kind has to be there.
  expect(wheel.labels, "labels on the wheel").toBeGreaterThan(0);
  expect(wheel.spokes, "labels written straight: along a spoke, or across the centre").toBeGreaterThanOrEqual(floor.spokes);
  expect(wheel.rings, "labels written along their ring").toBeGreaterThanOrEqual(floor.rings);
  expect(wheel.flags, "flags on the wheel").toBeGreaterThanOrEqual(floor.flags ?? 0);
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
        const wheel = await measure(page, info, screen, 255, FLOOR[screen], PLAYERS);
        expect(wheel.named, "players named on the wheel").toBe(NAMED[screen][draw]);
        expect(wheel.pill !== null, "a pill at the centre of the wheel, which names the champion of a finished draw").toBe(draw === "done");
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
 *  other tour. The country lens writes no names at all: a player is a flag there, and no font changes how
 *  many, so all 127 have to be there (the champion is the pill). `named` is the players named, as above:
 *  the 32 of a quarter but the one in its middle, and all of the other tour's but its champion. */
const VIEWS: { name: string; screen: ScreenName; path?: string; light?: boolean; zoom?: boolean; floor: Floor; named: number }[] = [
  { name: "zoom-phone", screen: "phone", zoom: true, floor: { spokes: 12, rings: 3 }, named: 31 },
  { name: "zoom-desk", screen: "desk", zoom: true, floor: { spokes: 8, rings: 7 }, named: 31 },
  { name: "country-desk", screen: "desk", path: `${DRAW_PATH}?view=country`, floor: { spokes: 0, rings: 0, flags: 127 }, named: 0 },
  { name: "seed-light-tab", screen: "tab", path: "/wta/2026/wimbledon?view=seed", light: true, floor: { spokes: 56, rings: 7 }, named: 127 },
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
      // (a zoomed section is of the suite's own draw, whose players are known by name)
      const wheel = await measure(page, info, view.screen, view.zoom ? null : 255, view.floor, view.path ? undefined : PLAYERS);
      expect(wheel.named, "players named on the wheel").toBe(view.named);
      await shoot(page, info, `wheel-${view.name}`, ".chart");
    });
  });
}

// The final's time is written across the middle of the centre disc, and Chromium does not always say that a
// point on that line is in the disc (see inArc() in support/probes.ts): whether it does depends on where
// on the screen the wheel is. On the suite's screens the wheel sits on a whole pixel. Here the header is made
// a fraction of a pixel higher, as a font with another line height would make it, and the wheel under it
// 12px smaller: the time is 79px long in a disc 93px across, and has to be found there all the same.
for (const draw of ["mid", "early"] as const) {
  test.describe(`lap, ${draw}, the wheel a fraction of a pixel down`, () => {
    test.use({ ...onScreen(SCREENS.lap), draw });

    test("the final's time is found in the centre disc wherever the wheel is on the screen", async ({ page }) => {
      await open(page);
      const before = await page.evaluate(() => window.e2e.drawn().px);
      await page.evaluate(() => { document.querySelector<HTMLElement>(".controls")!.style.paddingBottom = "20.3px"; });
      await expect.poll(() => page.evaluate(() => window.e2e.drawn().px), "the wheel's size under the higher header").toBe(before - 12);
      await settled(page);
      const at = await page.evaluate(() => {
        const top = document.querySelector(".chart")!.getBoundingClientRect().top;
        return { fraction: top % 1 !== 0, time: [...document.querySelectorAll(".chart text.arc-center")].map((t) => t.textContent) };
      });
      expect(at.fraction, "the wheel is a fraction of a pixel down the screen").toBe(true);
      expect(at.time, "the final's time, across the centre").not.toEqual([]);
      const wheel = await page.evaluate(() => window.e2e.wheel());
      expect(wheel.unseen, "what is written on the wheel and cannot be seen").toEqual([]);
      expect(wheel.spilled, "labels longer than the room on their arc, or out of it").toEqual([]);
      expect(wheel.turned, "labels written upside down, or from right to left").toEqual([]);
    });
  });
}
