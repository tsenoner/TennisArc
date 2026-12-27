// A start is one moment, and the card of a match still to come says what a clock on the visitor's wall will
// show then. The unit tests run in UTC (vite.config.ts), where a time written in UTC and one written in the
// visitor's zone are the same, so the browser is the one place that can tell them apart. Twice: in the
// suite's own zone, London in summer, an hour ahead of UTC, and in one 12¾ hours ahead, where the same start
// is at another hour, at other minutes, and on the next day.
import { click, expect, open, test } from "./support/app";
import { NOW_MS, PLAYERS, served } from "./support/draws";
import { SCREENS, onScreen } from "./support/viewports";

/** The matches of the draw in play that are still to come today, each with the start the draw gives it:
 *  read from the draw the page is served, not kept here as numbers. */
const DRAW = served("mid").snapshot!;
const TO_COME = Object.values(DRAW.matches).flatMap((match) =>
  match.status === "scheduled" && match.scheduledStart != null && match.p1 && match.p2
    ? [{ id: match.id, start: match.scheduledStart * 1000, card: `${DRAW.rounds[match.roundIndex].name}: ${PLAYERS[match.p1]} against ${PLAYERS[match.p2]}` }]
    : []);

/** The day a moment is on in a zone, as that day's midnight in UTC: two of them are whole days apart. */
const dayIn = (moment: number, zone: string): number => {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(moment);
  const part = (type: string): number => Number(parts.find((p) => p.type === type)!.value);
  return Date.UTC(part("year"), part("month") - 1, part("day"));
};

/** A start as the card says it to a visitor in a zone, on the day the suite's clock is at: "Today 16:00",
 *  "Tomorrow 03:45". (A start further off has its weekday for a word; the draw has none to come that far.) */
const said = (start: number, zone: string): string => {
  const days = Math.round((dayIn(start, zone) - dayIn(NOW_MS, zone)) / 86_400_000);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hour12: false }).format(start);
  return `${["Today", "Tomorrow"][days] ?? `${days} days on,`} ${time}`;
};

for (const zone of ["Europe/London", "Pacific/Chatham"]) {
  test.describe(`phone, mid, in ${zone}`, () => {
    test.use({ ...onScreen(SCREENS.phone), draw: "mid", timezoneId: zone });

    test("the card of a match still to come says when it starts, in the visitor's zone", async ({ page }) => {
      // what this is here for: if the draw the suite winds back changes, keep matches to come today in it
      expect(TO_COME.length, "matches of the draw in play that are still to come today").toBeGreaterThan(0);
      await open(page);
      expect(await page.evaluate(() => new Intl.DateTimeFormat().resolvedOptions().timeZone), "the zone the browser is in").toBe(zone);
      const card = page.locator(".match-card");
      for (const { id, start, card: label } of TO_COME) {
        await click(page, `path.arc[data-match="${id}"]`);
        await expect(card, `the card that a press on the arc of match ${id} brings`).toHaveAttribute("aria-label", label, { timeout: 15_000 });
        await expect(card.locator(".mc-state"), `when the card says the match starts (${label}; ${new Date(start).toISOString()}), to a visitor in ${zone}`)
          .toHaveText(said(start, zone), { timeout: 15_000 });
      }
    });
  });
}
