// Naming people: the tip that follows the pointer, the pinned player's card, and the centre pill.
import { nodeAt, roundAbbrev, type SunNode } from "../derive/bracket";
import { fromSide } from "../derive/insight";
import { birthFacts, surfaceElo, surname, surnameOf } from "../derive/player";
import { formatScheduled } from "../derive/schedule";
import type { PlayerTime } from "../derive/standings";
import { isInProgress, isUpcoming, type Match, type Snapshot } from "../model";
import { cardHead, escapeHtml, flagImg, formatDuration, seedTag } from "./html";

/** Everything the hover layer needs to name anyone on the wheel, fixed when the wheel is drawn. */
export interface CardModel {
  snap: Snapshot;
  tree: SunNode;
  nowSec: number;
  pinned: string | null;
  match: Match | null;       // selected: decides whether one path or both contenders' light up
  selectedArc: string | null; // its node in the tree: the two arcs that feed it are outlined on the wheel
}

/** What one match says about one of its players (or, undecided, about both): a sentence, then the score. */
function matchLines(s: Snapshot, m: Match, playerId: string | null, nowSec: number): string[] {
  const round = s.rounds[m.roundIndex]?.name ?? "";
  const { rival, won, score, slot } = fromSide(s, m, playerId, nowSec);
  const name = rival ? surname(rival.name) : "";
  if (won === null) {
    const state = isInProgress(m.status) ? m.status : slot ? formatScheduled(slot.start, slot.court, { nowSec })
      : isUpcoming(m.status) ? "not scheduled yet" : "over, result to follow"; // the live feed can't name who won a retirement
    return [`${round}: ${name ? `against ${name}, ` : ""}${state}`, score];
  }
  const how = m.status === "walkover" ? " by walkover" : "";
  return [`${round}: ${won ? "beat" : "lost to"} ${name}${how}`, score + (m.status === "retired" ? " (retired)" : "")];
}

const lines = (text: string[]): string => text.filter(Boolean).map((t) => `<p>${escapeHtml(t)}</p>`).join("");

/** The tip beside the pointer: who the arc is, and how the match of its ring went for them, or stands. An
 *  arc nobody has won yet names both contenders, never the predicted one. */
export function renderTip({ snap, tree, nowSec }: CardModel, arcId: string): string {
  const node = nodeAt(tree, arcId);
  if (!node) return "";
  const p = node.projected ? undefined : snap.players[node.occupant ?? ""];
  // the draw can know a winner before it lists them in their next match: then say how they got here
  const plays = (m: Match | undefined): boolean => !!m && !!p && (m.p1 === p.id || m.p2 === p.id);
  const m = plays(snap.matches[node.opens]) || !p ? snap.matches[node.opens] : snap.matches[node.matchId];
  if (!m) return "";
  if (!p) {
    const [a, b] = [surnameOf(snap, m.p1), surnameOf(snap, m.p2)];
    const title = a && b ? `${a} – ${b}` : a || b ? `${a || b} – to be decided` : "To be decided";
    return `<b>${escapeHtml(title)}</b>` + lines(matchLines(snap, m, null, nowSec));
  }
  return `<b>${flagImg(p.country, 11)} ${escapeHtml(p.name)}${seedTag(p.seed)}</b>` + lines(matchLines(snap, m, p.id, nowSec));
}

/** The pinned player: who they are, then their road through the draw — each row opens that match. */
export function renderPlayerCard(s: Snapshot, id: string, time: PlayerTime | undefined, nowSec: number): string {
  const p = s.players[id];
  const { age, birthday, birthdayNear } = birthFacts(p.birthdate, s.generatedAt);
  const elo = surfaceElo(p, s.tournament.surface);
  const facts: [string, string][] = [];
  if (p.seed != null) facts.push(["Seed", String(p.seed)]);
  if (p.ranking != null) facts.push(["Ranking", String(p.ranking)]);
  if (elo != null) facts.push([`${s.tournament.surface} Elo`, String(Math.round(elo))]);
  if (time?.sec) facts.push(["On court", formatDuration(time.sec) + (time.provisional ? "*" : "")]);
  if (age != null) facts.push(["Age", birthdayNear ? `${age} (birthday ${birthday})` : String(age)]);
  const road = Object.values(s.matches)
    .filter((m) => m.p1 === id || m.p2 === id)
    .sort((a, b) => b.roundIndex - a.roundIndex)
    .map((m) => {
      const { rival, won, score, slot } = fromSide(s, m, id, nowSec);
      const result = m.status === "walkover" ? "Walkover"
        : (score || (slot ? formatScheduled(slot.start, null, { nowSec }) : "")) + (m.status === "retired" ? " ret." : "");
      return `<li><button class="road${won ? " won" : ""}" data-action="open-match" data-match="${escapeHtml(m.id)}">` +
        `<span class="road-rd">${escapeHtml(roundAbbrev(m.roundIndex, s.rounds))}</span>` +
        `<span class="road-who">${flagImg(rival?.country ?? "", 10)} ${escapeHtml(rival ? surname(rival.name) : "To be decided")}${seedTag(rival?.seed)}</span>` +
        `<span class="road-score">${escapeHtml(result)}</span></button></li>`;
    }).join("");
  return (
    `<section class="card player-card" aria-label="${escapeHtml(p.name)}">` +
    cardHead(`${flagImg(p.country, 14, p.country)} ${escapeHtml(p.name)}`, "player") +
    `<dl class="facts">${facts.map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join("")}</dl>` +
    `<ol class="road-list" aria-label="Matches">${road}</ol></section>`
  );
}

/** Minimal finalist identity (flag + surname) holding the chart centre. Pointer-events pass through to
 *  the centre disc beneath (it opens the final). */
export function renderCenterId(iso3: string, name: string): string {
  if (!name) return "";
  return `<div class="center-id">${flagImg(iso3, 12)}<span>${escapeHtml(name)}</span></div>`;
}

/** Centre-pill fallback while a focused section has no known occupant yet: names the
 *  section instead of a player (same pill chrome, no flag). */
export function renderCenterSection(title: string): string {
  if (!title) return "";
  return `<div class="center-id center-sec"><span>${escapeHtml(title)}</span></div>`;
}
