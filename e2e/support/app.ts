// The suite's `test`: Playwright's own, plus the draw the page is served, a clock that always starts at the
// same moment, the in-page probes, and a failure for anything the page logs as an error.
import { mkdirSync } from "node:fs";
import { test as base, expect, type BrowserContext, type Page, type TestInfo } from "@playwright/test";
import { DRAW_PATH, NOW_MS, served, type Draw } from "./draws";
import { installProbes } from "./probes";

export { expect };
export { DRAW_PATH, type Draw };

/** Where the screenshots go, one folder per engine: uploaded by CI, never compared. */
export const SHOTS = "e2e/.output/screenshots";

/** Start the page's clock at `nowMs` and let it run. Only `Date` is replaced: timers and animation frames
 *  stay the browser's own, because the redraw and scroll checks are about what the browser really does. */
function startClockAt(nowMs: number): void {
  const Real = Date, ahead = nowMs - Real.now();
  window.Date = class extends Real {
    constructor(...given: unknown[]) {
      if (given.length) super(...(given as [number])); else super(Real.now() + ahead);
    }
    static now(): number { return Real.now() + ahead; }
  } as DateConstructor;
}

/** Get a browser context ready for one draw: the probes, the clock, and for a wound-back draw its stand-ins
 *  for the manifest, the snapshot and the live feeds. `null` leaves the page as it is served, on the real
 *  clock (the smoke check, which also runs against production). */
export async function stage(context: BrowserContext, draw: Draw | null): Promise<void> {
  await context.addInitScript(installProbes);
  if (!draw) return;
  await context.addInitScript(startClockAt, NOW_MS);
  const stand = served(draw);
  if (!stand) return;
  await context.route("**/data/index.json", (route) => route.fulfill({ json: stand.index }));
  await context.route("**/data/slams/2026/atp-wimbledon.json", (route) => route.fulfill({ json: stand.snapshot }));
  await context.route("**/api/live*", (route) => route.fulfill({ json: stand.live }));
  await context.route("**/api/pbp*", (route) => route.fulfill({ json: { home: "30", away: "40" } }));
}

/** Everything a page reports as an error: an uncaught exception, or a console error. */
export function errorsOf(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`uncaught: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
  return errors;
}

export const test = base.extend<{ draw: Draw | null }>({
  draw: ["done", { option: true }],
  context: async ({ context, draw }, use) => {
    await stage(context, draw);
    await use(context);
  },
  page: async ({ page }, use) => {
    const errors = errorsOf(page);
    await use(page);
    expect(errors, "the page reported errors").toEqual([]);
  },
});

/** Wait until the wheel on screen is the one drawn for the size its box has now. The app draws it in real
 *  pixels and draws it again 120ms after its box last changed size (app.ts), so until the two agree a redraw
 *  is still on its way. */
export async function settled(page: Page): Promise<void> {
  try {
    await page.waitForFunction(() => {
      const chart = document.querySelector(".chart"), svg = chart?.querySelector<SVGSVGElement>(":scope > svg");
      return !!svg && svg.viewBox.baseVal.width === chart!.clientWidth;
    }, null, { timeout: 15_000 });
  } catch (e) {
    const seen = await page.evaluate(() => {
      const chart = document.querySelector(".chart"), svg = chart?.querySelector<SVGSVGElement>(":scope > svg");
      return svg ? `a wheel drawn ${svg.viewBox.baseVal.width} wide in a box of ${chart!.clientWidth}px` : "no wheel";
    }).catch(() => "no page");
    throw new Error(`the wheel never settled at the size of its box: ${seen} (${(e as Error).message.split("\n")[0]})`);
  }
}

/** Open a draw and wait for its wheel. */
export async function open(page: Page, path: string = DRAW_PATH): Promise<void> {
  await page.goto(path);
  await settled(page);
}

/** An element's place and size on screen, to a tenth of a pixel. Two of these are equal only when it has
 *  neither moved nor been resized. */
export const boxOf = (page: Page, selector: string): Promise<string> =>
  page.locator(selector).first().evaluate((e) => {
    const r = e.getBoundingClientRect();
    return [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10).join(" ");
  });

/** A real press on the middle of an arc, where a finger or the pointer would land. */
export async function pressArc(page: Page, selector: string, nth = 0): Promise<void> {
  const { x, y } = await page.locator(selector).nth(nth).evaluate((arc) => window.e2e.arcMiddle(arc as SVGGeometryElement));
  await page.mouse.click(x, y);
}

/** A click sent straight to an element, wherever it is: for an arc or a row that may be scrolled out of
 *  view, in a test that is about what the page shows next and not about the press. */
export const click = (page: Page, selector: string, nth = 0): Promise<void> =>
  page.locator(selector).nth(nth).dispatchEvent("click");

/** Let the browser lay out and paint what the last action changed. */
export const painted = (page: Page): Promise<void> => page.evaluate(() => window.e2e.frames(2));

/** Save a screenshot under the engine's folder and attach it to the report. */
export async function shoot(page: Page, info: TestInfo, name: string, of: "page" | ".chart" = "page"): Promise<void> {
  const dir = `${SHOTS}/${info.project.name}`;
  mkdirSync(dir, { recursive: true });
  const path = `${dir}/${name}.png`;
  // the page at one image pixel per CSS pixel, so every shot is the size of its screen; the wheel alone at
  // the device's own pixels, where its hairlines and small type can be judged
  if (of === "page") await page.screenshot({ path, scale: "css" });
  else await page.locator(of).screenshot({ path });
  await info.attach(name, { path, contentType: "image/png" });
}
