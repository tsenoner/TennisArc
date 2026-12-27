// Findings on the app as it is, each left for a fix of its own (e2e/README.md, "Known findings"), and how a
// check lets one through without letting anything else through with it.
import { expect, test } from "@playwright/test";

/** One known finding, in the words of the check that finds it. `atLeast` pins how bad it is: a number the
 *  finding's message carries, which `finding` has to read as its first group. For a text that is cut that is
 *  the room it was found with ("... in (\d+)px"); for a corner of the wheel the square it takes a press in;
 *  for a tip under a finger how far the finger is from the screen's edge. With less than that the fault is
 *  worse than the finding says, and it is reported like anything new. */
export interface Known { finding: RegExp; atLeast?: number }

/** A finding with the number it is pinned at wherever it is known: a table by font, draw and place, as the
 *  file that keeps it needs. */
export interface Pinned<Where> { finding: RegExp; room: Where }

/** The findings that are known where a run is. `at` reads a finding's table for this run's font, draw and
 *  place, and gives the number it is pinned at there. Where the table has nothing, there is no excuse. */
export const pinned = <Where>(may: Pinned<Where>[], at: (room: Where) => number | undefined): Known[] =>
  may.flatMap(({ finding, room }) => {
    const atLeast = at(room);
    return atLeast === undefined ? [] : [{ finding, atLeast }];
  });

/** The side column of a tablet held upright, as WebKit leaves it when a card comes or goes (README, Known
 *  findings, 7): 640px wide with a card in it, where its styles give it the screen's 804px, and 804px wide
 *  once the card has gone, where they give 640px. Asked of `window.e2e.sideColumn()`, before anything lays
 *  the page out again. */
type Side = { width: number; card: boolean };
export const narrowCard = (side: Side): boolean => side.card && side.width === 640;
export const stillWide = (side: Side): boolean => !side.card && side.width === 804;

/** Hold what a check found against the findings known in this state of the page, on this screen. Anything
 *  that is not one of them fails as it always did, and so does one of them that has got worse. A known
 *  finding that was not found fails too, because an excuse that is left lying about hides the next fault of
 *  its kind; that can mean two things, and the message says both. What was excused is in the report, as an
 *  annotation on the test; one that is pinned at a number is also in the log of a CI run, because that
 *  number is the runner's own and can be read nowhere else. */
export function only(found: string[], known: Known[], what: string, state: string): void {
  const excuse = (line: string): Known | undefined => known.find(({ finding, atLeast }) => {
    const m = finding.exec(line);
    return !!m && (atLeast === undefined || Number(m[1]) >= atLeast);
  });
  const { annotations } = test.info();
  for (const line of found) {
    const by = excuse(line);
    // (once a test: the walk finds the same one in every state of the page)
    if (!by || annotations.some(({ description }) => description?.endsWith(line))) continue;
    annotations.push({ type: "known finding", description: `${state}: ${line}` });
    if (process.env.CI && by.atLeast !== undefined) console.log(`known finding, ${state}: ${line} (excused from ${by.atLeast})`);
  }
  expect.soft(found.filter((line) => !excuse(line)), `${what}, ${state}`).toEqual([]);
  expect.soft(known.filter(({ finding }) => !found.some((line) => finding.test(line))).map(({ finding }) => String(finding)),
    `known findings that were not found, ${state}. Either the fault is fixed (then take the excuse and its entry in e2e/README.md away), ` +
    "or the check has stopped seeing it and the fault may still be there in another form (then find out which before deleting anything)").toEqual([]);
}
