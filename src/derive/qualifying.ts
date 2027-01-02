// The qualifying competition that fed the draw: one player's road through it, and the field as a whole.
import type { QualifyingMatch, QualifyingSide, Snapshot } from "../model";

/** A qualifying round in words. The last one is named for what it decides; an event plays two or three. */
export const qualifyingRoundName = (round: number, rounds: number): string =>
  round >= rounds ? "Final qualifying round" : `Qualifying round ${round}`;

/** One qualifying match as one of its two players met it. */
export interface QualifyingStep { match: QualifyingMatch; won: boolean; rival: QualifyingSide }

/** Someone of the qualifying field and their matches, the latest round first. */
export interface QualifyingEntrant { who: QualifyingSide; steps: QualifyingStep[] }

/** The same person across matches: by their place in the draw where they have one, else by name and country. */
const personKey = (side: QualifyingSide): string => side.id ?? `${side.name}|${side.country}`;

/** The matches of one person of the field, first round first. */
function stepsOf(q: QualifyingMatch[], key: string): QualifyingStep[] {
  const steps: QualifyingStep[] = [];
  for (const match of q) {
    if (personKey(match.winner) === key) steps.push({ match, won: true, rival: match.loser });
    else if (personKey(match.loser) === key) steps.push({ match, won: false, rival: match.winner });
  }
  return steps.sort((a, b) => a.match.round - b.match.round);
}

/** A main-draw player's qualifying matches, first round first: every one won for a qualifier, the last one
 *  lost for a lucky loser. Empty for a player who did not play qualifying, or where there is no data. */
export const qualifyingRoad = (s: Snapshot, playerId: string): QualifyingStep[] =>
  (s.qualifying ? stepsOf(s.qualifying, playerId) : []);

export interface QualifyingField {
  qualifiers: QualifyingEntrant[];  // one per qualifying place: whoever won a final-round match, in the file's order
  luckyLosers: QualifyingEntrant[]; // lost in qualifying, and in the main draw all the same
  /** How many places the qualifying has, by its fullest round: a round of 64 matches, two rounds before
   *  the last, leaves 16. More than there are qualifiers while the final round is still being played. */
  places: number;
}

/** Who came out of qualifying, or null for a draw with no qualifying data. */
export function qualifyingField(s: Snapshot): QualifyingField | null {
  const q = s.qualifying;
  if (!q?.length) return null;
  const entrant = (who: QualifyingSide): QualifyingEntrant => ({ who, steps: stepsOf(q, personKey(who)).reverse() });
  const lucky = new Map<string, QualifyingSide>();
  for (const m of q) if (m.loser.id && s.players[m.loser.id]) lucky.set(m.loser.id, m.loser);
  const inRound = new Map<number, number>();
  for (const m of q) inRound.set(m.round, (inRound.get(m.round) ?? 0) + 1);
  return {
    qualifiers: q.filter((m) => m.round === m.rounds).map((m) => entrant(m.winner)),
    luckyLosers: [...lucky.values()].map(entrant),
    places: Math.max(...[...inRound].map(([round, n]) => Math.ceil(n / 2 ** (q[0].rounds - round)))),
  };
}
