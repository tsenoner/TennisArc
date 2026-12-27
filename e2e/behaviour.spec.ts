// How the page behaves under a finger, a pointer and a keyboard, on every screen, with a finished draw and
// with one in play.
import type { Locator } from "@playwright/test";
import { PLAYERS, boxOf, click, expect, open, painted, press, pressArc, pressAt, settled, test } from "./support/app";
import { ALL_SCREENS, SCREENS, onScreen } from "./support/viewports";

/** A finding on the app as it is, left for a fix of its own (e2e/README.md, "Known findings"). In the
 *  header's bar the two year steps are 30px wide (header.css): enough under a pointer, which needs 24px,
 *  and too narrow under a finger, which needs 44px. The bar shows from 900px up, and the one touch screen
 *  that wide is the tablet held sideways: there the steps are found in every state of the page. */
const KNOWN_SMALL = /^button\.ctrl\.icon-btn "(Previous|Next) year" 30x44$/;

/** Another (README, "Known findings"). On a tablet held upright the side column is 640px wide, and wider
 *  while it holds a card, with the card and the list side by side (stage.css: the rules that begin
 *  .side:has(> [data-region="card"]:not(:empty))). When the card's region fills, WebKit gives the card its
 *  half and leaves the column and the list as they were: the column 640px wide, the list under the card.
 *  When the region empties, the column keeps the width it has by then. Each lasts until something makes the
 *  browser work the styles out again. So the column is 640px wide with a card in it, where a fresh layout
 *  gives it the screen's 804px, and after that 804px wide without one, where a fresh layout gives 640px. */
const KNOWN_STALE = /^the side column is (640px wide \(.*\), and [78]\d\d(\.\d)?px wide|[78]\d\d(\.\d)?px wide \(.*\), and 640px wide) once laid out afresh \(.*\)$/;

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

        if (SCREENS[screen].touch) {
          // A finger laid on the wheel and slid across it explores the draw (controllers/hover.ts): the
          // tip names the arc under the finger, stands above the finger, which would otherwise cover it,
          // and follows from arc to arc; each player's path is lit in turn. A lifted finger is done
          // looking: the tip goes, and so does the light, for nobody is picked. Four arcs next to each
          // other across the foot of the wheel, each a player of the round of 16 in every draw.
          const slid = ["r.0.1.1.0", "r.0.1.1.1", "r.1.0.0.0", "r.1.0.0.1"];
          const finger = await page.evaluate((ids) => window.e2e.slide(ids), slid);
          expect(finger.over.map((stop) => stop.arc), "arcs the finger was slid over").toEqual(slid);
          for (const stop of finger.over) {
            const here = `with a finger on ${stop.arc} (${PLAYERS[stop.whose]})`;
            expect(stop.tip, `the tip, ${here}`).toContain(PLAYERS[stop.whose]);
            // 44px clear of the finger (hover.ts), give or take the pixel a tip's height is rounded by
            expect(Math.abs(stop.above! - 44), `pixels the tip is from 44px above the finger (it is ${stop.above}px above), ${here}`).toBeLessThanOrEqual(1);
            expect(stop.across, `the tip is over the finger, not beside it, ${here}`).toBe(true);
            expect(stop.inside, `the tip is on the screen, ${here}`).toBe(true);
            expect(stop.lit, `whose path is lit, ${here}`).toEqual([stop.whose]);
            expect(stop.dimmed, `the other arcs step back, ${here}`).toBe(true);
          }
          expect(new Set(finger.over.map((stop) => stop.whose)).size, "players the finger was slid over").toBe(slid.length);
          expect(finger.lifted, "the wheel, once the finger has lifted").toEqual({ tip: null, lit: [], dimmed: false });
        }

        // zoomed in, the corners hold the ways out: the same must hold for them
        await click(page, ".corner.tr");
        await expect(page.locator(".chart nav")).toHaveCount(1);
        const zoomed = await page.evaluate(() => window.e2e.arcs());
        expect(zoomed.probed, "arcs of the zoomed section with their middle on screen").toBe(zoomed.arcs);
        expect(zoomed.arcs).toBeGreaterThan(0);
        expect(zoomed.missed, "zoomed: arcs with something else over their middle").toEqual([]);
        expect(zoomed.cornered, "zoomed: points on an arc that a corner would take the press for").toBe(0);
      });

      test("the wheel never moves or resizes when a match is selected or the draw is zoomed", async ({ page, browserName }) => {
        const before = await boxOf(page, ".chart");
        // where the known finding is (README): when the card's region fills, and when it empties
        const stale = screen === "tab" && browserName === "webkit" ? [KNOWN_STALE] : [];
        /** Was the page laid out as its styles say? After a change of state the browser is made to work
         *  every style out again and lay the page out by the result: no part of the page may then be
         *  anywhere else. One that is had been left as it was before the change, which is what a visitor
         *  sees and what the checks before this one measured. (A picture would not show it: taking a
         *  screenshot makes WebKit lay the page out again.) */
        const laidOut = async (state: string, known: RegExp[] = []) => {
          const moved = await page.evaluate(() => window.e2e.afresh());
          expect.soft(moved.filter((part) => !known.some((k) => k.test(part))), `parts of the page a fresh layout moves, ${state}`).toEqual([]);
          expect.soft(known.filter((k) => !moved.some((part) => k.test(part))).map(String), `excuses for nothing, ${state}: take them away`).toEqual([]);
        };
        /** What a real press on an arc leaves on the wheel, once its card is up (controllers/hover.ts). A
         *  finger has lifted and is done looking: no tip. A mouse is still where it pressed: its tip
         *  stays. Either way what is lit is the pin: the player on the arc, or both players of a match
         *  that is still being played. */
        const pressed = async (arc: string, pin: "the player on it" | "both players of its match") => {
          const left = await page.evaluate(([arc, both]) => {
            const whose = (e: Element | null): string => (e as SVGElement).dataset.occupant!;
            const on = document.querySelector<SVGElement>(arc)!;
            // the two players of a match stand on the two arcs one ring out from its own
            const pinned = both ? [0, 1].map((side) => whose(document.querySelector(`path.arc[data-id="${on.dataset.id}.${side}"]`))) : [whose(on)];
            return { ...window.e2e.lit(), pinned: pinned.sort() };
          }, [arc, pin === "both players of its match"] as const);
          expect(left.pinned.filter(Boolean).length, `players to be lit after a press on ${arc}`).toBe(pin === "the player on it" ? 1 : 2);
          expect(left.lit, `whose path is lit after a press on ${arc}: ${pin}`).toEqual(left.pinned);
          expect(left.dimmed, `the other arcs step back after a press on ${arc}`).toBe(true);
          if (SCREENS[screen].touch) expect(left.tip, `the tip after a tap on ${arc}`).toBeNull();
          else expect(left.tip, `the tip after a click on ${arc}`).not.toBeNull();
        };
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

        await laidOut("as opened");
        await pressArc(page, 'path.arc[data-id="r.0.0"]');
        await expect(page.locator(".match-card")).toHaveCount(1);
        await painted(page);
        expect(await boxOf(page, ".chart"), "the wheel, with a match selected").toBe(before);
        await pressed('path.arc[data-id="r.0.0"]', "the player on it");
        // the card has a place of its own: beside the wheel or below it
        const clear = await page.evaluate(() => {
          const card = document.querySelector(".match-card")!.getBoundingClientRect();
          const wheel = document.querySelector(".chart")!.getBoundingClientRect();
          return card.top >= wheel.bottom - 1 || card.left >= wheel.right - 1;
        });
        expect(clear, "the match card is clear of the wheel").toBe(true);
        expect(await sideways(), "what can be scrolled sideways, with a match selected").toEqual([]);
        await laidOut("with a match selected", stale);

        if (draw === "mid") {
          // a match in play: its card is written to in place as the points arrive
          await pressArc(page, "path.arc.live");
          await expect(page.locator(".match-card .mc-live")).toHaveCount(1);
          await expect(page.locator('.mc-pts[data-side="p1"]')).toHaveText(/\d/);
          await painted(page);
          expect(await boxOf(page, ".chart"), "the wheel, with a live match selected").toBe(before);
          await pressed("path.arc.live", "both players of its match");
          await laidOut("with a live match selected");
        }

        await page.keyboard.press("Escape");
        await expect(page.locator(".match-card")).toHaveCount(0);
        await painted(page);
        expect(await boxOf(page, ".chart"), "the wheel, with the card closed again").toBe(before);
        await laidOut("with the card closed again", stale);

        // a real press where a corner's name is written
        const name = (await page.locator(".corner.tr .corner-name").boundingBox())!;
        await pressAt(page, name.x + name.width - 6, name.y + 5);
        await expect(page.locator(".chart nav")).toHaveCount(1);
        await settled(page);
        expect(await boxOf(page, ".chart"), "the wheel, zoomed in").toBe(before);
        expect(await sideways(), "what can be scrolled sideways, zoomed in").toEqual([]);
        await laidOut("zoomed in");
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
          await press(page, menu);
          await expect(page.locator(".dd-pop")).toHaveCount(1);
          await check("with the draw menu open", ".dd-pop button");
          await page.keyboard.press("Escape");
          await expect(page.locator(".dd-pop")).toHaveCount(0);
        }
        // every wider screen has to have the bar instead, or neither was measured
        else await expect(page.locator(".slam-switch.only-wide")).toBeVisible();

        // The search is pressed for real, as the menu was: with a finger where the screen is touched
        // (controllers/search.ts).
        await press(page, page.locator('[data-action="find-player"]').locator("visible=true").first());
        await page.locator(".find-input").fill("a");
        // under a finger, or in a low window, it offers six players and not eight: the keyboard of a phone
        // takes half the screen
        await expect(page.locator(".find-opt")).toHaveCount(SCREENS[screen].touch || SCREENS[screen].height <= 600 ? 6 : 8);
        await check("with the search open and its suggestions", ".find-opt");
        // a press on the search that is not in its field leaves the field the focus, and a phone its keyboard
        await press(page, page.locator(".find-status"));
        await expect(page.locator(".find-input"), "the search field, after a press on the line under the suggestions").toBeFocused();
        // and a press on a suggestion closes the search and opens that player's latest match
        const picked = await page.locator(".find-opt").nth(1).getAttribute("data-player");
        await press(page, page.locator(".find-opt").nth(1));
        await expect(page.locator(".find")).toHaveCount(0);
        await expect(page.locator(`.match-card .mc-name[data-player="${picked}"]`), "the card of the player pressed in the search").toHaveCount(1);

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
        // A press redraws part of the page, and the element that had the focus is replaced. The app hands
        // the focus on (paint() in src/app.ts): to the same control in the new markup, and only when that
        // is gone or can't be pressed any more to a landing place (the card's close button, the slam on
        // screen), and failing that to the wheel. Every one of those can be seen, so "focus is on something
        // visible" is true of a page that has stopped handing it back: each step says where it has to be.
        type Lands =
          | "itself" // the control pressed is still there after the redraw: the focus is back on it
          | { on: string; pressed: "gone" | "still there" }; // what the code promises the focus instead
        const WHEEL = '.chart[data-region="chart"]';
        const held = async (after: string, same: string, lands: Lands) => {
          // once the redraw is laid out and painted
          const now = await page.evaluate(async ([same, landing]) => { await window.e2e.frames(2); return window.e2e.focusAfter(same, landing); },
            [same, lands === "itself" ? null : lands.on] as const);
          // whether the control is still there is part of what a step expects: a landing place is only
          // right while the control is gone, and a step that expects the control has to find it
          expect(now.there, `the control pressed (${same}) is on screen and can be pressed, after ${after}`)
            .toBe(lands === "itself" || lands.pressed === "still there");
          const wanted = lands === "itself" ? `the control pressed, ${same}` : lands.on;
          expect((lands === "itself" ? now.back : now.landed) ? wanted : now.on, `keyboard focus after ${after}`).toBe(wanted);
        };
        const onScreenFirst = (selector: string): Locator => page.locator(selector).locator("visible=true").first();
        /** Focus a control and press Enter on it; `arrived` waits for what the press brings. False when the
         *  control is not on this screen. */
        const enter = async (control: Locator, after: string, lands: Lands, arrived?: () => Promise<void>): Promise<boolean> => {
          if (!(await control.count())) return false;
          const same = await control.evaluate((el) => { (el as HTMLElement).focus(); return window.e2e.sameAs(el); });
          await page.keyboard.press("Enter");
          await arrived?.();
          await held(after, same, lands);
          return true;
        };
        const must = async (pressed: Promise<boolean>, what: string) => expect(await pressed, `${what} is on screen`).toBe(true);

        await test.step("zooming in, across and out", async () => {
          // A corner is the same control wherever the wheel is zoomed to: its data-key is its place, and
          // zooming changes only what it does (quarters.ts). A quarter's corner becomes "Zoom out", the
          // next section's stays the next section's, "Full draw" becomes a quarter's again.
          await must(enter(onScreenFirst(".corner.tr"), "zooming in", "itself", () => expect(page.locator(".chart nav")).toHaveCount(1)), "a quarter's corner");
          await must(enter(onScreenFirst(".corner.br"), "going to the next section", "itself"), "the next section's corner");
          await must(enter(onScreenFirst(".corner.tl"), "zooming out", "itself",
            () => expect(page.locator('path.arc[data-id="r.0.0"]')).toHaveCount(1)), "the way back to the full draw");
        });

        await test.step("the cards", async () => {
          await click(page, 'path.arc[data-id="r.0.0"]');
          // the player's card takes the match card's place and has no button for the player in it: the
          // card region's landing place is its close button
          await must(enter(onScreenFirst(".match-card button.mc-name"), "picking a player on the match card",
            { on: ".player-card .card-close", pressed: "gone" },
            () => expect(page.locator(".player-card")).toHaveCount(1)), "a name on the match card");
          // and the match card takes the road's place: its close button again
          await must(enter(onScreenFirst(".road"), "opening a match from a player's road",
            { on: ".match-card .card-close", pressed: "gone" },
            () => expect(page.locator(".match-card")).toHaveCount(1)), "a match on the player's road");
          const name = onScreenFirst(".match-card .mc-name");
          const same = await name.evaluate((el) => { (el as HTMLElement).focus(); return window.e2e.sameAs(el); });
          await page.keyboard.press("Escape");
          await expect(page.locator(".match-card")).toHaveCount(0);
          // nothing is left in the card's region to land on: the wheel has it
          await held("Escape on the match card", same, { on: WHEEL, pressed: "gone" });
        });

        await test.step("the draw picker", async () => {
          // a menu on a narrow screen, a row of buttons in the bar on a wide one
          // The menu takes the keyboard in with it, to the slam on screen (menus.ts): its trigger is still
          // there, and rightly without the focus.
          const menu = await enter(onScreenFirst(".only-narrow [data-action=toggle-menu]"), "opening the draw menu",
            { on: '.dd-pop .slam.active[aria-checked="true"]', pressed: "still there" },
            () => expect(page.locator(".dd-pop")).toHaveCount(1));
          const slam = `${menu ? ".dd-pop" : ".slam-switch"} .slam.active`;
          const step = (dir: "left" | "right", lands: Lands) => async (): Promise<boolean> => {
            const control = onScreenFirst(`[data-key="year-${dir}"]:not([disabled])`);
            const year = (await control.count()) ? await control.getAttribute("data-year") : null;
            // the other year's draw has to be fetched: the page is settled when its wheel is up
            return enter(control, `a year ${dir === "left" ? "back" : "on"}, to ${year}`, lands, async () => {
              await expect(page).toHaveTitle(new RegExp(`\\b${year}\\b`));
              await settled(page);
            });
          };
          // A year step is the same control in every year (its data-key), so the focus stays on it for as
          // long as there is a year to step to: back to 2025, 2024 and 2023 (the draws go back to 2009),
          // on to 2024 and 2025. The step on to 2026 arrives at the latest year, where "Next year" is
          // disabled and can't take the focus: the header's landing place is the slam on screen.
          const latest: Lands = { on: slam, pressed: "gone" };
          let steps = 0;
          for (const press of [step("left", "itself"), step("left", "itself"), step("left", "itself"),
            step("right", "itself"), step("right", "itself"), step("right", latest), step("right", latest)])
            if (await press()) steps++;
          // three back, three on again, and a fourth that the latest year has no button for
          expect(steps, "year steps taken").toBe(6);
          await page.keyboard.press("Escape");
          if (menu) await expect(page.locator(".dd-pop")).toHaveCount(0);
          // Escape puts the menu away and gives the keyboard back to its trigger (menus.ts). The bar has
          // nothing for Escape to close by now, so there the focus stays on the slam it was left on.
          await held("Escape on the draw picker", `[data-region="header"] ${slam}`,
            menu ? { on: ".only-narrow [data-action=toggle-menu]", pressed: "gone" } : "itself");
        });

        await test.step("the lens", async () => {
          // the lens switch is redrawn with another choice taken: the same button, now the chosen one
          await must(enter(onScreenFirst('[data-dim="seed"]'), "changing the lens", "itself",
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
