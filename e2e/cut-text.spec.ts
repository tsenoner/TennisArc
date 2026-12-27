// A sweep for text that is cut (by `overflow: hidden` or an ellipsis) or runs out of its box, through
// every state a visitor can put the page in: the lenses, the cards, the search, a zoomed section, Help.
// The draws carry the longest names of the tour (Auger-Aliassime, Davidovich Fokina), on purpose.
import type { Page } from "@playwright/test";
import { click, expect, open, press, test, wideFont } from "./support/app";
import { ALL_SCREENS, SCREENS, onScreen, type ScreenName } from "./support/viewports";

/** Findings on the app as it is, each left for a fix of its own (e2e/README.md, "Known findings"). An excuse
 *  is one kind of element with its text, handed to the one sweep that finds it, on the screens, the draw and
 *  the engine where it happens: never a general allowance. Take each away with its fix. */
const KNOWN = {
  // A player's road gives the score what it needs and the opponent's name the rest. Beside the longest
  // scores of the finished draw that is less than the name: "Kecmanović" beside five sets with a tiebreak
  // shows as "Kec…", and in a wide font "Zverev 2" beside four sets with one loses its seed.
  roadFiveSets: /^CUT span\.road-who: "Kecmanović" \(\d+px in \d+px\)$/,
  roadFourSets: /^CUT span\.road-who: "Zverev 2" \(\d+px in \d+px\)$/,
  // A search suggestion on one line (a screen wider than 560px) holds the longest name of the draw in
  // Apple's font, and in a wide one ends it in an ellipsis.
  suggestion: /^CUT span\.nm: "Alejandro Davidovich Fokina" \(\d+px in \d+px\)$/,
};

/** One sweep. `known` are the findings excused in this state of the page, here: each has to be found, or the
 *  excuse has outlived its fault and would hide the next one. */
async function sweep(page: Page, state: string, known: RegExp[] = []): Promise<void> {
  const found = await page.evaluate(() => window.e2e.cutText());
  expect.soft(found.filter((f) => !known.some((k) => k.test(f))), `cut text, ${state}`).toEqual([]);
  expect.soft(known.filter((k) => !found.some((f) => k.test(f))).map(String), `excuses for nothing, ${state}: take them away`).toEqual([]);
}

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
        // where the known findings are (README)
        const webkit = browserName === "webkit", wide = wideFont(browserName);
        const knownSuggestions = wide && (draw === "mid" ? ["land", "tab", "tabland", "lap", "desk"] : draw === "done" ? ["lap", "desk"] : []).includes(screen)
          ? [KNOWN.suggestion] : [];
        // (an upright tablet in WebKit: the card is 300px wide there, not the 382px it is in Chromium)
        const knownOnTheRoad = draw !== "done" ? [] : [
          ...(screen === "se" || (screen === "tab" && webkit) || (screen === "small" && wide) ? [KNOWN.roadFiveSets] : []),
          ...(screen === "se" && wide ? [KNOWN.roadFourSets] : []),
        ];

        await open(page);
        await sweep(page, "as opened");

        await press(page, page.locator('[data-action="find-player"]').locator("visible=true").first());
        await page.locator(".find-input").fill("a");
        await expect(page.locator(".find-opt").first()).toBeVisible();
        // a suggestion's name holds the typed letters in bold: a box with elements in it, judged all the same
        await expect(page.locator(".find-opt .nm b").first()).toBeVisible();
        await sweep(page, "the search, with suggestions", knownSuggestions);
        await page.keyboard.press("Enter"); // the first suggestion: their latest match goes on the card
        await expect(page.locator(".match-card")).toHaveCount(1);
        await sweep(page, "the match of a player found by name");
        await click(page, ".mc-name[data-player]");
        await expect(page.locator(".player-card")).toHaveCount(1);
        // The opponent's name has least room beside a long score. The finished draw's card is the champion's,
        // with a five-set match on the road: if the seed's draw ever has none, open a card that has.
        if (draw === "done") expect(await page.locator(".road-score").allInnerTexts(), "scores on the road, one of five sets")
          .toContainEqual(expect.stringMatching(/^(\S+ ){4}\S+$/));
        await sweep(page, "a player's card", knownOnTheRoad);
        await page.keyboard.press("Escape");
        await expect(page.locator(".player-card")).toHaveCount(0);
        await sweep(page, "the card closed again");

        await click(page, ".corner.tr");
        await expect(page.locator(".chart nav")).toHaveCount(1);
        await sweep(page, "zoomed in");
        await click(page, "path.arc", 3);
        await sweep(page, "an arc pressed in the zoomed section");

        await click(page, '[data-dim="seed"]');
        await sweep(page, "the seed list");
        await click(page, '[data-sort="elo"]');
        await sweep(page, "the Elo list");
        await click(page, '[data-dim="country"]');
        await click(page, '[data-action="country"]', 1);
        await expect(page.locator(".ct-expand")).toHaveCount(1);
        await sweep(page, "a nation's players");

        await press(page, page.locator('[data-action="toggle-help"]').locator("visible=true").first());
        await expect(page.locator(".help-sheet")).toBeVisible();
        const closed = page.locator(".help-sheet details:not([open]) > summary");
        while (await closed.count()) await press(page, closed.first());
        await sweep(page, "Help, with every section open");
      });
    });
  }
}
