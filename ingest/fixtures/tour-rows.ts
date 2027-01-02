import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Snapshot, Tour } from "../../src/model";
import { KNOCKOUT_ROUNDS, type TourEvent, type TourRow, type TourSide } from "../tour-rows";

/** A season file of ingest/fixtures/tour, as text: real rows, cut down to a few events. */
export const fixture = (name: string): string => readFileSync(fileURLToPath(new URL(`./tour/${name}`, import.meta.url)), "utf8");

/** A result row with only what a test cares about filled in. */
export function row(round: string, winner: Partial<TourSide> & { id: string }, loser: Partial<TourSide> & { id: string }, over: Partial<TourRow> = {}): TourRow {
  const side = (s: Partial<TourSide> & { id: string }): TourSide =>
    ({ name: s.id, seed: null, entry: null, ioc: "FRA", rank: null, ...s });
  return {
    tourneyId: "2026-1", tourneyName: "Testville", surface: "Hard", drawSize: null, indoor: false, level: "250", date: 20260105,
    matchNum: 0, round, bestOf: 3, score: "6-4 6-4", minutes: 90, winner: side(winner), loser: side(loser),
    aces: null, doubleFaults: null, ...over,
  };
}

export const event = (rows: TourRow[], over: Partial<TourEvent> = {}): TourEvent =>
  ({ tour: "ATP" as Tour, year: 2026, slug: "testville", name: "Testville", tier: "250", tourneyId: "2026-1", rows, ...over });

/** A published draw as the result rows a season file would hold for it: every decided match with two
 *  players, as winner and loser, and nothing about where it sat on the sheet. Rows come out in a scrambled
 *  but fixed order, so nothing downstream can lean on the order the snapshot stored them in. */
export function rowsOfSnapshot(snap: Snapshot): TourRow[] {
  const codes = KNOCKOUT_ROUNDS.slice(KNOCKOUT_ROUNDS.length - snap.rounds.length);
  const rows: TourRow[] = [];
  for (const m of Object.values(snap.matches)) {
    if (!m.winner || !m.p1 || !m.p2) continue;
    const side = (id: string): Partial<TourSide> & { id: string } => {
      const p = snap.players[id];
      return { id, name: p.name, seed: p.seed, entry: p.entry, ioc: p.country, rank: p.ranking };
    };
    const [w, l] = m.winner === "p1" ? [m.p1, m.p2] : [m.p2, m.p1];
    rows.push(row(codes[m.roundIndex], side(w), side(l), { matchNum: rows.length }));
  }
  return rows.sort((a, b) => (a.winner.id + a.round < b.winner.id + b.round ? -1 : 1));
}

/** Each player's line on the sheet, 1-based: two lines per first-round match, p1 above p2. */
export function linesOf(snap: Snapshot): Map<string, number> {
  const lines = new Map<string, number>();
  for (const m of Object.values(snap.matches)) {
    if (m.roundIndex !== 0) continue;
    if (m.p1) lines.set(m.p1, m.slot * 2 + 1);
    if (m.p2) lines.set(m.p2, m.slot * 2 + 2);
  }
  return lines;
}
