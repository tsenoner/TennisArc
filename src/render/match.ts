// The match card: a scoreboard. Two player rows, one column per set, then what else is known about it.
import type { MatchInsight } from "../derive/insight";
import { surname } from "../derive/player";
import { formatScheduled } from "../derive/schedule";
import { otherSide, setTiebreak, setWinner, type SetScore, type Side } from "../model";
import { cardHead, escapeHtml, flagImg, formatDuration, icon, NEW_TAB, seedTag } from "./html";
import { SHARE_BUTTON, SHARE_NOTE } from "./share";

export interface MatchCardOptions {
  /** The section to drill into, "" to zoom back out, null for no button (matchCard in view.ts decides). */
  zoomTo: string | null;
  sofaUrl: string | null;
  nowSec: number;
}

/** What the current game reads while its points aren't known. controllers/points.ts fills them in. */
export const NO_POINTS = "–";

/** The card's top-right corner: what is happening, in one word where possible. */
function statusTag(ins: MatchInsight, nowSec: number): string {
  if (ins.status === "live") return `<span class="mc-state mc-live"><span class="live-dot" aria-hidden="true"></span>Live</span>`;
  if (ins.status === "suspended") return `<span class="mc-state mc-susp"><span class="pause" aria-hidden="true"></span>Suspended</span>`;
  if (ins.status === "walkover") return `<span class="mc-state">Walkover</span>`;
  if (ins.scheduled)
    return `<span class="mc-state mc-sched">${escapeHtml(formatScheduled(ins.scheduled.start, null, { nowSec }))}</span>`;
  return ins.durationSec != null && ins.winner ? `<span class="mc-state">${formatDuration(ins.durationSec)}</span>` : "";
}

/** One set for one side. The tiebreak number is the loser's points, so it sits on the loser's games:
 *  "7-6(5)" in the scoreboard's own form. A set cut short belongs to nobody. */
function setCell(score: SetScore[], i: number, side: Side): string {
  const set = score[i];
  const winner = setWinner(set);
  const loser = winner === otherSide(side) ? setTiebreak(score, i)?.loser : null;
  return `<td class="mc-set${winner === side ? " won" : ""}">${set[side]}${loser != null ? `<sup>${loser}</sup>` : ""}</td>`;
}

function playerRow(ins: MatchInsight, side: Side): string {
  const p = ins[side], name = escapeHtml(p.name);
  const won = ins.winner === side, lost = ins.winner === otherSide(side);
  const note = lost && ins.status === "retired" ? `<span class="mc-note">retired</span>` : "";
  return (
    `<tr class="${won ? "mc-won" : lost ? "mc-lost" : ""}">` +
    `<th scope="row"><span class="mc-who"><span>${flagImg(p.country, 14, p.country)}</span>` +
    (p.id ? `<button class="mc-name" data-action="player" data-player="${escapeHtml(p.id)}">${name}</button>` : `<span class="mc-name">${name}</span>`) +
    seedTag(p.seed) +
    (ins.live?.serving === side ? `<span class="mc-serve" role="img" aria-label="serving"></span>` : "") +
    (won ? `<span class="mc-tick" role="img" aria-label="winner"></span>` : "") + note +
    `</span></th>` +
    (ins.score ?? []).map((_, i, all) => setCell(all, i, side)).join("") +
    // the current game, written IN PLACE by controllers/points.ts (data-side addressing)
    (ins.live
      ? `<td class="mc-game"><span class="mc-chip" data-side="${side}" hidden></span><span class="mc-pts" data-side="${side}">${NO_POINTS}</span></td>` : "") +
    `</tr>`
  );
}

/** A two-sided count: the numbers either side of their name, over a bar split in the same proportion. */
function statRow(label: string, v: [number, number] | null): string {
  if (!v) return "";
  const total = v[0] + v[1];
  const share = total ? Math.round((v[0] / total) * 100) : 50;
  return `<div class="mc-stat"><dt>${label}</dt><dd>${v[0]}</dd><dd>${v[1]}</dd>` +
    `<span class="bar" aria-hidden="true"><i style="width:${share}%"></i></span></div>`;
}

/** What the ratings expected, in a sentence — and whether it happened. */
function favouriteLine(ins: MatchInsight): string {
  if (!ins.favourite) return "";
  const { side, pct } = ins.favourite;
  const text = `${surname(ins[side].name)} ${ins.winner ? "was" : "is"} the ${pct}% favourite on ${ins.surface.toLowerCase()} Elo.`;
  return `<p class="mc-fav">${ins.upset ? "<b>Upset.</b> " : ""}${escapeHtml(text)}</p>`;
}

/** The selected match. Everything is on the card: it has its own place beside (or below) the wheel, so
 *  there is nothing to expand, and opening it never moves or covers the draw. */
export function renderMatchCard(ins: MatchInsight, { zoomTo, sofaUrl, nowSec }: MatchCardOptions): string {
  const when = ins.scheduled
    ? `<p class="mc-when">${ins.scheduled.resume ? "Resumes" : "Starts"} ${escapeHtml(formatScheduled(ins.scheduled.start, ins.scheduled.court, { nowSec, full: true }))}. Times can change.</p>`
    : "";
  // A live clock would be up to a refresh behind, so it is only shown once play has stopped; "about" marks
  // a finished match whose time is an estimate until the measured minutes arrive.
  const facts = ins.durationSec != null && ins.winner && ins.durationProvisional
    ? [`About ${formatDuration(ins.durationSec)}`, ...ins.badges] : ins.badges;
  const stats = statRow("Aces", ins.aces) + statRow("Double faults", ins.doubleFaults);
  const zoom = zoomTo === null ? ""
    : `<button class="btn" data-key="zoom" data-action="focus" data-id="${escapeHtml(zoomTo)}">${icon(zoomTo ? "zoomIn" : "zoomOut")}${zoomTo ? "Zoom in here" : "Zoom out"}</button>`;
  const link = sofaUrl
    ? `<a class="btn" href="${escapeHtml(sofaUrl)}" ${NEW_TAB}>SofaScore${icon("external")}</a>` : "";
  return (
    `<section class="card match-card" aria-label="${escapeHtml(`${ins.roundName}: ${ins.p1.name} against ${ins.p2.name}`)}">` +
    cardHead(escapeHtml(ins.roundName), "match", statusTag(ins, nowSec)) +
    `<table class="mc-score"><tbody>${playerRow(ins, "p1")}${playerRow(ins, "p2")}</tbody></table>` +
    when + favouriteLine(ins) +
    (facts.length ? `<p class="mc-facts">${escapeHtml(facts.join(", "))}</p>` : "") +
    (stats ? `<dl class="mc-stats">${stats}</dl>` : "") +
    `<div class="card-actions">${zoom}${SHARE_BUTTON}${link}${SHARE_NOTE}</div>` +
    `</section>`
  );
}
