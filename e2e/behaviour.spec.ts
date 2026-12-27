// How the page behaves under a finger, a pointer and a keyboard, on every screen, with a finished draw and
// with one in play.
import type { Locator } from "@playwright/test";
import { boxOf, click, expect, open, painted, pressArc, settled, test } from "./support/app";
import { ALL_SCREENS, SCREENS, onScreen } from "./support/viewports";

/** A finding on the app as it is, left for a fix of its own (e2e/README.md, "Known findings"). In the
 *  header's bar the two year steps are 30px wide (header.css): enough under a pointer, which needs 24px,
 *  and too narrow under a finger, which needs 44px. The bar shows from 900px up, and the one touch screen
 *  that wide is the tablet held sideways: there the steps are found in every state of the page. */
const KNOWN_SMALL = /^button\.ctrl\.icon-btn "(Previous|Next) year" 30x44$/;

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

        // zoomed in, the corners hold the ways out: the same must hold for them
        await click(page, ".corner.tr");
        await expect(page.locator(".chart nav")).toHaveCount(1);
        const zoomed = await page.evaluate(() => window.e2e.arcs());
        expect(zoomed.probed, "arcs of the zoomed section with their middle on screen").toBe(zoomed.arcs);
        expect(zoomed.arcs).toBeGreaterThan(0);
        expect(zoomed.missed, "zoomed: arcs with something else over their middle").toEqual([]);
        expect(zoomed.cornered, "zoomed: points on an arc that a corner would take the press for").toBe(0);
      });

      test("the wheel never moves or resizes when a match is selected or the draw is zoomed", async ({ page }) => {
        const before = await boxOf(page, ".chart");
        // Whatever scrolls down may not scroll sideways too: the page, the stage under the wheel, and the
        // side column, which is the one that scrolls where it sits beside the wheel (stage.css).
        const sideways = () => page.evaluate(() => {
          const wider = (e: Element): number => e.scrollWidth - e.clientWidth;
          const by: [string, number][] = [
            ["the page", document.documentElement.scrollWidth - innerWidth],
            ["the stage", wider(document.querySelector(".stage")!)],
            ["the side column", wider(document.querySelector(".side")!)],
          ];
          return by.filter(([, px]) => px > 0).map(([what, px]) => `${what}, by ${px}px`);
        });

        await pressArc(page, 'path.arc[data-id="r.0.0"]');
        await expect(page.locator(".match-card")).toHaveCount(1);
        await painted(page);
        expect(await boxOf(page, ".chart"), "the wheel, with a match selected").toBe(before);
        // the card has a place of its own: beside the wheel or below it
        const clear = await page.evaluate(() => {
          const card = document.querySelector(".match-card")!.getBoundingClientRect();
          const wheel = document.querySelector(".chart")!.getBoundingClientRect();
          return card.top >= wheel.bottom - 1 || card.left >= wheel.right - 1;
        });
        expect(clear, "the match card is clear of the wheel").toBe(true);
        expect(await sideways(), "what can be scrolled sideways, with a match selected").toEqual([]);

        if (draw === "mid") {
          // a match in play: its card is written to in place as the points arrive
          await pressArc(page, "path.arc.live");
          await expect(page.locator(".match-card .mc-live")).toHaveCount(1);
          await expect(page.locator('.mc-pts[data-side="p1"]')).toHaveText(/\d/);
          await painted(page);
          expect(await boxOf(page, ".chart"), "the wheel, with a live match selected").toBe(before);
        }

        await page.keyboard.press("Escape");
        await expect(page.locator(".match-card")).toHaveCount(0);
        await painted(page);
        expect(await boxOf(page, ".chart"), "the wheel, with the card closed again").toBe(before);

        // a real press where a corner's name is written
        const name = (await page.locator(".corner.tr .corner-name").boundingBox())!;
        await page.mouse.click(name.x + name.width - 6, name.y + 5);
        await expect(page.locator(".chart nav")).toHaveCount(1);
        await settled(page);
        expect(await boxOf(page, ".chart"), "the wheel, zoomed in").toBe(before);
        expect(await sideways(), "what can be scrolled sideways, zoomed in").toEqual([]);
      });

      test("every control is big enough to press", async ({ page }) => {
        // where the known finding is (README): each excuse has to be found, or it has outlived its fault
        const known = screen === "tabland" ? [KNOWN_SMALL] : [];
        /** Measure every control on screen. `of` are the ones this state of the page is here for: they
         *  have to be among those measured, or the state was never looked at. */
        const check = async (state: string, of: string) => {
          const found = await page.evaluate((of) => window.e2e.targets(of), of);
          // the screen is judged as what it is: 44px each way under a finger, 24px under a pointer
          expect(found.coarse, "the page takes the screen for a touch screen").toBe(SCREENS[screen].touch);
          expect(found.checked, `controls on screen, ${state}`).toBeGreaterThan(5);
          expect.soft(found.among, `controls measured of the kind this state is about (${of}), ${state}`).toBeGreaterThan(0);
          expect.soft(found.small.filter((control) => !known.some((k) => k.test(control))), `controls under ${found.least}px, ${state}`).toEqual([]);
          expect.soft(known.filter((k) => !found.small.some((control) => k.test(control))).map(String),
            `excuses for nothing, ${state}: take them away`).toEqual([]);
        };
        // A control is measured where it shows, so the page is taken through every state that shows some:
        // one page, opened once.
        await check("as opened", '[data-region="header"] :is(a, button)');

        // the draw picker is a menu where the header has no room for its bar
        const menu = page.locator(".only-narrow [data-action=toggle-menu]").locator("visible=true");
        if (await menu.count()) {
          await menu.dispatchEvent("click");
          await expect(page.locator(".dd-pop")).toHaveCount(1);
          await check("with the draw menu open", ".dd-pop button");
          await page.keyboard.press("Escape");
          await expect(page.locator(".dd-pop")).toHaveCount(0);
        }
        // every wider screen has to have the bar instead, or neither was measured
        else await expect(page.locator(".slam-switch.only-wide")).toBeVisible();

        await click(page, '[data-action="find-player"]');
        await page.locator(".find-input").fill("a");
        await expect(page.locator(".find-opt").first()).toBeVisible();
        await check("with the search open and its suggestions", ".find-opt");
        await page.keyboard.press("Escape");
        await expect(page.locator(".find")).toHaveCount(0);

        await click(page, 'path.arc[data-id="r.0.0"]');
        await expect(page.locator(".match-card")).toHaveCount(1);
        await check("with a match card open", ".match-card :is(a, button)");
        await click(page, ".match-card button.mc-name");
        await expect(page.locator(".player-card")).toHaveCount(1);
        await check("with a player card open", ".player-card button");

        await click(page, '[data-dim="seed"]');
        await expect(page.locator(".seed-panel")).toHaveCount(1);
        await check("with the seed list", ".seed-panel button");
        await click(page, '[data-sort="elo"]');
        await expect(page.locator('[data-sort="elo"][aria-pressed="true"]')).toHaveCount(1);
        await check("with the Elo list", ".seed-panel button");
        await click(page, '[data-dim="country"]');
        await click(page, '[data-action="country"]', 1);
        await expect(page.locator(".ct-expand")).toHaveCount(1);
        await check("with a nation's players", ".ct-expand button");

        // zoomed in, the ways out are the wheel's corners, which are not measured (probes.ts): what is
        // looked at here is everything else, beside a wheel that shows a part of the draw
        await click(page, ".corner.tr");
        await expect(page.locator(".chart nav")).toHaveCount(1);
        await check("zoomed in", ".country-panel button");

        await click(page, '[data-action="toggle-help"]');
        await expect(page.locator(".help-sheet")).toBeVisible();
        await check("with Help open", ".help-sheet summary");
        // no double-tap zoom: two quick presses of a year step are two presses
        expect(await page.evaluate(() => getComputedStyle(document.body).touchAction)).toBe("manipulation");
      });

      test("the keyboard never loses its place", async ({ page }) => {
        const held = async (after: string) => {
          await painted(page);
          expect(await page.evaluate(() => window.e2e.focus()), `keyboard focus after ${after}`).not.toMatch(/^BODY$| HIDDEN$/);
        };
        const onScreenFirst = (selector: string): Locator => page.locator(selector).locator("visible=true").first();
        /** Focus a control and press Enter on it; `arrived` waits for what the press brings. False when the
         *  control is not on this screen. */
        const enter = async (control: Locator, after: string, arrived?: () => Promise<void>): Promise<boolean> => {
          if (!(await control.count())) return false;
          await control.focus();
          await page.keyboard.press("Enter");
          await arrived?.();
          await held(after);
          return true;
        };
        const must = async (pressed: Promise<boolean>, what: string) => expect(await pressed, `${what} is on screen`).toBe(true);

        await test.step("zooming in, across and out", async () => {
          await must(enter(onScreenFirst(".corner.tr"), "zooming in", () => expect(page.locator(".chart nav")).toHaveCount(1)), "a quarter's corner");
          await must(enter(onScreenFirst(".corner.br"), "going to the next section"), "the next section's corner");
          await must(enter(onScreenFirst(".corner.tl"), "zooming out",
            () => expect(page.locator('path.arc[data-id="r.0.0"]')).toHaveCount(1)), "the way back to the full draw");
        });

        await test.step("the cards", async () => {
          await click(page, 'path.arc[data-id="r.0.0"]');
          await must(enter(onScreenFirst(".match-card button.mc-name"), "picking a player on the match card",
            () => expect(page.locator(".player-card")).toHaveCount(1)), "a name on the match card");
          await must(enter(onScreenFirst(".road"), "opening a match from a player's road",
            () => expect(page.locator(".match-card")).toHaveCount(1)), "a match on the player's road");
          await onScreenFirst(".match-card .mc-name").focus();
          await page.keyboard.press("Escape");
          await expect(page.locator(".match-card")).toHaveCount(0);
          await held("Escape on the match card");
        });

        await test.step("the draw picker", async () => {
          // a menu on a narrow screen, a row of buttons in the bar on a wide one
          const menu = await enter(onScreenFirst(".only-narrow [data-action=toggle-menu]"), "opening the draw menu",
            () => expect(page.locator(".dd-pop")).toHaveCount(1));
          const step = (dir: "left" | "right") => async (): Promise<boolean> => {
            const control = onScreenFirst(`[data-key="year-${dir}"]:not([disabled])`);
            const year = (await control.count()) ? await control.getAttribute("data-year") : null;
            // the other year's draw has to be fetched: the page is settled when its wheel is up
            return enter(control, `a year ${dir === "left" ? "back" : "on"}`, async () => {
              await expect(page).toHaveTitle(new RegExp(`\\b${year}\\b`));
              await settled(page);
            });
          };
          let steps = 0;
          for (const press of [step("left"), step("left"), step("left"), step("right"), step("right"), step("right"), step("right")])
            if (await press()) steps++;
          // three back, three on again, and a fourth that the latest year has no button for
          expect(steps, "year steps taken").toBe(6);
          await page.keyboard.press("Escape");
          if (menu) await expect(page.locator(".dd-pop")).toHaveCount(0);
          await held("Escape on the draw picker");
        });

        await test.step("the lens", async () => {
          await must(enter(onScreenFirst('[data-dim="seed"]'), "changing the lens",
            () => expect(page.locator(".seed-panel")).toHaveCount(1)), "the lens switch");
        });
      });

      test("Help opens with the keyboard inside it, and gives it back", async ({ page }) => {
        const help = page.locator(".ctrl.help").locator("visible=true").first();
        await help.focus();
        await page.keyboard.press("Enter");
        // Help is a chunk of its own, fetched on first use: the page is settled when the sheet is up
        const sheet = page.locator(".help-sheet");
        await expect(sheet).toBeVisible();
        await expect(sheet).toBeFocused();
        expect(await page.locator(".help-body ul").first().evaluate((ul) => getComputedStyle(ul).listStyleType),
          "list markers in Help").toBe("disc");
        await page.keyboard.press("Escape");
        await expect(sheet).toHaveCount(0);
        await expect(help).toBeFocused();
      });

      test("a picked row stays readable, and a redraw never changes the scroll position", async ({ page }) => {
        /** Press at the end of whatever scrolls and see that the redraw left it there. False when the page
         *  is short enough to need no scrolling. */
        const stays = async (pressed: string, state: string): Promise<boolean> => {
          const moved = await page.evaluate((selector) => window.e2e.pressAtEnd(selector), pressed);
          if (!moved) return false;
          expect(moved.before, `scrolled down before the press, ${state}`).toBeGreaterThan(0);
          // where it was, or as far as the redrawn page still goes
          expect(Math.abs(moved.after - Math.min(moved.before, moved.max)),
            `pixels ${moved.scroller} jumped (${moved.before} to ${moved.after}, of ${moved.max}), ${state}`).toBeLessThanOrEqual(2);
          return true;
        };

        await click(page, '[data-dim="seed"]');
        await expect(page.locator(".sp-row.on").first()).toBeVisible();
        const wheel = await page.locator(".chart > svg").elementHandle();
        await click(page, ".sp-row.on");
        const picked = page.locator(".row-pinned");
        await expect(picked).toHaveCount(1);
        expect(await wheel!.evaluate((svg) => svg.isConnected), "picking a row left the wheel as it was drawn").toBe(true);
        // a picked row inverts ink and ground: nothing in it may end up written in the ground's colour
        const unreadable = await picked.evaluate((row) => {
          const ground = getComputedStyle(row).backgroundColor;
          return [...row.querySelectorAll("span")].filter((e) => getComputedStyle(e).color === ground).map((e) => e.className);
        });
        expect(unreadable, "parts of the picked row in the colour of its ground").toEqual([]);

        // letting the row go redraws the list and takes the player's card away. The seed list is longer
        // than any of these screens, so here there is always something to scroll.
        expect(await stays(".row-pinned", "letting a picked row go"), "the seed list scrolls").toBe(true);

        // with a match card open, a change of lens redraws the list under it (the court-time list is short:
        // on the largest screen it and the card fit without scrolling)
        await click(page, draw === "mid" ? "path.arc.live" : 'path.arc[data-id="r.0"]');
        await expect(page.locator(".match-card")).toHaveCount(1);
        await stays('[data-dim="time"]', "changing the lens with a card open");
        await stays('[data-dim="seed"]', "changing the lens back with a card open");
      });
    });
  }
}
