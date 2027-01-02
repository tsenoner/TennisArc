// Naming people: the tip that follows the pointer, the pinned player's card, and the centre pill.
import type { ColorDim } from "../color";
import { nodeAt, roundAbbrev, type SunNode } from "../derive/bracket";
import { BYE_SLOT, fromSide, openSlotName } from "../derive/insight";
import { birthFacts, surfaceElo, surname, surnameOf } from "../derive/player";
import { formatScheduled } from "../derive/schedule";
import type { PlayerTime } from "../derive/standings";
import { ENTRY_WORDS, isBye, isInProgress, isPlayed, isUpcoming, type Match, type Snapshot } from "../model";
import { cardHead, escapeHtml, flagImg, formatDuration, seedTag, sentence } from "./html";
import { renderQualifyingRoad } from "./qualifying";
import { SHARE_BUTTON, SHARE_NOTE } from "./share";

/** Everything the hover layer needs to name anyone on the wheel, fixed when the wheel is drawn. */
export interface CardModel {
  snap: Snapshot;
  tree: SunNode;
  nowSec: number;
  pinned: string | null;
  match: Match | null;       // selected: decides whether one path or both contenders' light up
  lens: ColorDim;            // Nations lights a nation, and no path over it for a match still to come
  outline: string[];         // the arcs of the selected match's two players, outlined on the wheel
}

/** What one match says about one of its players (or, undecided, about both): a sentence, then the score. */
function matchLines(s: Snapshot, m: Match, playerId: string | null, nowSec: number): string[] {
  const round = s.rounds[m.roundIndex]?.name ?? "";
  if (isBye(m)) return [`${round}: bye`]; // nobody was beaten, and there is no score
  const { rival, won, score, slot } = fromSide(s, m, playerId, nowSec);
  const name = rival ? surname(rival) : "";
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
  const m = snap.matches[node.opens];
  if (!m) return "";
  if (node.bye) {
    // the empty line of a bye: one word, and who it lets through. Not two sides and a state, as a match has.
    const next = snap.rounds[m.roundIndex + 1]?.name.toLowerCase();
    const who = surnameOf(snap, node.bye);
    return `<b>${BYE_SLOT}</b>` + lines([who && next ? `${who} goes through to the ${next} without a match` : ""]);
  }
  if (!p) {
    const [a, b] = [surnameOf(snap, m.p1), surnameOf(snap, m.p2)];
    const title = a && b ? `${a} – ${b}` : a || b ? `${a || b} – to be decided` : "To be decided";
    return `<b>${escapeHtml(title)}</b>` + lines(matchLines(snap, m, null, nowSec));
  }
  return `<b>${flagImg(p.country, 11)} ${escapeHtml(p.name)}${seedTag(p)}</b>` + lines(matchLines(snap, m, p.id, nowSec));
}

/** The pinned player: who they are, then their road through the draw — each row opens that match. */
export function renderPlayerCard(s: Snapshot, id: string, time: PlayerTime | undefined, nowSec: number): string {
  const p = s.players[id];
  const { age, birthday, birthdayNear } = birthFacts(p.birthdate, s.generatedAt);
  const elo = surfaceElo(p, s.tournament.surface);
  const facts: [string, string][] = [];
  if (p.seed != null) facts.push(["Seed", String(p.seed)]);
  else if (p.entry) facts.push(["Entry", sentence(ENTRY_WORDS[p.entry])]);
  if (p.ranking != null) facts.push(["Ranking", String(p.ranking)]);
  if (elo != null) facts.push([`${s.tournament.surface} Elo`, String(Math.round(elo))]);
  if (time?.sec) facts.push(["On court", formatDuration(time.sec) + (time.provisional ? "*" : "")]);
  if (age != null) facts.push(["Age", birthdayNear ? `${age} (birthday ${birthday})` : String(age)]);
  const road = Object.values(s.matches)
    .filter((m) => m.p1 === id || m.p2 === id)
    .sort((a, b) => b.roundIndex - a.roundIndex)
    .map((m) => {
      // A bye is one plain row: the round, and the word. Nothing to open, nobody beaten, no score.
      if (isBye(m)) {
        return `<li><div class="road road-bye"><span class="road-rd">${escapeHtml(roundAbbrev(m.roundIndex, s.rounds))}</span>` +
          `<span class="road-who open">${BYE_SLOT}</span><span class="road-score"></span></div></li>`;
      }
      const { rival, won, score, slot } = fromSide(s, m, id, nowSec);
      // Who won is said, not only coloured: in words before the rival for a screen reader, and by the
      // weight of the score for the eye. A slot nobody holds yet says where its player comes from.
      const how = won === null ? (rival ? "against " : "") : won ? "beat " : "lost to ";
      const who = rival ? surname(rival) : openSlotName(s, m, m.p2 === id ? "p1" : "p2");
      const inPlay = won !== null || !isInProgress(m.status) ? "" : m.status === "live" ? "Live " : "Suspended ";
      const result = m.status === "walkover" ? "Walkover"
        : escapeHtml(inPlay + (score || (slot ? formatScheduled(slot.start, null, { nowSec }) : ""))) +
          (m.status === "retired" ? ` <span aria-hidden="true">ret.</span><span class="sr-only">retired</span>` : "");
      // How long it took, under the score: only a match that was played has a time, and only a measured
      // one or its estimate (the star, as on the total above) is shown. A walkover has none.
      const took = isPlayed(m.status) && m.durationSec != null
        ? `<span class="road-time"><span class="sr-only">in </span>${formatDuration(m.durationSec)}${m.durationProvisional ? "*" : ""}</span>` : "";
      return `<li><button class="road${won ? " won" : ""}" data-action="open-match" data-match="${escapeHtml(m.id)}">` +
        `<span class="road-rd">${escapeHtml(roundAbbrev(m.roundIndex, s.rounds))}</span>` +
        `<span class="road-who${rival ? "" : " open"}">${how ? `<span class="sr-only">${how}</span>` : ""}${flagImg(rival?.country ?? "", 10)} ${escapeHtml(who)}${seedTag(rival)}</span>` +
        `<span class="road-end"><span class="road-score">${result}</span>${took}</span></button></li>`;
    }).join("");
  return (
    `<section class="card player-card" aria-label="${escapeHtml(p.name)}">` +
    cardHead(`${flagImg(p.country, 14, p.country)} ${escapeHtml(p.name)}`, "player") +
    `<dl class="facts">${facts.map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join("")}</dl>` +
    renderQualifyingRoad(s, id) +
    `<ol class="road-list" aria-label="Matches">${road}</ol>` +
    `<div class="card-actions">${SHARE_BUTTON}${SHARE_NOTE}</div></section>`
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
