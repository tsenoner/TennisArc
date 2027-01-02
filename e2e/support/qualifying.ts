// A qualifying competition for the suite's draw. The seed in public/data has none (the backfill that writes
// it is run on the published data, not on the seed), so one is made here for the players the draw itself
// marks as qualifiers and lucky losers, and handed to the page with the draw, in place of the file.
import { readFileSync } from "node:fs";
import type { BrowserContext } from "@playwright/test";
import type { QualifyingMatch, QualifyingSide, SetScore, Snapshot } from "../../src/model";
import { SNAPSHOT } from "./draws";

const seed = (): Snapshot =>
  JSON.parse(readFileSync(new URL(`../../public/data/${SNAPSHOT}`, import.meta.url), "utf8")) as Snapshot;

/** Opponents the main draw does not hold: short names and the longest kind, some of them seeded. */
const RIVALS = [
  "Jo Li", "Maximilian Oberleitner-Hartmann", "Ana Sofia Fernandez de la Vega", "Tom Hale", "Giovanni Battista Pellegrino",
  "Ki Woo", "Alexander-Sebastian von Hohenberg", "Sam Reed",
];
const COUNTRIES = ["USA", "DEU", "ESP", "GBR", "ITA", "KOR", "AUT", "AUS"];

const SETS: SetScore[][] = [
  [{ p1: 6, p2: 4 }, { p1: 6, p2: 3 }],
  [{ p1: 7, p2: 6, tb2: 5 }, { p1: 6, p2: 7, tb: 4 }, { p1: 7, p2: 6, tb2: 8 }],
  // the final round of the men's qualifying at Wimbledon is over five sets: the longest score a row holds
  [{ p1: 6, p2: 7, tb: 5 }, { p1: 7, p2: 6, tb2: 4 }, { p1: 6, p2: 7, tb: 8 }, { p1: 7, p2: 6, tb2: 3 }, { p1: 7, p2: 5 }],
];

function build(): { snapshot: Snapshot; qualifiers: string[]; luckyLosers: string[] } {
  const snapshot = seed();
  const entered = (entry: string): string[] => Object.values(snapshot.players).filter((p) => p.entry === entry).map((p) => p.id).sort();
  const qualifiers = entered("Q"), luckyLosers = entered("LL");
  const inDraw = (id: string, seedNo: number | null = null): QualifyingSide =>
    ({ id, name: snapshot.players[id].name, country: snapshot.players[id].country, seed: seedNo });
  let n = 0;
  const rival = (): QualifyingSide => {
    const i = n++;
    return { id: null, name: RIVALS[i % RIVALS.length], country: COUNTRIES[i % COUNTRIES.length], seed: i % 3 === 0 ? 17 + (i % 16) : null };
  };
  const match = (round: number, winner: QualifyingSide, loser: QualifyingSide, i: number): QualifyingMatch => {
    const walkover = round === 1 && i % 7 === 2, retired = round === 2 && i % 5 === 1;
    return {
      round, rounds: 3, winner, loser,
      status: walkover ? "walkover" : retired ? "retired" : "finished",
      score: walkover ? null : retired ? [{ p1: 6, p2: 3 }, { p1: 2, p2: 0 }] : SETS[round === 3 ? 2 - (i % 2) : (i + round) % 2],
      durationSec: walkover ? null : 60 * (58 + ((i * 37 + round * 53) % 190)),
    };
  };
  const qualifying: QualifyingMatch[] = [];
  qualifiers.forEach((id, i) => {
    const who = inDraw(id, i < 8 ? i + 1 : null);
    // the first qualifiers win their place from the players who got in as lucky losers
    const last = luckyLosers[i] ? inDraw(luckyLosers[i]) : rival();
    qualifying.push(match(1, who, rival(), i), match(2, who, rival(), i), match(3, who, last, i));
  });
  luckyLosers.forEach((id, i) => qualifying.push(match(1, inDraw(id), rival(), i + 3), match(2, inDraw(id), rival(), i + 3)));
  snapshot.qualifying = qualifying.sort((a, b) => a.round - b.round);
  return { snapshot, qualifiers, luckyLosers };
}

/** The draw with its qualifying, and who came through it: the draw's own qualifiers and lucky losers, by id. */
export const QUALIFYING = build();

/** Hand the page the draw with its qualifying, in place of the file. Where a run rehearses a font
 *  (support/app.ts), the draw is held back until the font is in, as every other file of the data is. */
export async function serveQualifying(context: BrowserContext): Promise<void> {
  await context.route(`**/data/${SNAPSHOT}`, async (route) => {
    if (process.env.E2E_FONT_DIR)
      await route.request().frame().waitForFunction(() => (window as unknown as { e2eFont?: boolean }).e2eFont === true);
    await route.fulfill({ json: QUALIFYING.snapshot });
  });
}
