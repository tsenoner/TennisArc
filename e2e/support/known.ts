// Findings on the app as it is, each left for a fix of its own (e2e/README.md, "Known findings"), and how a
// check lets one through without letting anything else through with it.
import { expect } from "@playwright/test";

/** One known finding, in the words of the check that finds it. `atLeast` is for a text that is cut: the room
 *  it was found with, in pixels, which `finding` has to read as its first group ("... in (\d+)px"). With less
 *  room than that the text is cut worse than the finding says, and it is reported like anything new. */
export interface Known { finding: RegExp; atLeast?: number }

/** Hold what a check found against the findings known in this state of the page, on this screen. Anything
 *  that is not one of them fails as it always did, and so does one of them that has got worse. A known
 *  finding that was not found fails too, because an excuse that is left lying about hides the next fault of
 *  its kind; that can mean two things, and the message says both. */
export function only(found: string[], known: Known[], what: string, state: string): void {
  const excused = (line: string): boolean => known.some(({ finding, atLeast }) => {
    const m = finding.exec(line);
    return !!m && (atLeast === undefined || Number(m[1]) >= atLeast);
  });
  expect.soft(found.filter((line) => !excused(line)), `${what}, ${state}`).toEqual([]);
  expect.soft(known.filter(({ finding }) => !found.some((line) => finding.test(line))).map(({ finding }) => String(finding)),
    `known findings that were not found, ${state}. Either the fault is fixed (then take the excuse and its entry in e2e/README.md away), ` +
    "or the check has stopped seeing it and the fault may still be there in another form (then find out which before deleting anything)").toEqual([]);
}
