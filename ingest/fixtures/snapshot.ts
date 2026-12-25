import { match } from "../../src/fixtures/entities";
import type { Match, Snapshot, Tour } from "../../src/model";
import { writeSnapshot } from "../snapshots";

/** A minimal valid Snapshot: one decided final, no players, no rounds. */
export function snap(
  tour: Tour, year: number, slam: string, name: string, surface: string, generatedAt: string,
  finalOver: Partial<Match> = {},
): Snapshot {
  const final = match({ id: "0", status: "finished", winner: "p1", ...finalOver });
  return {
    schemaVersion: 2, generatedAt, tour,
    tournament: { slam, name, year, surface, sofaUniqueTournamentId: 1, sofaSeasonId: 1, drawSize: 128 },
    players: {}, matches: { "0": final }, rounds: [],
  };
}

/** Write a snapshot where reindex expects it: <dir>/slams/{year}/{file}. */
export const writeSnap = (dir: string, year: number, file: string, s: Snapshot): Promise<void> =>
  writeSnapshot(`slams/${year}/${file}`, s, dir);
