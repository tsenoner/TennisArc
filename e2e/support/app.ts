// The suite's `test`: Playwright's own, plus the draw the page is served, a clock that always starts at the
// same moment, the in-page probes, and a failure for anything the page logs as an error.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test as base, expect, type BrowserContext, type Locator, type Page, type TestInfo } from "@playwright/test";
import { DRAW_PATH, NOW_MS, PLAYERS, SNAPSHOT, served, type Draw } from "./draws";
import { installProbes } from "./probes";

export { expect };
export { DRAW_PATH, PLAYERS, type Draw };

/** Where the screenshots go, one folder per engine: uploaded by CI, never compared. */
export const SHOTS = "e2e/.output/screenshots";

/** A folder that holds DejaVuSans.ttf and DejaVuSans-Bold.ttf, for a run that rehearses the CI runner's
 *  WebKit on another machine: `E2E_FONT_DIR=<folder> pnpm e2e --project=webkit` (README, "Fonts"). */
const FONT_DIR = process.env.E2E_FONT_DIR;

/** Whether this run's text is in a wide font: on the Linux CI runner WebKit falls back to DejaVu Sans, much
 *  wider than Apple's font or Chromium's fallback (README, "Fonts"), and a rehearsal of that run has the
 *  same font. A finding that is there in such a font alone is excused there alone. */
export const wideFont = (browserName: string): boolean => (process.platform === "linux" || !!FONT_DIR) && browserName === "webkit";

/** Write the whole page in DejaVu Sans, the wheel's own text too, and hold the page's data back until the
 *  font is in: the app measures text when it draws, so nothing may be drawn in the machine's font first. */
async function rehearseFont(context: BrowserContext, dir: string): Promise<void> {
  await context.route("**/__e2e-font/*", (route) => route.fulfill({
    body: readFileSync(join(dir, new URL(route.request().url()).pathname.split("/").pop()!)), contentType: "font/ttf",
  }));
  await context.addInitScript(() => {
    if (!/^https?:/.test(location.href)) return; // the empty page a tab starts as
    const style = document.createElement("style");
    style.textContent = '@font-face{font-family:"E2E";src:url(/__e2e-font/DejaVuSans.ttf);font-weight:100 500}' +
      '@font-face{font-family:"E2E";src:url(/__e2e-font/DejaVuSans-Bold.ttf);font-weight:600 900}' +
      'html,body,svg,svg text{font-family:"E2E"!important}';
    const put = (): boolean => {
      if (!document.head) return false;
      document.head.append(style);
      void Promise.all([document.fonts.load('400 14px "E2E"'), document.fonts.load('700 14px "E2E"')])
        .then(() => { (window as unknown as { e2eFont: boolean }).e2eFont = true; });
      return true;
    };
    if (!put()) new MutationObserver((_, seen) => { if (put()) seen.disconnect(); }).observe(document, { childList: true, subtree: true });
  });
  // registered last, so asked first: the stand-ins and the real files answer once the font is there
  await context.route("**/data/**", async (route) => {
    await route.request().frame().waitForFunction(() => (window as unknown as { e2eFont?: boolean }).e2eFont === true);
    await route.fallback();
  });
}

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

/** Get a browser context ready for one draw: the probes, the clock, a manifest that ends at the draw, and
 *  for a wound-back draw its stand-ins for the snapshot and the live feeds. `null` leaves the page as it is
 *  served, on the real clock (the smoke check, which also runs against production). Returns a way to ask,
 *  after the test, which stand-ins the page never asked for: one of those means the page read the real file
 *  instead, and the test saw another draw than the one it names. */
export async function stage(context: BrowserContext, draw: Draw | null): Promise<() => string[]> {
  await context.addInitScript(installProbes);
  if (!draw) {
    if (FONT_DIR) await rehearseFont(context, FONT_DIR);
    return () => [];
  }
  await context.addInitScript(startClockAt, NOW_MS);
  const stand = served(draw);
  const due: string[] = [], asked = new Set<string>();
  const standIn = async (what: string, url: string, json: unknown): Promise<void> => {
    due.push(what);
    await context.route(url, (route) => { asked.add(what); return route.fulfill({ json }); });
  };
  await standIn("the manifest", "**/data/index.json", stand.index);
  if (stand.snapshot) await standIn("the draw", `**/data/${SNAPSHOT}`, stand.snapshot);
  if (stand.live) {
    await standIn("the live scores", "**/api/live*", stand.live);
    // the current game is asked for only while a match in play is on the card
    await context.route("**/api/pbp*", (route) => route.fulfill({ json: { home: "30", away: "40" } }));
  }
  if (FONT_DIR) await rehearseFont(context, FONT_DIR);
  return () => due.filter((what) => !asked.has(what));
}

/** Everything a page reports as an error: an uncaught exception, or a console error. */
export function errorsOf(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`uncaught: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
  return errors;
}

/** The pages that are on a touch screen: there a real press is a finger's. */
const touched = new WeakSet<Page>();

export const test = base.extend<{ draw: Draw | null }>({
  draw: ["done", { option: true }],
  context: async ({ context, draw }, use) => {
    const unasked = await stage(context, draw);
    await use(context);
    expect(unasked(), "stand-ins the page never asked for").toEqual([]);
  },
  page: async ({ page, hasTouch }, use) => {
    if (hasTouch) touched.add(page);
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

/** The middle of an arc on screen. */
export const arcPoint = (page: Page, selector: string, nth = 0): Promise<{ x: number; y: number }> =>
  page.locator(selector).nth(nth).evaluate((arc) => window.e2e.arcMiddle(arc as SVGGeometryElement));

/** The first of these that is on screen. The header holds its draw picker twice, as a bar and as a menu,
 *  and shows one of them (header.css): a selector alone finds both. */
export const firstShown = (page: Page, selector: string): Locator => page.locator(selector).locator("visible=true").first();

/** A real press at a point of the screen: the tap of a finger on a touch screen, a click of the mouse on any
 *  other. The app tells the two apart (controllers/hover.ts, controllers/search.ts), and a touch screen
 *  pressed with a mouse would only ever show what a mouse gets. */
export async function pressAt(page: Page, x: number, y: number): Promise<void> {
  if (touched.has(page)) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
}

/** A real press on a control, wherever it is on the page: a tap or a click, as pressAt. Playwright brings
 *  the control into view first, as a visitor would, and presses only what answers at its middle. */
export const press = (page: Page, control: Locator): Promise<void> => (touched.has(page) ? control.tap() : control.click());

/** A real press on the middle of an arc, where a finger or the pointer would land. When the page was
 *  scrolled down to its list the wheel is brought back first, as a visitor would have to. */
export async function pressArc(page: Page, selector: string, nth = 0): Promise<void> {
  await page.evaluate(() => window.e2e.wheelBack());
  const { x, y } = await arcPoint(page, selector, nth);
  await pressAt(page, x, y);
}

/** A real press on a corner of the wheel, where its name is written: near the end of the name that is
 *  nearest the corner, since the other end may run over the wheel's rim, where a press is an arc's
 *  (wheel.css). A corner's box reaches over the wheel, so its middle is no place to press it. The place is
 *  the first along the name, from 6px in, that answers for the corner: once a narrow screen has been
 *  scrolled, a desktop WebKit lays the scrollbar of the stage over the screen's edge, and that takes the
 *  presses on its 15px (a phone's scrollbar takes none). */
export async function pressCorner(page: Page, place: "tl" | "tr" | "bl" | "br"): Promise<void> {
  await page.evaluate(() => window.e2e.wheelBack());
  const at = await page.evaluate((place) => {
    const box = document.querySelector(`.corner.${place} .corner-name`)!.getBoundingClientRect();
    const y = place[0] === "t" ? box.top + 5 : box.bottom - 5;
    const said = (hit: Element | null): string => (hit ? `${hit.tagName.toLowerCase()}.${hit.getAttribute("class")}` : "nothing");
    for (let inward = 6; inward <= Math.min(24, box.width - 6); inward += 6) {
      const x = place[1] === "l" ? box.left + inward : box.right - inward;
      if (document.elementFromPoint(x, y)?.closest(`.corner.${place}`)) return { x, y, answers: null };
    }
    const x = place[1] === "l" ? box.left + 6 : box.right - 6;
    return { x, y, answers: said(document.elementFromPoint(x, y)) };
  }, place);
  if (at.answers) throw new Error(`the ${place} corner does not take a press where its name is written (${Math.round(at.x)}, ${Math.round(at.y)}): ${at.answers} answers there`);
  await pressAt(page, at.x, at.y);
}

/** A click sent straight to an element, wherever it is: for an arc or a row that may be scrolled out of
 *  view, in a test that is about what the page shows next and not about the press. */
export const click = (page: Page, selector: string, nth = 0): Promise<void> =>
  page.locator(selector).nth(nth).dispatchEvent("click");

/** Let the browser lay out and paint what the last action changed. */
export const painted = (page: Page): Promise<void> => page.evaluate(() => window.e2e.frames(2));

/** Save a screenshot under the engine's folder and attach it to the report. */
export async function shoot(page: Page, info: TestInfo, name: string, of: "page" | ".chart" = "page"): Promise<void> {
  const path = `${SHOTS}/${info.project.name}/${name}.png`; // Playwright makes the folder
  // the page at one image pixel per CSS pixel, so every shot is the size of its screen; the wheel alone at
  // the device's own pixels, where its hairlines and small type can be judged
  if (of === "page") await page.screenshot({ path, scale: "css" });
  else await page.locator(of).screenshot({ path });
  await info.attach(name, { path, contentType: "image/png" });
}
