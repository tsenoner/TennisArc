// The smallest valid Player and Match, for tests that only care about a field or two.
import type { Match, Player } from "../model";

export const player = (id: string, over: Partial<Player> = {}): Player => ({
  id, name: id, country: "", seed: null, entry: null, ranking: null, sofaSlug: null, elo: null, birthdate: null, ...over,
});

export const match = (over: Partial<Match> = {}): Match => ({
  id: "0-0", roundIndex: 0, slot: 0, nextMatchId: null, p1: "a", p2: "b",
  status: "scheduled", winner: null, score: null, live: null, durationSec: null, durationProvisional: false,
  sofaEventId: null, sofaCustomId: null, stats: null, ...over,
});
