// A sweep for text that is cut (by a box that clips, with or without an ellipsis) or runs out of its box,
// and for anything that holds something wider than itself, through every state a visitor can put the page
// in: the lenses, the cards, the search, a zoomed section, Help.
// The draws carry the longest names of the tour (Auger-Aliassime, Davidovich Fokina), on purpose.
import { PLAYERS, click, expect, firstShown, fontOf, open, press, test, type Draw, type Font } from "./support/app";
import { narrowCard, only, pinned, type Pinned } from "./support/known";
import { ALL_SCREENS, SCREENS, onScreen, type ScreenName } from "./support/viewports";

/** Where a finding is: on a screen. The tablet held upright is two places. While its side column is left
 *  640px wide with a card in it (README, Known findings, 7) the card is 300px wide, not the 382px its styles
 *  give it, and a name on it has 82px less. That is WebKit's doing today, on a Mac and on the CI runner;
 *  whether it is so is measured at each sweep, not taken from the engine's name. */
type Place = ScreenName | "tab, narrow card";

/** Findings on the app as it is, each left for a fix of its own (e2e/README.md, "Known findings"): the
 *  message, the room in pixels the text has where it is found, by font, draw and place, and the width in
 *  pixels the text needs, by font. A text with less room than that, or one that needs more, is cut worse
 *  than the finding says, and is reported like anything new. Nothing here is a general allowance: a font,
 *  a draw or a place that is not listed gets no excuse, and each finding is handed to the one sweep that
 *  finds it. Take each away with its fix.
 *  The numbers under `liberation` are the CI runner's own, read from the log of its Chromium job (README,
 *  "Known findings"). A rehearsal with Arimo, which has Liberation's widths, finds the same numbers, and the
 *  other findings not at all: the figures are narrower than Apple's, so a name has more room. */
type Finding = Pinned<Partial<Record<Font, Partial<Record<Draw, Partial<Record<Place, number>>>>>>, Font>;
const KNOWN = {
  // A player's road gives the score what it needs and the opponent's name the rest. Beside the longest
  // scores of the finished draw that is less than the name. On the champion's road, "Kecmanović" beside
  // five sets with a tiebreak shows as "Kec…",
  roadFiveSets: {
    finding: /^CUT span\.road-who: "Kecmanović" \((?<most>\d+)px in (?<least>\d+)px\)$/,
    needs: { apple: 93, liberation: 94, dejavu: 105 },
    room: {
      apple: { done: { se: 52, "tab, narrow card": 64 } },
      liberation: { done: { se: 76 } },
      dejavu: { done: { se: 44, small: 84, "tab, narrow card": 56 } },
    },
  },
  // and in a wide font "Zverev 2" beside four sets with one loses its seed.
  roadFourSets: {
    finding: /^CUT span\.road-who: "Zverev 2" \((?<most>\d+)px in (?<least>\d+)px\)$/,
    needs: { dejavu: 80 },
    room: { dejavu: { done: { se: 72 } } },
  },
  // On the road of the player with the longest name the fourth round is five sets, three of them with a
  // tiebreak: the longest score of the draw. "Auger-Aliassime 3" beside it is down to its first letter on
  // the smallest screen, and is cut on every screen whose card is under about 400px wide.
  roadThreeTiebreaks: {
    finding: /^CUT span\.road-who: "Auger-Aliassime 3" \((?<most>\d+)px in (?<least>\d+)px\)$/,
    needs: { apple: 132, liberation: 129, dejavu: 149 },
    room: {
      apple: { done: { se: 21, small: 61, phone: 91, tab: 115, "tab, narrow card": 33, tabland: 121 } },
      liberation: { done: { se: 44, small: 84, phone: 114 } },
      dejavu: { done: { se: 22, small: 62, phone: 92, land: 144, tab: 116, "tab, narrow card": 34, tabland: 122 } },
    },
  },
  // A search suggestion on one line (a screen wider than 560px) holds the longest name of the draw in
  // Apple's font, and in a wide one ends it in an ellipsis: beside "In the fourth round" in the draw in
  // play, beside the longer "Out in the fourth round" in the finished one.
  suggestion: {
    finding: /^CUT span\.nm: "Alejandro Davidovich Fokina" \((?<most>\d+)px in (?<least>\d+)px\)$/,
    needs: { dejavu: 214 },
    room: { dejavu: { mid: { land: 208, tab: 208, tabland: 208, lap: 208, desk: 208 }, done: { lap: 180, desk: 180 } } },
  },
} satisfies Record<string, Finding>;

/** The player with the longest name of the draw, the same in all three draws: what the top line of a
 *  player's card has to hold. */
const [LONGEST, LONGEST_NAME] = Object.entries(PLAYERS).reduce((longest, player) => (player[1].length > longest[1].length ? player : longest));

// Every screen but the largest. A full-HD monitor has the same header and the same 440px side column as
// the two desktops before it (stage.css gives the column 440px at most); only its wheel is larger, and
// the wheel's own text is wheel.spec.ts's to judge. Its three sweeps would find what theirs do.
const SWEPT: ScreenName[] = ALL_SCREENS.filter((screen) => screen !== "wide");
const LIGHT: ScreenName[] = ["small", "lap"]; // one phone and one desktop in the light theme

for (const screen of SWEPT) {
  for (const draw of ["done", "mid", "early"] as const) {
    test.describe(`${screen}, ${draw}`, () => {
      test.use({ ...onScreen(SCREENS[screen]), draw, colorScheme: LIGHT.includes(screen) ? "light" : "dark" });

      test("no text is cut, in any state of the page", async ({ page, browserName }) => {
        const font = fontOf(browserName);
        /** What one sweep found, judged. `may` are the findings that are known in this state of the page:
         *  one of them is excused where its table says it is, and there it has to be found, or the excuse
         *  has outlived its fault and would hide the next one. */
        const judge = (state: string, { found, side }: { found: string[]; side: Parameters<typeof narrowCard>[0] }, may: Finding[]): void => {
          const place: Place = screen === "tab" && narrowCard(side) ? "tab, narrow card" : screen;
          only(found, pinned(may, font, (room) => room[font]?.[draw]?.[place]), "cut text", state);
        };
        /** One sweep of the page as it is now. */
        const sweep = async (state: string, ...may: Finding[]): Promise<void> =>
          judge(state, await page.evaluate(() => ({ found: window.e2e.cutText(), side: window.e2e.sideColumn() })), may);

        await open(page);
        await sweep("as opened");

        // A pointer on an arc brings a tip that names it and says how its match stands: beside a mouse,
        // above a finger (hover.ts). The pointer goes over every arc of the wheel, comes to rest on the
        // one whose tip takes the most room, and the sweep is made with that tip on screen. All of it in
        // the page and in one go, so that no redraw can come between the tip and the look at it. A
        // finger's events all go to the arc it came down on, with the place it is at, as a browser sends
        // them; a mouse's go to the arc under it. (That a real mouse and a real finger bring the tip, and
        // where it then stands, is behaviour.spec.ts's.)
        const pointer = SCREENS[screen].touch ? "a finger" : "the mouse";
        const tip = await page.evaluate((finger) => {
          const arcs = [...document.querySelectorAll<SVGGeometryElement>(".chart path.arc")], box = document.querySelector<HTMLElement>(".tip")!;
          const send = (type: string, arc: SVGGeometryElement): void => {
            const at = window.e2e.arcMiddle(arc);
            (finger ? arcs[0] : arc).dispatchEvent(new PointerEvent(type, {
              bubbles: type !== "pointerleave", cancelable: true, composed: true, pointerId: 7, pointerType: finger ? "touch" : "mouse", isPrimary: true,
              clientX: at.x, clientY: at.y, width: finger ? 24 : 1, height: finger ? 24 : 1, buttons: finger && type !== "pointerup" ? 1 : 0,
            }));
          };
          if (finger) send("pointerdown", arcs[0]);
          let most = arcs[0], room = 0;
          for (const arc of arcs) {
            send("pointermove", arc);
            const takes = box.hidden ? 0 : box.offsetWidth * box.offsetHeight;
            if (takes > room) [most, room] = [arc, takes];
          }
          send("pointermove", most);
          const seen = { arc: most.dataset.id!, tips: room > 0, says: window.e2e.lit().tip, found: window.e2e.cutText(), side: window.e2e.sideColumn() };
          // a finger lifts; a mouse leaves the page
          send(finger ? "pointerup" : "pointerleave", most);
          return { ...seen, then: window.e2e.lit().tip };
        }, SCREENS[screen].touch);
        expect(tip.tips, `an arc of the wheel brings a tip, with ${pointer} on it`).toBe(true);
        expect(tip.says ?? "no tip", `the tip, with ${pointer} at rest on ${tip.arc}`).not.toBe("no tip");
        judge(`with ${pointer} on an arc (${tip.arc}), and its tip on screen`, tip, []);
        expect(tip.then ?? "no tip", `the tip, once ${pointer} has gone from ${tip.arc}`).toBe("no tip");

        await press(page, firstShown(page, '[data-action="find-player"]'));
        await page.locator(".find-input").fill("a");
        await expect(page.locator(".find-opt").first()).toBeVisible();
        // a suggestion's name holds the typed letters in bold: a box with elements in it, judged all the same
        await expect(page.locator(".find-opt .nm b").first()).toBeVisible();
        await sweep("the search, with suggestions", KNOWN.suggestion);
        await page.keyboard.press("Enter"); // the first suggestion: their latest match goes on the card
        await expect(page.locator(".match-card")).toHaveCount(1);
        await sweep("the match of a player found by name");
        await click(page, ".mc-name[data-player]");
        await expect(page.locator(".player-card")).toHaveCount(1);
        // The opponent's name has least room beside a long score. The finished draw's card is the champion's,
        // with a five-set match on the road: if the seed's draw ever has none, open a card that has.
        if (draw === "done") expect(await page.locator(".road-score").allInnerTexts(), "scores on the road, one of five sets")
          .toContainEqual(expect.stringMatching(/^(\S+ ){4}\S+$/));
        await sweep("a player's card", KNOWN.roadFiveSets, KNOWN.roadFourSets);
        await page.keyboard.press("Escape");
        await expect(page.locator(".player-card")).toHaveCount(0);
        await sweep("the card closed again");

        await click(page, ".corner.tr");
        await expect(page.locator(".chart nav")).toHaveCount(1);
        await sweep("zoomed in");
        // (a click sent straight to an element says nothing of what it did: each state that is reached by
        // one is waited for by what makes it that state, or the state before it would be swept twice)
        await expect(page.locator(".match-card"), "match cards, before an arc of the zoomed section is pressed").toHaveCount(0);
        await click(page, "path.arc", 3);
        await expect(page.locator(".match-card"), "the card of the match whose arc was pressed in the zoomed section").toHaveCount(1, { timeout: 15_000 });
        await sweep("an arc pressed in the zoomed section");

        await click(page, '[data-dim="seed"]');
        await expect(page.locator(".sp-row"), "rows of the seed list, once its lens is chosen").not.toHaveCount(0, { timeout: 15_000 });
        await sweep("the seed list");
        // The top line of a player's card holds the name alone, and the champion's is a short one. The
        // longest name of the draw is a seed's, so its row in this list opens the card that has to hold it.
        await click(page, `.sp-row[data-player="${LONGEST}"]`);
        await expect(page.locator(".player-card h2"), "the card of the player with the longest name").toHaveText(LONGEST_NAME);
        await sweep("the card of the player with the longest name", KNOWN.roadThreeTiebreaks);
        await page.keyboard.press("Escape");
        await expect(page.locator(".player-card")).toHaveCount(0);
        await click(page, '[data-sort="elo"]');
        await expect(page.locator('[data-sort="elo"]'), "the switch to the Elo order of the seed list, once it is pressed").toHaveAttribute("aria-pressed", "true", { timeout: 15_000 });
        await sweep("the Elo list");
        await click(page, '[data-dim="country"]');
        await click(page, '[data-action="country"]', 1);
        await expect(page.locator(".ct-expand"), "lists of a nation's players, once the second nation is pressed").toHaveCount(1, { timeout: 15_000 });
        await sweep("a nation's players");

        await press(page, firstShown(page, '[data-action="toggle-help"]'));
        await expect(page.locator(".help-sheet")).toBeVisible();
        // (opened as they are marked up, not pressed one by one: that a section opens under a press is
        // behaviour.spec.ts's to see, and this state is only looked at)
        await page.locator(".help-sheet details:not([open])").evaluateAll((all) => all.forEach((section) => { (section as HTMLDetailsElement).open = true; }));
        await expect(page.locator(".help-sheet details:not([open])"), "sections of Help that are still closed").toHaveCount(0);
        await sweep("Help, with every section open");
      });
    });
  }
}
