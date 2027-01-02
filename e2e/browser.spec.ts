// The tournament browser (src/render/browser.ts, src/controllers/browser.ts): opened from the draw's title,
// on every screen, shown a manifest that holds a whole season (the `season` draw, support/draws.ts). What
// its header, its page behind it and its focus do on the seed's own manifest is behaviour.spec.ts's.
import type { Page } from "@playwright/test";
import { seasonIndex } from "../src/fixtures/season";
import { tierOf } from "../src/model";
import { boxOf, expect, open, painted, press, settled, test } from "./support/app";
import { ALL_SCREENS, SCREENS, onScreen } from "./support/viewports";

/** The draw the suite opens, and what the season manifest holds round it for the men. */
const TOUR = "ATP", YEAR = 2026, HERE = "/atp/2026/wimbledon";
const MINE = seasonIndex().slams.filter((e) => e.tour === TOUR);
const YEARS = [...new Set(MINE.map((e) => e.year))].sort((a, b) => a - b); // oldest first, as the rail has them
const EVENTS = MINE.filter((e) => e.year === YEAR && tierOf(e) !== "slam");
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const TITLE = '[data-region="header"] [data-action="browse"]';
const browser = (page: Page) => page.locator(".tb");
const checked = (page: Page) => page.locator('.tb-year[aria-checked="true"]');

/** Open the browser with a real press on the draw's title. */
async function browse(page: Page): Promise<void> {
  await press(page, page.locator(TITLE));
  await expect(browser(page), "tournament browsers (.tb) after a press on the draw's title").toHaveCount(1);
}

/** Where the keyboard is: in the browser, and on what. */
const focus = (page: Page): Promise<{ inside: boolean; on: string }> => page.evaluate(() => {
  const el = document.activeElement;
  return { inside: !!el?.closest(".tb"), on: el ? window.e2e.label(el) : "nothing" };
});

/** Where the chosen year stands on the rail, and what the rail shows round it. */
const railNow = (page: Page) => page.evaluate(() => {
  const rail = document.querySelector<HTMLElement>(".tb-rail")!, box = rail.getBoundingClientRect();
  const years = [...rail.querySelectorAll<HTMLElement>(".tb-year")].map((y) => y.getBoundingClientRect());
  const on = rail.querySelector('.tb-year[aria-checked="true"]')!.getBoundingClientRect();
  const end = rail.scrollWidth - rail.clientWidth;
  return {
    // how far the chosen year's middle is right (+) or left (-) of the rail's
    off: Math.round(on.left + on.width / 2 - (box.left + box.width / 2)),
    cut: Math.round(Math.max(box.left - on.left, on.right - box.right, 0)),
    atStart: rail.scrollLeft <= 1, atEnd: rail.scrollLeft >= end - 1,
    // room on the line that holds no year, at either end of it
    empty: Math.round(Math.max(years[0].left - box.left, 0) + Math.max(box.right - years[years.length - 1].right, 0)),
    whole: years.filter((y) => y.left >= box.left - 0.5 && y.right <= box.right + 0.5).length,
    held: Math.floor((box.width + 2) / (years[0].width + 2)), // years of this size the line has room for
    all: years.length, width: Math.round(box.width),
  };
});
/** The rail has one year chosen, it is `year`, and it is in view on a rail full of years: in the middle of
 *  it, or as near the middle as the end of the years allows, with no room left empty (a step is seen to
 *  move there, so it is waited for). */
async function chosen(page: Page, year: number, after: string): Promise<void> {
  await expect(checked(page), `years the rail shows as chosen, after ${after}`).toHaveCount(1);
  await expect(checked(page), `the year the rail shows as chosen, after ${after}`).toHaveAttribute("data-year", String(year));
  await expect.poll(async () => {
    const r = await railNow(page);
    return [
      r.cut && `${r.cut}px of the chosen year are outside the rail`,
      r.empty > 1 && r.all > r.held && `${r.empty}px of the rail hold no year, with ${r.all - r.whole} years out of sight`,
      r.off > 3 && !r.atEnd && `the chosen year is ${r.off}px right of the middle and the rail can still move on`,
      r.off < -3 && !r.atStart && `the chosen year is ${-r.off}px left of the middle and the rail can still move back`,
    ].filter(Boolean).join("; ");
  }, { message: `what is wrong with the place of the chosen year on the rail, after ${after}` }).toBe("");
}

/** Everything that is scrolled behind the browser: the page, the stage and the side column. */
const behind = (page: Page): Promise<string> => page.evaluate(() =>
  [["page", document.scrollingElement!], ["stage", document.querySelector(".stage")!], ["side", document.querySelector(".side")!]]
    .map(([name, el]) => `${name} ${Math.round((el as Element).scrollTop)}`).join(", "));

for (const screen of ALL_SCREENS) {
  test.describe(`${screen}, season`, () => {
    test.use({ ...onScreen(SCREENS[screen]), draw: "season" });
    test.beforeEach(async ({ page }) => { await open(page); });

    test("it opens on the season of the draw on screen, keeps the keyboard in, and gives it back", async ({ page }) => {
      await browse(page);
      const dialog = browser(page);
      await expect(dialog, "the browser is a dialog").toHaveAttribute("role", "dialog");
      await expect(dialog, "the browser is modal").toHaveAttribute("aria-modal", "true");
      await expect(dialog, "the browser's name").toHaveAttribute("aria-label", "Tournaments");
      await expect(page.locator("#app"), "the page behind the open browser can't be pressed or read (inert)").toHaveAttribute("inert", "");
      await expect(page.locator(TITLE), "the draw's title says the browser is open").toHaveAttribute("aria-expanded", "true");
      // the season view, at the year of the draw on screen, which is in view on the rail
      await expect(page.locator('[data-tb="view"][aria-pressed="true"]'), "the view the browser opens with").toHaveAttribute("data-view", "season");
      await expect(page.locator('[data-tb="tour"][aria-pressed="true"]'), "the tour the browser opens with").toHaveAttribute("data-tour", TOUR);
      await chosen(page, YEAR, "opening the browser");
      expect(await page.locator(".tb-year").evaluateAll((years) => years.map((y) => Number((y as HTMLElement).dataset.year))),
        "the years on the rail: every year the tour has a draw for, oldest first").toEqual(YEARS);
      // the keyboard is on the draw on screen, and that draw is in sight
      const here = page.locator('.tb [aria-current="page"]');
      await expect(here, "links marked as the draw on screen (aria-current), in the season of that draw").toHaveCount(1);
      await expect(here, "the link marked as the draw on screen").toHaveAttribute("href", HERE);
      await expect(here, "keyboard focus on the draw on screen, after opening the browser").toBeFocused();
      await expect(here, "the draw on screen is in sight in the open browser").toBeInViewport({ ratio: 0.9 });

      // Tab, and Shift+Tab, go round inside the dialog: with the tiers cut down to the 1000s, so that the
      // round is short, every stop is gone through and two more, each way.
      await press(page, page.locator('[data-tb="tier"][data-tier="1000"]'));
      await expect(page.locator('[data-tb="tier"][data-tier="1000"]'), "the 1000 chip is taken").toHaveAttribute("aria-pressed", "true");
      const stops = await page.locator('.tb a[href], .tb button:not([disabled]):not([tabindex="-1"])').count();
      expect(stops, "places the Tab key can stop in the browser").toBeGreaterThan(10);
      for (const key of ["Tab", "Shift+Tab"]) {
        const visited = new Set<string>();
        for (let i = 0; i < stops + 2; i++) {
          await page.keyboard.press(key);
          const at = await focus(page);
          expect(at.inside, `keyboard focus is in the browser after ${i + 1} presses of ${key} (it is on ${at.on})`).toBe(true);
          visited.add(at.on);
        }
        // (which of them an engine stops at is its own: a WebKit may pass the links by)
        expect(visited.size, `different places ${key} stopped at in the browser, in ${stops + 2} presses`).toBeGreaterThan(3);
      }

      // Escape puts it away and gives the keyboard back to the title; so does the cross
      await page.keyboard.press("Escape");
      await expect(dialog, "tournament browsers (.tb) after Escape").toHaveCount(0);
      await expect(page.locator(".tb-scrim"), "the browser's scrim after Escape").toHaveCount(0);
      await expect(page.locator(TITLE), "keyboard focus on the draw's title, after Escape on the browser").toBeFocused();
      await expect(page.locator(TITLE), "the draw's title says the browser is closed").toHaveAttribute("aria-expanded", "false");
      expect(await page.locator("#app").getAttribute("inert"), "the page is no longer inert, after Escape on the browser").toBeNull();
      await browse(page);
      await expect(page.locator('[data-tb="tier"][data-tier="all"]'), "a browser opened again shows every tier").toHaveAttribute("aria-pressed", "true");
      await press(page, page.locator(".tb-close"));
      await expect(dialog, "tournament browsers (.tb) after a press on its cross").toHaveCount(0);
      await expect(page.locator(TITLE), "keyboard focus on the draw's title, after a press on the browser's cross").toBeFocused();
      expect(new URL(page.url()).pathname, "the page's address after opening and closing the browser: the draw it was on").toBe(HERE);
    });

    test("the year rail steps through the seasons, and the chips pick a tier", async ({ page }) => {
      await browse(page);
      const rows = page.locator("a.tb-ev"), back = page.locator('.tb-step[aria-label="Previous year"]'), on = page.locator('.tb-step[aria-label="Next year"]');
      // the season on show: every other tournament of the year, under its months, in the order of the calendar
      await expect(rows, `tournaments listed for ${YEAR} beside the Grand Slams`).toHaveCount(EVENTS.length);
      const months = await page.locator(".tb-month h3").allInnerTexts();
      expect(months.length, "months the season is listed under").toBeGreaterThan(8);
      expect(months.map((m) => MONTHS.indexOf(m)), "the months of the season, in the order of the calendar").toEqual(months.map((m) => MONTHS.indexOf(m)).sort((a, b) => a - b));
      expect(new Set(months).size, "each month heads the season once").toBe(months.length);
      await expect(page.locator(".tb-slams > li"), "the four Grand Slams of the season").toHaveCount(4);
      await expect(on, `"Next year" in the latest year, ${YEAR}: nothing to step to`).toBeDisabled();
      // The rail is full of years: as many as its line holds, with the latest, the one chosen, against its
      // end and whole. On the wide panel that is a dozen seasons one press away.
      const rail = await railNow(page);
      // (the chosen year is set larger than the rest, and in a wide font takes the room of one more)
      expect(rail.whole, `years whole in sight on a rail ${rail.width}px wide that has room for ${rail.held} of ${rail.all}`).toBeGreaterThanOrEqual(Math.min(rail.held, rail.all) - 1);
      expect(rail.atEnd, `the rail is at its end with the latest year, ${YEAR}, chosen`).toBe(true);
      expect(rail.empty, "pixels of the rail that hold no year, with the latest year chosen").toBeLessThanOrEqual(1);
      if (SCREENS[screen].width >= 752) expect(rail.whole, "years whole in sight on the rail of the wide panel").toBeGreaterThanOrEqual(12);

      // the chips: one tier alone, and all of them again
      for (const tier of ["1000", "500", "250"] as const) {
        const held = EVENTS.filter((e) => tierOf(e) === tier).length;
        await press(page, page.locator(`[data-tb="tier"][data-tier="${tier}"]`));
        await expect(page.locator('[data-tb="tier"][aria-pressed="true"]'), `the chip taken after a press on ${tier}`).toHaveAttribute("data-tier", tier);
        await expect(rows, `tournaments listed with the ${tier} chip taken`).toHaveCount(held);
        expect(new Set(await page.locator("a.tb-ev .tb-tier").allInnerTexts()), `the tiers of the tournaments listed with the ${tier} chip taken`).toEqual(new Set([tier]));
      }
      await press(page, page.locator('[data-tb="tier"][data-tier="all"]'));
      await expect(rows, "tournaments listed with the All chip taken again").toHaveCount(EVENTS.length);

      // a step back, with a real press: the year before, whose manifest holds Grand Slams alone
      await press(page, back);
      await chosen(page, YEAR - 1, "a press on Previous year");
      await expect(page.locator(".tb-slams"), "the Grand Slams shown after a press on Previous year").toHaveAttribute("aria-label", `Grand Slams, ${YEAR - 1}`);
      await expect(rows, `tournaments listed for ${YEAR - 1}, which has Grand Slams alone`).toHaveCount(0);
      await expect(page.locator(".tb-none"), "what the list says of a year with no other tournaments").toHaveText(`No other tournaments for ${YEAR - 1} yet.`);
      await expect(page.locator('.tb [aria-current="page"]'), "links marked as the draw on screen, in another season").toHaveCount(0);
      expect((await focus(page)).inside, "keyboard focus is in the browser after a press on Previous year").toBe(true);
      // and with the keyboard: the step is the same control in every year, and keeps the focus
      await back.focus();
      await page.keyboard.press("Enter");
      await chosen(page, YEAR - 2, "Enter on Previous year");
      await expect(back, "keyboard focus on Previous year, after Enter on it").toBeFocused();
      await on.focus();
      await page.keyboard.press("Enter");
      await chosen(page, YEAR - 1, "Enter on Next year");
      await expect(on, "keyboard focus on Next year, after Enter on it").toBeFocused();

      // the rail is one stop for the keyboard, and its keys move the choice: the arrows a year, Home to the
      // oldest and End to the latest. The chosen year keeps the focus.
      await checked(page).focus();
      for (const [key, year] of [["ArrowLeft", YEAR - 2], ["ArrowRight", YEAR - 1], ["Home", YEARS[0]], ["ArrowLeft", YEARS[0]], ["ArrowRight", YEARS[1]], ["End", YEAR], ["ArrowRight", YEAR]] as const) {
        await page.keyboard.press(key);
        await chosen(page, year, `${key} on the rail`);
        await expect(checked(page), `keyboard focus on the chosen year, after ${key} on the rail`).toBeFocused();
        await expect(page.locator(".tb-slams"), `the Grand Slams shown after ${key} on the rail`).toHaveAttribute("aria-label", `Grand Slams, ${year}`);
        // a step that has nowhere to go can't be pressed: Previous at the oldest year, Next at the latest
        await expect(back, `"Previous year" after ${key} on the rail, at ${year}`).toBeEnabled({ enabled: year !== YEARS[0] });
        await expect(on, `"Next year" after ${key} on the rail, at ${year}`).toBeEnabled({ enabled: year !== YEAR });
      }
      await expect(page.locator('.tb-year[tabindex="0"]'), "years of the rail the Tab key stops at").toHaveCount(1);
      await expect(rows, `tournaments listed for ${YEAR}, back at the latest year`).toHaveCount(EVENTS.length);
      await expect(browser(page), "the browser is still open after the rail's keys").toHaveCount(1);
    });

    test("the Grand Slam champions lead to their draws, and every draw is a real link", async ({ page }) => {
      await browse(page);
      const links = () => page.locator('.tb a[data-tb="draw"]').evaluateAll((all) => all.map((a) => {
        const { tour, year, slam } = (a as HTMLElement).dataset;
        return { href: a.getAttribute("href"), leads: `/${tour!.toLowerCase()}/${year}/${slam}` };
      }));
      // the season: four Grand Slams and every other tournament, each a link to its own draw
      const season = await links();
      expect(season.length, "draws the season view links to").toBe(4 + EVENTS.length);
      expect(season.filter((l) => l.href !== l.leads), "links of the season view whose address is not their draw's").toEqual([]);

      await press(page, page.locator('[data-tb="view"][data-view="champions"]'));
      await expect(page.locator("table.tb-board"), "the board of champions, after a press on its view").toBeVisible();
      await expect(page.locator(".tb-rail"), "year rails in the champions view").toHaveCount(0);
      // a year to a row, newest first; a column to each Grand Slam
      expect((await page.locator(".tb-board tbody th").allInnerTexts()).map(Number), "the years of the board: every year with a draw, newest first").toEqual([...YEARS].reverse());
      expect(await page.locator(".tb-board thead th").count(), "columns of the board: the year and the four Grand Slams").toBe(5);
      const board = await links();
      expect(board.length, "draws the board links to: every Grand Slam the tour has").toBe(MINE.filter((e) => tierOf(e) === "slam").length);
      expect(board.filter((l) => l.href !== l.leads), "links of the board whose address is not their draw's").toEqual([]);
      // the champion by family name where the manifest names one, the draw on screen marked, and a Grand
      // Slam that was not played (Wimbledon 2020) a dash that is no link
      const cell = (year: number, slam: string) => page.locator(`a.tb-cell[data-year="${year}"][data-slam="${slam}"]`);
      await expect(cell(YEAR, "wimbledon").locator(".nm-full"), `the champion of Wimbledon ${YEAR} on the board`).toHaveText("Sinner");
      await expect(page.locator('.tb [aria-current="page"]'), "cells marked as the draw on screen").toHaveCount(1);
      await expect(cell(YEAR, "wimbledon"), `the cell of the draw on screen, Wimbledon ${YEAR}`).toHaveAttribute("aria-current", "page");
      await expect(cell(2019, "wimbledon"), "a Grand Slam whose champion the manifest does not name").toHaveText("View");
      await expect(cell(2020, "wimbledon"), "links to Wimbledon 2020, which was not played").toHaveCount(0);
      await expect(page.locator(".tb-board .tb-gap"), "dashes on the board: the one Grand Slam with no draw").toHaveCount(1);
      await expect(page.locator(".tb-board .tb-gap"), "what the dash says to a screen reader").toHaveAttribute("aria-label", "No draw");
      // the heads stay while the years scroll under them
      const headAt = () => page.locator(".tb-board thead th").first().evaluate((th) => Math.round(th.getBoundingClientRect().top));
      const before = await headAt();
      await page.locator(".tb-body").evaluate((body) => { body.scrollTop = body.scrollHeight; });
      await painted(page);
      expect(await headAt(), "where the board's head is with the board scrolled to its end: where it was").toBe(before);

      // a press on another year's Grand Slam goes there: the browser closes, the address and the title
      // name the draw, and the keyboard is back on the title
      const to = cell(2019, "wimbledon");
      await to.scrollIntoViewIfNeeded();
      await press(page, to);
      await expect(browser(page), "tournament browsers (.tb) after a press on Wimbledon 2019").toHaveCount(0);
      await expect(page, "the page's address after a press on Wimbledon 2019").toHaveURL(/\/atp\/2019\/wimbledon$/);
      await expect(page, "the page's title after a press on Wimbledon 2019").toHaveTitle(/^Wimbledon 2019 /);
      await expect(page.locator(`${TITLE} .nm-full`), "the draw's title in the header after a press on Wimbledon 2019").toHaveText("Wimbledon 2019");
      await settled(page);
      await expect(page.locator(TITLE), "keyboard focus on the draw's title, after a press on Wimbledon 2019").toBeFocused();
      // and the browser opened there is on that season, with that draw marked
      await browse(page);
      await chosen(page, 2019, "opening the browser on Wimbledon 2019");
      await expect(page.locator('.tb [aria-current="page"]'), "the link marked as the draw on screen, on Wimbledon 2019").toHaveAttribute("href", "/atp/2019/wimbledon");
      // the other tour, from inside: its own season, and nothing marked (the draw on screen is the men's)
      await press(page, page.locator('[data-tb="tour"][data-tour="WTA"]'));
      await expect(page.locator('[data-tb="tour"][aria-pressed="true"]'), "the tour taken after a press on WTA").toHaveAttribute("data-tour", "WTA");
      await expect(page.locator('.tb a[data-tb="draw"]').first(), "the first draw listed for the women").toHaveAttribute("href", /^\/wta\//);
      await expect(page.locator('.tb [aria-current="page"]'), "links marked as the draw on screen, while browsing the other tour").toHaveCount(0);
      expect(new URL(page.url()).pathname, "the page's address while browsing the other tour: unchanged").toBe("/atp/2019/wimbledon");
    });

    test("nothing in it is cut, too small or wider than its box, and the page behind stays put", async ({ page, browserName }) => {
      const touch = SCREENS[screen].touch;
      // something scrolled behind it to begin with, where the page scrolls at all
      await page.evaluate(() => { for (const el of [document.querySelector(".stage")!, document.querySelector(".side")!]) el.scrollTop = 60; });
      await painted(page);
      const wheelBox = await boxOf(page, ".chart");
      await press(page, page.locator(TITLE));
      await expect(browser(page), "tournament browsers (.tb) after a press on the draw's title").toHaveCount(1);
      const rest = await behind(page);
      expect(await boxOf(page, ".chart"), "the wheel's box behind the open browser: where it was, the size it was").toBe(wheelBox);

      /** One view of the browser, swept: text, names, widths, and the size of everything that is pressed. */
      const sweep = async (state: string): Promise<void> => {
        await painted(page);
        const found = await page.evaluate(() => {
          const tb = document.querySelector<HTMLElement>(".tb")!, body = tb.querySelector<HTMLElement>(".tb-body")!;
          const least = matchMedia("(pointer: coarse)").matches ? 44 : 24;
          const small = [...tb.querySelectorAll<HTMLElement>("a[href], button")].flatMap((e) => {
            const r = e.getBoundingClientRect();
            return r.width < least || r.height < least ? [`${window.e2e.label(e)} ${Math.round(r.width)}x${Math.round(r.height)}`] : [];
          });
          const box = tb.getBoundingClientRect();
          return {
            cut: window.e2e.cutText(tb), names: window.e2e.names(tb), small, least,
            sideways: body.scrollWidth - body.clientWidth,
            off: box.left < -0.5 || box.top < -0.5 || box.right > innerWidth + 0.5 || box.bottom > innerHeight + 0.5
              ? `the browser's box is ${Math.round(box.left)}, ${Math.round(box.top)} to ${Math.round(box.right)}, ${Math.round(box.bottom)} on a screen of ${innerWidth}x${innerHeight}` : "",
          };
        });
        expect.soft(found.cut, `text that is cut or runs out of its box in the browser, ${state}`).toEqual([]);
        expect.soft(found.names.problems, `names in the browser that show no form whole, or two, or run into what is beside them, ${state}`).toEqual([]);
        expect.soft(found.names.boxes, `name boxes in the browser (.fit), ${state}`).toBeGreaterThan(3);
        expect.soft(found.small, `controls of the browser under ${found.least}px, ${state}`).toEqual([]);
        expect.soft(found.sideways, `pixels the browser's list is wider than its box, ${state}`).toBeLessThanOrEqual(0);
        expect.soft(found.off, `the browser is on the screen, ${state}`).toBe("");
      };
      await sweep("the season view");
      await page.locator(".tb-body").evaluate((body) => { body.scrollTop = body.scrollHeight; });
      await sweep("the season view, scrolled to its end");
      await press(page, page.locator('[data-tb="tour"][data-tour="WTA"]'));
      await expect(page.locator('.tb a[data-tb="draw"]').first(), "the first draw listed for the women").toHaveAttribute("href", /^\/wta\//);
      await sweep("the season view of the other tour");
      await press(page, page.locator('[data-tb="view"][data-view="champions"]'));
      await expect(page.locator("table.tb-board"), "the board of champions, after a press on its view").toBeVisible();
      await sweep("the board of champions");
      await page.locator(".tb-body").evaluate((body) => { body.scrollTop = body.scrollHeight; });
      await sweep("the board of champions, scrolled to its end");
      await press(page, page.locator('[data-tb="view"][data-view="season"]'));
      await expect(page.locator(".tb-slams"), "the season view, after a press on its view").toBeVisible();

      // The page behind does not scroll. A wheel or a finger that moves over the scrim, or over a part of
      // the browser that does not scroll itself, is stopped (the event is cancelled); over the list it is
      // the list's own.
      const stopped = await page.evaluate(() => {
        const cancelled = (on: Element, type: "wheel" | "touchmove"): boolean =>
          !on.dispatchEvent(type === "wheel" ? new WheelEvent("wheel", { deltaY: 300, bubbles: true, cancelable: true }) : new Event("touchmove", { bubbles: true, cancelable: true }));
        const all = (on: string): string => (["wheel", "touchmove"] as const).map((type) => `${type} ${cancelled(document.querySelector(on)!, type) ? "stopped" : "let through"}`).join(", ");
        const body = document.querySelector(".tb-body")!;
        return { scrim: all(".tb-scrim"), head: all(".tb-head"), list: all(".tb-body"), scrolls: body.scrollHeight > body.clientHeight };
      });
      expect(stopped.scrim, "a wheel and a finger moved over the browser's scrim").toBe("wheel stopped, touchmove stopped");
      expect(stopped.head, "a wheel and a finger moved over the browser's head").toBe("wheel stopped, touchmove stopped");
      expect(stopped.scrolls, "the season's list is longer than its box").toBe(true);
      expect(stopped.list, "a wheel and a finger moved over the browser's list, which scrolls").toBe("wheel let through, touchmove let through");
      // and with a real wheel, where the engine has one to turn (a mobile WebKit has none): over the head
      // of the browser, and over the scrim where the page shows beside it
      if (!(browserName === "webkit" && touch)) {
        const at = await page.evaluate(() => {
          const head = document.querySelector(".tb-head")!.getBoundingClientRect();
          const points = [{ x: Math.round(head.left + head.width / 2), y: Math.round(head.top + head.height / 2), over: "the browser's head" }];
          // beside the browser, from the far corner in: the side column or the wheel is behind the scrim there
          scan: for (let y = innerHeight - 24; y > 0; y -= 24) for (let x = innerWidth - 24; x > 0; x -= 24) {
            if (!document.elementFromPoint(x, y)?.matches(".tb-scrim")) continue;
            points.push({ x, y, over: "the scrim, where the page shows beside the browser" });
            break scan;
          }
          return points;
        });
        expect(at.length, "places a wheel is turned over: the browser's head, and the scrim where the page shows beside it").toBe(SCREENS[screen].width > 560 ? 2 : 1);
        for (const { x, y, over } of at) {
          await page.mouse.move(x, y);
          await page.mouse.wheel(0, 400);
          await page.waitForTimeout(200);
          await painted(page);
          expect(await behind(page), `what is scrolled behind the browser after a wheel turned over ${over}`).toBe(rest);
        }
        await expect(browser(page), "the browser is still open after the wheel").toHaveCount(1);
      }
      expect(await behind(page), "what is scrolled behind the browser, at the end").toBe(rest);
    });
  });
}
