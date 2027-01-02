import type { EntryType, Match, MatchStatus, Player, Round, Snapshot, Tour } from "../src/model";
import { ENTRY_WORDS, PLACEHOLDER_TEAM_NAME, isUpcoming, roundNames } from "../src/model";

export interface TournamentMeta {
  tour: Tour; slam: string; name: string; year: number; surface: string;
  sofaUniqueTournamentId: number; sofaSeasonId: number; drawSize: number;
}

interface SofaParticipant {
  order: number; winner: boolean; teamSeed?: string;
  team: { id: number; name: string; slug: string; ranking?: number; nameCode?: string };
}
interface SofaBlock {
  finished: boolean; eventInProgress: boolean; order: number;
  participants: SofaParticipant[]; events?: number[];
  seriesStartDateTimestamp?: number;  // per-block scheduled start; a shared nominal round-day time on future rounds
}
export interface SofaCuptrees { cupTrees: { rounds: { description: string; blocks: SofaBlock[] }[] }[] }

function parseSeed(teamSeed?: string): { seed: number | null; entry: EntryType } {
  const text = teamSeed?.trim();
  if (!text) return { seed: null, entry: null };
  if (/^\d+$/.test(text)) return { seed: Number(text), entry: null };
  // The feed writes the codes of a draw sheet ("Q", "WC", "Alt"); anything else it puts there is not one.
  const code = text.toUpperCase();
  return { seed: null, entry: Object.hasOwn(ENTRY_WORDS, code) ? (code as EntryType) : null };
}

function blockStatus(b: SofaBlock, anyPresent: boolean): MatchStatus {
  if (b.eventInProgress) return "live";
  if (b.finished) return "finished";
  return anyPresent ? "scheduled" : "notstarted";
}

/** A participant is real unless its team is a SofaScore future-slot placeholder (name like
 *  "R64P3"/"Qf1"). Placeholders are treated as absent so they never become Players or occupy a
 *  match side — leaving the slot as a TBD null exactly like an unprovided participant. */
function realParticipant(p: SofaParticipant | undefined): SofaParticipant | undefined {
  return p && !PLACEHOLDER_TEAM_NAME.test(p.team.name) ? p : undefined;
}

/** The W a winner-of team's code starts with ("WQF3", "WSF1"). Such a team is nobody, as every placeholder
 *  is, but the match it stands in is a semifinal or the final, and SofaScore gives those a real
 *  provisional time and court a week out (derive/schedule.ts trusts them at any distance). */
const WINNER_OF_TEAM = /^W/i;

/** Whether a block's `order`-th side (1 = home, 2 = away) leaves the block's slot worth asking for: it is
 *  a real player, or a winner-of team. A team with a bare code ("R32P17", "Qf1") does not. */
function sideWithSlot(b: SofaBlock, order: number): boolean {
  const p = b.participants.find((p) => p.order === order);
  return !!p && (!!realParticipant(p) || WINNER_OF_TEAM.test(p.team.name));
}

/**
 * The SofaScore event ids whose per-event detail is worth fetching: every finished or in-progress
 * match, PLUS every scheduled match whose slot is published — an imminent match with BOTH sides real
 * players, or a semifinal or final still waiting for them behind winner-of teams — whose per-event
 * detail we still want (court, the freshest order-of-play time, live score/stats) — the coarse time for
 * every round now comes from the blocks' seriesStartDateTimestamp. A scheduled block still fed by a
 * bare slot code (name like "R32P17") is a far-future slot that only carries a nominal round-day
 * placeholder time, so its event is skipped to avoid a pointless network round-trip.
 */
export function collectEventIds(cup: SofaCuptrees): number[] {
  const ids: number[] = [];
  for (const tree of cup?.cupTrees ?? [])
    for (const round of tree.rounds ?? [])
      for (const b of round.blocks ?? []) {
        if (!Array.isArray(b.events) || b.events.length === 0) continue;
        const played = b.finished || b.eventInProgress;
        const published = !played && sideWithSlot(b, 1) && sideWithSlot(b, 2);
        if (played || published) ids.push(...b.events);
      }
  return [...new Set(ids)];
}

/** Convert a SofaScore cuptrees payload into our base Snapshot (no per-event detail yet). */
export function normalizeCuptrees(cup: SofaCuptrees, meta: TournamentMeta): Snapshot {
  const rounds = cup.cupTrees[0]?.rounds ?? [];
  const lastRound = rounds.length - 1;
  const players: Record<string, Player> = {};
  const matches: Record<string, Match> = {};
  const roundList: Round[] = [];

  const realSides = (m: Match): number => (m.p1 ? 1 : 0) + (m.p2 ? 1 : 0);

  rounds.forEach((round, roundIndex) => {
    const matchIds: string[] = [];
    for (const b of round.blocks) {
      const slot = b.order - 1;
      const id = `${roundIndex}-${slot}`;
      const home = realParticipant(b.participants.find((p) => p.order === 1));
      const away = realParticipant(b.participants.find((p) => p.order === 2));

      for (const p of [home, away]) {
        if (!p) continue;
        const pid = String(p.team.id);
        if (!players[pid]) {
          const { seed, entry } = parseSeed(p.teamSeed);
          players[pid] = {
            id: pid, name: p.team.name, country: "", seed, entry,
            ranking: p.team.ranking ?? null, sofaSlug: p.team.slug ?? null,
            elo: null, birthdate: null,
          };
        }
      }

      const winner = home?.winner ? "p1" : away?.winner ? "p2" : null;
      const status = blockStatus(b, !!home || !!away);
      const match: Match = {
        id, roundIndex, slot,
        nextMatchId: roundIndex < lastRound ? `${roundIndex + 1}-${Math.floor(slot / 2)}` : null,
        p1: home ? String(home.team.id) : null,
        p2: away ? String(away.team.id) : null,
        status, winner,
        // Coarse order-of-play tier: cuptrees carries seriesStartDateTimestamp on EVERY block, every
        // round — a real per-match time once the order of play is out, a shared nominal round-day time
        // on future placeholder rounds. Stamped only while unplayed; enrichMatch upgrades the imminent
        // matches to the precise per-event time (scheduledPrecise).
        scheduledStart: isUpcoming(status) ? b.seriesStartDateTimestamp : undefined,
        score: null, live: null, durationSec: null, durationProvisional: false,
        sofaEventId: b.events?.[0] ?? null, sofaCustomId: null, stats: null,
      };
      // A malformed payload can emit several blocks for one slot (the 2023 Australian Open snapshot
      // tripled 10 first-round slots, the extras carrying placeholder teams). Keep one entry per
      // slot, preferring the richest block so a real match is never clobbered by a placeholder one.
      const existing = matches[id];
      if (!existing) matchIds.push(id);
      if (!existing || realSides(match) > realSides(existing)) matches[id] = match;
    }
    matchIds.sort((a, b) => Number(a.split("-")[1]) - Number(b.split("-")[1]));
    roundList.push({ index: roundIndex, name: round.description, size: matchIds.length * 2, matchIds });
  });

  return {
    schemaVersion: 2, generatedAt: "", tour: meta.tour,
    tournament: {
      slam: meta.slam, name: meta.name, year: meta.year, surface: meta.surface,
      sofaUniqueTournamentId: meta.sofaUniqueTournamentId, sofaSeasonId: meta.sofaSeasonId, drawSize: meta.drawSize,
    },
    // The feed's own round names change with the season ("R64", "1/32", "Round of 64"): write the one set
    // the app reads them as, so no snapshot carries a spelling the next one doesn't (#205).
    players, matches, rounds: roundNames(roundList),
  };
}
