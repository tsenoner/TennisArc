// The match card: a scoreboard. Two player rows, one column per set, then what else is known about it.
import type { InsightSide, MatchInsight } from "../derive/insight";
import { surname } from "../derive/player";
import { formatScheduled } from "../derive/schedule";
import { setTiebreak, setWinner, type SetScore } from "../model";
import { escapeHtml, flagImg, formatDuration, icon } from "./html";

export interface MatchCardOptions {
  /** The section to drill into, "" to zoom back out, null for no button (matchCard in view.ts decides). */
  zoomTo: string | null;
  sofaUrl: string | null;
  nowSec: number;
}

type Side = "p1" | "p2";
const other = (s: Side): Side => (s === "p1" ? "p2" : "p1");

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
function setCell(set: SetScore, side: Side): string {
  const winner = setWinner(set);
  const loser = winner === other(side) ? setTiebreak(set)?.loser : null;
  return `<td class="mc-set${winner === side ? " won" : ""}">${set[side]}${loser != null ? `<sup>${loser}</sup>` : ""}</td>`;
}

function playerRow(ins: MatchInsight, side: Side): string {
  const p: InsightSide = ins[side];
  const won = ins.winner === side, lost = ins.winner === other(side);
  const seed = p.seed != null ? ` <span class="mc-seed">${p.seed}</span>` : "";
  const name = `<span class="nm-full">${escapeHtml(p.name)}</span><span class="nm-short">${escapeHtml(surname(p.name))}</span>`;
  const note = lost && ins.status === "retired" ? `<span class="mc-note">retired</span>` : "";
  return (
    `<tr class="${won ? "mc-won" : lost ? "mc-lost" : ""}">` +
    `<th scope="row"><span class="mc-who"><span class="mc-flag">${flagImg(p.country, 14, p.country)}</span>` +
    (p.id ? `<button class="mc-name" data-action="player" data-player="${escapeHtml(p.id)}">${name}</button>` : `<span class="mc-name">${name}</span>`) +
    seed +
    (ins.live?.serving === side ? `<span class="mc-serve" role="img" aria-label="serving"></span>` : "") +
    (won ? `<span class="mc-tick" role="img" aria-label="winner"></span>` : "") + note +
    `</span></th>` +
    (ins.score ?? []).map((set) => setCell(set, side)).join("") +
    // The current game. The 8s /api/pbp tick fills these IN PLACE (data-side addressing); a redraw resets
    // them to "–" and the tick (or the post-draw re-apply) restores the last known values.
    (ins.live
      ? `<td class="mc-game"><span class="mc-chip" data-side="${side}" hidden></span><span class="mc-pts" data-side="${side}">–</span></td>` : "") +
    `</tr>`
  );
}

/** A two-sided count: the numbers either side of their name, over a bar split in the same proportion. */
function statRow(label: string, v: [number, number] | null): string {
  if (!v) return "";
  const share = Math.round((v[0] / Math.max(1, v[0] + v[1])) * 100);
  return `<div class="mc-stat"><dt>${label}</dt><dd>${v[0]}</dd><dd>${v[1]}</dd>` +
    `<span class="mc-bar" aria-hidden="true"><i style="width:${v[0] + v[1] ? share : 50}%"></i></span></div>`;
}

/** What the ratings expected, in a sentence — and whether it happened. */
function favouriteLine(ins: MatchInsight): string {
  if (!ins.favourite) return "";
  const { side, pct } = ins.favourite;
  const surface = ins.surface.toLowerCase();
  if (ins.upset) {
    return `<p class="mc-fav upset"><b>Upset.</b> ${escapeHtml(surname(ins[side].name))} was the ${pct}% favourite on ${escapeHtml(surface)} Elo.</p>`;
  }
  return `<p class="mc-fav">${escapeHtml(surname(ins[side].name))} ${ins.winner ? "was" : "is"} the ${pct}% favourite on ${escapeHtml(surface)} Elo.</p>`;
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
    : `<button class="btn" data-action="focus" data-id="${escapeHtml(zoomTo)}">${icon(zoomTo ? "zoomIn" : "zoomOut")}${zoomTo ? "Zoom in here" : "Zoom out"}</button>`;
  const link = sofaUrl
    ? `<a class="btn" href="${escapeHtml(sofaUrl)}" target="_blank" rel="noopener noreferrer">SofaScore${icon("external")}</a>` : "";
  return (
    `<section class="card match-card" aria-label="${escapeHtml(`${ins.roundName}: ${ins.p1.name} against ${ins.p2.name}`)}">` +
    `<div class="card-hd"><h2>${escapeHtml(ins.roundName)}</h2>${statusTag(ins, nowSec)}` +
    `<button class="icon-btn card-close" data-action="close-card" aria-label="Close match">${icon("close")}</button></div>` +
    `<table class="mc-score"><tbody>${playerRow(ins, "p1")}${playerRow(ins, "p2")}</tbody></table>` +
    when + favouriteLine(ins) +
    (facts.length ? `<p class="mc-facts">${escapeHtml(facts.join(", "))}</p>` : "") +
    (stats ? `<dl class="mc-stats">${stats}</dl>` : "") +
    (zoom || link ? `<div class="card-actions">${zoom}${link}</div>` : "") +
    `</section>`
  );
}
