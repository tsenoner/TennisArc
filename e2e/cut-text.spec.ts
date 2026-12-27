// A sweep for text that is cut (by a box that clips, with or without an ellipsis) or runs out of its box,
// and for anything that holds something wider than itself, through every state a visitor can put the page
// in: the lenses, the cards, the search, a zoomed section, Help.
// The draws carry the longest names of the tour (Auger-Aliassime, Davidovich Fokina), on purpose.
import { PLAYERS, click, expect, open, press, test, wideFont, type Draw } from "./support/app";
import { only } from "./support/known";
import { ALL_SCREENS, SCREENS, onScreen, type ScreenName } from "./support/viewports";

/** The font a run's text is in, where the known findings differ by it. On a Mac both engines draw Apple's.
 *  On the CI runner WebKit draws DejaVu Sans, which is much wider (wideFont()), and Chromium draws
 *  Liberation Sans, whose letters and figures are a little narrower than Apple's. A rehearsal, which is a
 *  run that is given its font as files (README, "Fonts"), is taken for the CI run of its engine. */
type Font = "apple" | "liberation" | "dejavu";
const fontOf = (browserName: string): Font =>
  wideFont(browserName) ? "dejavu" : process.platform === "linux" || process.env.E2E_FONT_DIR ? "liberation" : "apple";

/** Where a finding is: on a screen. The tablet held upright is two places. While its side column is left
 *  640px wide with a card in it (README, Known finding 5) the card is 300px wide, not the 382px its styles
 *  give it, and a name on it has 82px less. That is WebKit's doing today, on a Mac; whether it is so is
 *  measured at each sweep, not taken from the engine's name. */
type Place = ScreenName | "tab, narrow card";

/** Findings on the app as it is, each left for a fix of its own (e2e/README.md, "Known findings"): the
 *  message, and the room in pixels the text has where it is found, by font, draw and place. A text with
 *  less room than that is cut worse than the finding says, and is reported like anything new. Nothing here
 *  is a general allowance: a font, a draw or a place that is not listed gets no excuse, and each finding is
 *  handed to the one sweep that finds it. Take each away with its fix.
 *  The rooms under `liberation` are Apple's: that run cannot be had on a Mac, and a rehearsal of it with
 *  Arimo, which has Liberation's widths, found these with more room (the figures are narrower), and the
 *  others not at all. */
interface Finding { finding: RegExp; room: Partial<Record<Font, Partial<Record<Draw, Partial<Record<Place, number>>>>>> }
const KNOWN = {
  // A player's road gives the score what it needs and the opponent's name the rest. Beside the longest
  // scores of the finished draw that is less than the name. On the champion's road, "Kecmanović" beside
  // five sets with a tiebreak shows as "Kec…",
  roadFiveSets: {
    finding: /^CUT span\.road-who: "Kecmanović" \(\d+px in (\d+)px\)$/,
    room: {
      apple: { done: { se: 52, "tab, narrow card": 64 } },
      liberation: { done: { se: 52 } },
      dejavu: { done: { se: 44, small: 84, "tab, narrow card": 56 } },
    },
  },
  // and in a wide font "Zverev 2" beside four sets with one loses its seed.
  roadFourSets: {
    finding: /^CUT span\.road-who: "Zverev 2" \(\d+px in (\d+)px\)$/,
    room: { dejavu: { done: { se: 72 } } },
  },
  // On the road of the player with the longest name the fourth round is five sets, three of them with a
  // tiebreak: the longest score of the draw. "Auger-Aliassime 3" beside it is down to its first letter on
  // the smallest screen, and is cut on every screen whose card is under about 400px wide.
  roadThreeTiebreaks: {
    finding: /^CUT span\.road-who: "Auger-Aliassime 3" \(\d+px in (\d+)px\)$/,
    room: {
      apple: { done: { se: 21, small: 61, phone: 91, tab: 115, "tab, narrow card": 33, tabland: 121 } },
      liberation: { done: { se: 21, small: 61, phone: 91 } },
      dejavu: { done: { se: 22, small: 62, phone: 92, land: 144, tab: 116, "tab, narrow card": 34, tabland: 122 } },
    },
  },
  // A search suggestion on one line (a screen wider than 560px) holds the longest name of the draw in
  // Apple's font, and in a wide one ends it in an ellipsis: beside "In the fourth round" in the draw in
  // play, beside the longer "Out in the fourth round" in the finished one.
  suggestion: {
    finding: /^CUT span\.nm: "Alejandro Davidovich Fokina" \(\d+px in (\d+)px\)$/,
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
        /** One sweep of the page as it is now. `may` are the findings that are known in this state of the
         *  page: one of them is excused where its table says it is, and there it has to be found, or the
         *  excuse has outlived its fault and would hide the next one. */
        const sweep = async (state: string, ...may: Finding[]): Promise<void> => {
          const { found, narrowCard } = await page.evaluate(() => {
            const side = document.querySelector(".side")!;
            return {
              found: window.e2e.cutText(),
              narrowCard: Math.round(side.getBoundingClientRect().width) === 640 && !!side.querySelector(':scope > [data-region="card"] > *'),
            };
          });
          const place: Place = screen === "tab" && narrowCard ? "tab, narrow card" : screen;
          const known = may.flatMap(({ finding, room }) => {
            const atLeast = room[font]?.[draw]?.[place];
            return atLeast === undefined ? [] : [{ finding, atLeast }];
          });
          only(found, known, "cut text", state);
        };

        await open(page);
        await sweep("as opened");

        await press(page, page.locator('[data-action="find-player"]').locator("visible=true").first());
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
        await click(page, "path.arc", 3);
        await sweep("an arc pressed in the zoomed section");

        await click(page, '[data-dim="seed"]');
        await sweep("the seed list");
        // The top line of a player's card holds the name alone, and the champion's is a short one. The
        // longest name of the draw is a seed's, so its row in this list opens the card that has to hold it.
        await click(page, `.sp-row[data-player="${LONGEST}"]`);
        await expect(page.locator(".player-card h2"), "the card of the player with the longest name").toHaveText(LONGEST_NAME);
        await sweep("the card of the player with the longest name", KNOWN.roadThreeTiebreaks);
        await page.keyboard.press("Escape");
        await expect(page.locator(".player-card")).toHaveCount(0);
        await click(page, '[data-sort="elo"]');
        await sweep("the Elo list");
        await click(page, '[data-dim="country"]');
        await click(page, '[data-action="country"]', 1);
        await expect(page.locator(".ct-expand")).toHaveCount(1);
        await sweep("a nation's players");

        await press(page, page.locator('[data-action="toggle-help"]').locator("visible=true").first());
        await expect(page.locator(".help-sheet")).toBeVisible();
        const closed = page.locator(".help-sheet details:not([open]) > summary");
        while (await closed.count()) await press(page, closed.first());
        await sweep("Help, with every section open");
      });
    });
  }
}
