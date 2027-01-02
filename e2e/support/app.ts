// The suite's `test`: Playwright's own, plus the draw the page is served, a clock that always starts at the
// same moment, the in-page probes, and a failure for anything the page logs as an error.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test as base, expect, type BrowserContext, type Locator, type Page, type Route, type TestInfo } from "@playwright/test";
import { DRAW_PATH, NOW_MS, PLAYERS, SNAPSHOT, served, type Draw, type Staged } from "./draws";
import { installProbes } from "./probes";

export { expect };
export { DRAW_PATH, PLAYERS, type Draw };

/** Where the screenshots go, one folder per engine: uploaded by CI, never compared. */
export const SHOTS = "e2e/.output/screenshots";

/** A folder that holds DejaVuSans.ttf and DejaVuSans-Bold.ttf, for a run that rehearses the CI runner's
 *  WebKit on another machine: `E2E_FONT_DIR=<folder> pnpm e2e --project=webkit`. Or the runner's Chromium,
 *  with Arimo saved under those two names: `E2E_FONT_DIR=<folder> pnpm e2e --project=chromium` (README,
 *  "Fonts"). */
const FONT_DIR = process.env.E2E_FONT_DIR;

/** The font a run's text is in, where the known findings differ by it (README, "Fonts"). On a Mac both
 *  engines draw Apple's. On the Linux CI runner WebKit falls back to DejaVu Sans, which is much wider, and
 *  Chromium to Liberation Sans, whose letters and figures are a little narrower than Apple's. A rehearsal,
 *  which is a run that is given its font as files, is taken for the CI run of its engine. */
export type Font = "apple" | "liberation" | "dejavu";
const asOnCI = process.platform === "linux" || !!FONT_DIR;
export const fontOf = (browserName: string): Font => (!asOnCI ? "apple" : browserName === "webkit" ? "dejavu" : "liberation");

/** Hold a request for the page's data back until a rehearsed font is in; a run without one has nothing to
 *  wait for. For a stand-in that is registered after the fixture's own (in a test's `beforeEach`), which is
 *  asked before `rehearseFont`'s hold and so has to keep it itself. */
export const fontIn = async (route: Route): Promise<void> => {
  if (FONT_DIR) await route.request().frame().waitForFunction(() => (window as unknown as { e2eFont?: boolean }).e2eFont === true);
};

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
  // (registered after every stand-in, so asked first: they and the real files answer once the font is there)
  await context.route("**/data/**", async (route) => {
    await fontIn(route);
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
export async function stage(context: BrowserContext, draw: Staged | null): Promise<() => string[]> {
  await context.addInitScript(installProbes);
  if (!draw) return () => [];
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

export const test = base.extend<{ draw: Staged | null }>({
  draw: ["done", { option: true }],
  context: async ({ context, draw }, use) => {
    const unasked = await stage(context, draw);
    // after the stand-ins: the route that holds the data back for the font is registered last, so asked first
    if (FONT_DIR) await rehearseFont(context, FONT_DIR);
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
    return [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10).join(" "); // (not window.e2e: the smoke check runs this against production too)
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

/** Why a control was not pressed, in words: what answers at its middle in its place. The control is brought
 *  to the middle of the screen first, clear of the header that stays at the top: Playwright leaves it
 *  wherever its last try had scrolled it to. */
const inTheWay = async (control: Locator): Promise<string> => {
  if (!(await control.count())) return `nothing on the page is ${control}`;
  return control.first().evaluate((el) => {
    el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    // (a part of the page that has no class of its own is told by its region)
    const named = (e: Element): string => window.e2e.named(e) + (e instanceof HTMLElement && e.dataset.region ? `[data-region="${e.dataset.region}"]` : "");
    const who = window.e2e.label(el);
    const box = el.getBoundingClientRect(), x = Math.round(box.left + box.width / 2), y = Math.round(box.top + box.height / 2);
    if (!box.width || !box.height) return `${who} is not shown: it has no box`;
    const hit = document.elementFromPoint(x, y);
    if (!hit) return `${who} is off the screen: its middle is at ${x}, ${y}`;
    if (el.contains(hit)) return `${who} answers at its middle (${x}, ${y}), and was not pressed all the same`;
    return `${who} does not take a press at its middle (${x}, ${y}): ${named(hit)} answers there`;
  });
};

/** A real press on a control, wherever it is on the page: a tap or a click, as pressAt. Playwright brings
 *  the control into view first, as a visitor would, and presses only what answers at its middle: while
 *  something else answers there it keeps trying. It is given 15 seconds for that, not the rest of the test,
 *  and a press that never came says what was in the way. */
export async function press(page: Page, control: Locator): Promise<void> {
  try {
    await (touched.has(page) ? control.tap({ timeout: 15_000 }) : control.click({ timeout: 15_000 }));
  } catch (failed) {
    const why = await inTheWay(control).catch(() => `${control} could not be pressed`);
    throw new Error(`${why}\n${failed instanceof Error ? failed.message : failed}`);
  }
}

/** Bring the wheel back for a press on it, and say what is scrolled then, just before the press: a press on
 *  the wheel scrolls nothing, so a test can hold the page to this afterwards (window.e2e.scrolled()). */
const wheelBack = (page: Page): Promise<string> =>
  page.evaluate(async () => { await window.e2e.wheelBack(); return window.e2e.scrolled(); });

/** A real press on the middle of an arc, where a finger or the pointer would land. When the page was
 *  scrolled down to its list the wheel is brought back first, as a visitor would have to. Gives what was
 *  scrolled when the press was made. */
export async function pressArc(page: Page, selector: string, nth = 0): Promise<string> {
  const scrolled = await wheelBack(page);
  const { x, y } = await arcPoint(page, selector, nth);
  await pressAt(page, x, y);
  return scrolled;
}

/** A real press on a corner of the wheel, where its name is written: near the end of the name that is
 *  nearest the corner, since the other end may run over the wheel's rim, where a press is an arc's
 *  (wheel.css). A corner's box reaches over the wheel, so its middle is no place to press it. The place is
 *  the first along the name, from 6px in, that answers for the corner: once a narrow screen has been
 *  scrolled, a desktop WebKit lays the scrollbar of the stage over the screen's edge, and that takes the
 *  presses on its 15px (a phone's scrollbar takes none). Gives what was scrolled when the press was made. */
export async function pressCorner(page: Page, place: "tl" | "tr" | "bl" | "br"): Promise<string> {
  const scrolled = await wheelBack(page);
  const at = await page.evaluate((place) => {
    const box = document.querySelector(`.corner.${place} .corner-name`)!.getBoundingClientRect();
    const y = place[0] === "t" ? box.top + 5 : box.bottom - 5;
    for (let inward = 6; inward <= Math.min(24, box.width - 6); inward += 6) {
      const x = place[1] === "l" ? box.left + inward : box.right - inward;
      if (document.elementFromPoint(x, y)?.closest(`.corner.${place}`)) return { x, y, answers: null };
    }
    const x = place[1] === "l" ? box.left + 6 : box.right - 6;
    const hit = document.elementFromPoint(x, y);
    return { x, y, answers: hit ? window.e2e.named(hit) : "nothing" };
  }, place);
  if (at.answers) throw new Error(`the ${place} corner does not take a press where its name is written (${Math.round(at.x)}, ${Math.round(at.y)}): ${at.answers} answers there`);
  await pressAt(page, at.x, at.y);
  return scrolled;
}

/** A real press on a part of the wheel where nothing is drawn: between the arcs and the corners the
 *  drawing itself answers, and a press there lets go of what is picked (the click handler in src/app.ts).
 *  The place is the one nearest the wheel's upper middle, where it opens for the names of its rounds, of a
 *  grid of points over its box at which nothing but the drawing answers. */
export async function pressBare(page: Page): Promise<void> {
  await wheelBack(page);
  const at = await page.evaluate(() => {
    const svg = document.querySelector(".chart > svg")!, box = svg.getBoundingClientRect(), bare: { x: number; y: number; far: number }[] = [];
    for (let row = 1; row < 24; row++) for (let col = 1; col < 24; col++) {
      const x = box.left + (col / 24) * box.width, y = box.top + (row / 24) * box.height;
      if (document.elementFromPoint(x, y) === svg) bare.push({ x, y, far: Math.abs(col - 12) + row });
    }
    return bare.sort((a, b) => a.far - b.far)[0] ?? null;
  });
  if (!at) throw new Error("the wheel has no part where nothing is drawn: at every point of a grid over its box an arc, a corner or something else answers");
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
