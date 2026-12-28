// Findings on the app as it is, each left for a fix of its own (e2e/README.md, "Known findings"), and how a
// check lets one through without letting anything else through with it.
import { expect, test } from "@playwright/test";

/** One known finding, in the words of the check that finds it, pinned by the numbers its message carries so
 *  that it cannot get worse unseen. `atLeast` is for a number that is worse when it is smaller, which
 *  `finding` has to read as a group named `least`: for a text that is cut the room it was found with
 *  ("... in (?<least>\d+)px"); for a corner of the wheel the square it takes a press in; for a tip
 *  under a finger how far the finger is from the screen's edge. `atMost` is for one that is worse when it is
 *  larger, read as the group named `most`: the width a cut text needs, how far a tip reaches under the
 *  finger. A finding with a number on the wrong side of its pin is worse than the finding says, and it is
 *  reported like anything new. So is one whose pattern has no group for its pin: it excuses nothing. */
export interface Known { finding: RegExp; atLeast?: number; atMost?: number }

/** A text that is known to be cut, with the two numbers it is pinned at: the room it has wherever it is
 *  known (`room`, a table by font, draw and place, as the file that keeps it needs) and the width it needs
 *  on one line (`needs`, by font: the same text is as wide on every screen). `finding` has to read the
 *  first as a group named `least` and the second as one named `most`: "(?<most>\d+)px in (?<least>\d+)px". */
export interface Pinned<Where, Font extends string> { finding: RegExp; room: Where; needs: Partial<Record<Font, number>> }

/** The findings that are known where a run is. `at` reads a finding's table for this run's font, draw and
 *  place, and gives the room it is pinned at there. Where the table has nothing, there is no excuse. Where
 *  it has a room, the text is excused with that room or more and with the width it needs in `font` or
 *  less: a text that needs more in the same room shows less of itself, and is reported like anything new. */
export const pinned = <Where, Font extends string>(may: Pinned<Where, Font>[], font: Font, at: (room: Where) => number | undefined): Known[] =>
  may.flatMap(({ finding, room, needs }) => {
    const atLeast = at(room), atMost = needs[font];
    if (atLeast === undefined) return [];
    if (atMost === undefined) throw new Error(`${finding} is excused in ${font} with ${atLeast}px of room, and has no width its text needs in that font to be pinned at`);
    return [{ finding, atLeast, atMost }];
  });

/** The side column of a tablet held upright, as WebKit leaves it when a card comes or goes (README, Known
 *  findings, 7): 640px wide with a card in it, where its styles give it the screen's 804px, and 804px wide
 *  once the card has gone, where they give 640px. Asked of `window.e2e.sideColumn()`, before anything lays
 *  the page out again. */
export type Side = { width: number; card: boolean };
export const narrowCard = (side: Side): boolean => side.card && side.width === 640;
export const stillWide = (side: Side): boolean => !side.card && side.width === 804;

/** Hold what a check found against the findings known in this state of the page, on this screen. Anything
 *  that is not one of them fails as it always did, and so does one of them that has got worse. A known
 *  finding that was not found fails too, because an excuse that is left lying about hides the next fault of
 *  its kind; that can mean two things, and the message says both. What was excused is in the report, as an
 *  annotation on the test; one that is pinned at a number is also in the log of a CI run, because that
 *  number is the runner's own and can be read nowhere else. */
export function only(found: string[], known: Known[], what: string, state: string): void {
  const excuse = (line: string): Known | undefined => known.find(({ finding, atLeast, atMost }) => {
    const m = finding.exec(line);
    return !!m && (atLeast === undefined || Number(m.groups?.least) >= atLeast)
      && (atMost === undefined || Number(m.groups?.most) <= atMost);
  });
  const { annotations } = test.info();
  for (const line of found) {
    const by = excuse(line);
    // (once a test: the walk finds the same one in every state of the page)
    if (!by || annotations.some(({ description }) => description?.endsWith(line))) continue;
    annotations.push({ type: "known finding", description: `${state}: ${line}` });
    if (process.env.CI && (by.atLeast !== undefined || by.atMost !== undefined))
      console.log(`known finding, ${state}: ${line} (excused from ${by.atLeast ?? "any"}, up to ${by.atMost ?? "any"})`);
  }
  expect.soft(found.filter((line) => !excuse(line)), `${what}, ${state}`).toEqual([]);
  expect.soft(known.filter(({ finding }) => !found.some((line) => finding.test(line))).map(({ finding }) => String(finding)),
    `known findings that were not found, ${state}. Either the fault is fixed (then take the excuse and its entry in e2e/README.md away), ` +
    "or the check has stopped seeing it and the fault may still be there in another form (then find out which before deleting anything)").toEqual([]);
}
