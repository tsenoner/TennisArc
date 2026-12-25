// Naming people: the tip that follows the pointer, the pinned player's card, and the centre pill.
import { scoreLine } from "../derive/insight";
import { birthFacts, surfaceElo, surname } from "../derive/player";
import { formatScheduled, scheduledInfo } from "../derive/schedule";
import type { PlayerTime } from "../derive/standings";
import { winnerId, type Match, type Snapshot } from "../model";
import { roundAbbrev } from "../derive/bracket";
import { escapeHtml, flagImg, formatDuration, icon } from "./html";

/** Everything the hover layer needs to name anyone on the wheel, fixed when the wheel is drawn. */
export interface CardModel {
  snap: Snapshot;
  nowSec: number;
  pinned: string | null;
  match: Match | null;       // selected: decides whether one path or both contenders' light up
}

const nameOf = (s: Snapshot, id: string | null): string => (id && s.players[id] ? surname(s.players[id].name) : "");

/** What one match says about one of its players (or, undecided, about both): a sentence, then the score. */
function matchLines(s: Snapshot, m: Match, playerId: string | null, nowSec: number): string[] {
  const round = s.rounds[m.roundIndex]?.name ?? "";
  if (winnerId(m) === null) {
    const slot = scheduledInfo(m, nowSec, s.tournament.slam);
    const state = m.status === "live" || m.status === "suspended" ? m.status : slot ? formatScheduled(slot.start, slot.court, { nowSec }) : "not scheduled yet";
    const rival = playerId ? nameOf(s, m.p1 === playerId ? m.p2 : m.p1) : "";
    return [`${round}: ${rival ? `against ${rival}, ` : ""}${state}`, scoreLine(m.score, m.p2 === playerId ? "p2" : "p1")];
  }
  const me = m.p1 === playerId ? "p1" : "p2";
  const won = m.winner === me;
  const rival = nameOf(s, me === "p1" ? m.p2 : m.p1);
  const how = m.status === "walkover" ? " by walkover" : "";
  return [`${round}: ${won ? "beat" : "lost to"} ${rival}${how}`, scoreLine(m.score, me) + (m.status === "retired" ? " (retired)" : "")];
}

const lines = (text: string[]): string => text.filter(Boolean).map((t) => `<span>${escapeHtml(t)}</span>`).join("");

/** The tip beside the pointer: who the arc is, and what happened there. An arc nobody has won yet
 *  (`undecided`) names both contenders, never the predicted one. */
export function renderTip({ snap, nowSec }: CardModel, playerId: string | null, matchId: string | undefined, undecided: boolean): string {
  const m = matchId ? snap.matches[matchId] : undefined;
  if (m && undecided) {
    const [a, b] = [nameOf(snap, m.p1), nameOf(snap, m.p2)];
    const title = a && b ? `${a} – ${b}` : a || b ? `${a || b} – to be decided` : "To be decided";
    return `<b>${escapeHtml(title)}</b>` + lines(matchLines(snap, m, null, nowSec));
  }
  const p = playerId ? snap.players[playerId] : undefined;
  if (!p) return "";
  return `<b>${flagImg(p.country, 11)} ${escapeHtml(p.name)}${p.seed != null ? ` <i>${p.seed}</i>` : ""}</b>` +
    (m ? lines(matchLines(snap, m, p.id, nowSec)) : "");
}

/** The pinned player: who they are, then their road through the draw — each row opens that match. */
export function renderPlayerCard(s: Snapshot, id: string, time: PlayerTime | undefined, nowSec: number): string {
  const p = s.players[id];
  if (!p) return "";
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
      const me = m.p1 === id ? "p1" : "p2";
      const rivalId = me === "p1" ? m.p2 : m.p1;
      const rival = rivalId ? s.players[rivalId] : undefined;
      const slot = scheduledInfo(m, nowSec, s.tournament.slam);
      const result = m.status === "walkover" ? "Walkover"
        : (scoreLine(m.score, me) || (slot ? formatScheduled(slot.start, null, { nowSec }) : "")) + (m.status === "retired" ? " ret." : "");
      const tone = winnerId(m) === null ? "" : m.winner === me ? " won" : " lost";
      return `<li><button class="road${tone}" data-action="open-match" data-match="${escapeHtml(m.id)}">` +
        `<span class="road-rd">${escapeHtml(roundAbbrev(m.roundIndex, s.rounds))}</span>` +
        `<span class="road-who">${flagImg(rival?.country ?? "", 10)} ${escapeHtml(rival ? surname(rival.name) : "To be decided")}${rival?.seed != null ? ` <i>${rival.seed}</i>` : ""}</span>` +
        `<span class="road-score">${escapeHtml(result)}</span></button></li>`;
    }).join("");
  return (
    `<section class="card player-card" aria-label="${escapeHtml(p.name)}">` +
    `<div class="card-hd"><h2>${flagImg(p.country, 14, p.country)} ${escapeHtml(p.name)}</h2>` +
    `<button class="icon-btn card-close" data-action="close-card" aria-label="Close player">${icon("close")}</button></div>` +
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
