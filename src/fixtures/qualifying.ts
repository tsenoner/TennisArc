// A small qualifying competition and a draw it fed, for the tests of everything that reads `Snapshot.qualifying`.
import type { QualifyingMatch, QualifyingSide, Snapshot } from "../model";
import { player } from "./entities";

const side = (name: string, id: string | null = null, seed: number | null = null): QualifyingSide => ({ id, name, country: "USA", seed });
const qm = (round: number, winner: QualifyingSide, loser: QualifyingSide, over: Partial<QualifyingMatch> = {}): QualifyingMatch =>
  ({ round, rounds: 3, winner, loser, status: "finished", score: [{ p1: 6, p2: 4 }, { p1: 6, p2: 3 }], durationSec: 4800, ...over });

/** Ann (in the draw as "7") wins three rounds; Dee (in the draw as "9") wins two and loses the last to Ann;
 *  Gus qualifies too, and the draw does not know him. */
export const QUALIFYING: QualifyingMatch[] = [
  qm(1, side("Ann Archer", "7", 3), side("Bea Bond")),
  qm(1, side("Dee Dunn", "9"), side("Eve Ellis", null, 19)),
  qm(1, side("Gus Gray"), side("Hal Hart")),
  qm(2, side("Ann Archer", "7", 3), side("Cy Cole"), { status: "walkover", score: null, durationSec: null }),
  qm(2, side("Dee Dunn", "9"), side("Fay Ford"), { status: "retired", score: [{ p1: 6, p2: 3 }, { p1: 2, p2: 0 }] }),
  qm(2, side("Gus Gray"), side("Ian Ives")),
  qm(3, side("Ann Archer", "7", 3), side("Dee Dunn", "9"), { score: [{ p1: 6, p2: 7, tb: 5 }, { p1: 6, p2: 4 }, { p1: 7, p2: 6, tb2: 8 }] }),
  qm(3, side("Gus Gray"), side("Jo Jay")),
];
export const drawWith = (qualifying?: QualifyingMatch[]): Snapshot => ({
  tour: "ATP", tournament: { slam: "wimbledon", name: "Wimbledon", year: 2025, surface: "Grass", drawSize: 128 },
  players: {
    "7": player("7", { name: "Ann Archer", country: "USA", entry: "Q" }),
    "9": player("9", { name: "Dee Dunn", country: "USA", entry: "LL" }),
    "1": player("1", { name: "Main One", country: "ITA", seed: 1 }),
  },
  matches: {}, rounds: [], generatedAt: "2025-07-14T00:00:00Z", ...(qualifying ? { qualifying } : {}),
} as unknown as Snapshot);
