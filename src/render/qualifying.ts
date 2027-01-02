// Qualifying, in the two places it shows: a player's road through it on their card, and the list of who
// came out of it beside the wheel. Qualifying matches are not on the wheel, so their rows open nothing.
import { scoreLine } from "../derive/insight";
import { shortSurname, surname } from "../derive/player";
import { qualifyingField, qualifyingRoad, qualifyingRoundName, type QualifyingEntrant, type QualifyingStep } from "../derive/qualifying";
import type { QualifyingSide, Snapshot } from "../model";
import { escapeHtml, fitName, flagImg, formatDuration, icon, seedTag } from "./html";
import { playerRow } from "./panels";

/** A side's name, whole and with the shorter forms the page shows where the whole one does not fit: the
 *  family name, then a family name of several parts as a scoreboard writes it ("D-Fokina"). Spelt as the
 *  draw spells it for a player of the draw; most of the field is not in the draw, and for them the family
 *  name is worked out from the name alone. */
function nameOf(s: Snapshot, side: QualifyingSide): string {
  const p = side.id ? s.players[side.id] : undefined;
  const short = surname(p ?? side.name);
  return fitName(p?.name ?? side.name, short, shortSurname(short));
}

/** The number after a name here is the seed of the qualifying draw. */
const qualifyingSeed = (side: QualifyingSide): string => seedTag({ seed: side.seed, entry: null });

/** One qualifying match as a road row: the round, who it was against, then the score from this player's
 *  side and the time it took. Each set is a piece of its own: a score too long for its line (five sets with
 *  their tiebreaks, on a small phone) goes on to a second line between two sets, never inside one. As on
 *  the main road, a win is said in words for a screen reader and shown by the weight of the score. */
function stepRow(s: Snapshot, { match: m, won, rival }: QualifyingStep): string {
  const round = qualifyingRoundName(m.round, m.rounds);
  const result = m.status === "walkover" ? "Walkover"
    : scoreLine(m.score, won ? "p1" : "p2").split(" ").map((set) => `<span class="road-set">${escapeHtml(set)}</span>`).join(" ") +
      (m.status === "retired" ? ` <span aria-hidden="true">ret.</span><span class="sr-only">retired</span>` : "");
  const time = m.durationSec != null
    ? `<span class="road-time"><span class="sr-only"> in </span>${formatDuration(m.durationSec)}</span>` : "";
  return `<li><div class="road qual${won ? " won" : ""}">` +
    `<span class="road-rd"><span aria-hidden="true" title="${round}">Q${m.round}</span><span class="sr-only">${round}: </span></span>` +
    `<span class="road-line">` +
    `<span class="road-who"><span class="sr-only">${won ? "beat " : "lost to "}</span>${flagImg(rival.country, 10)}${nameOf(s, rival)}${qualifyingSeed(rival)}</span>` +
    `<span class="road-score"><span><span class="sr-only">, </span>${result}</span>${time}</span></span></div></li>`;
}

/** The pinned player's road through qualifying, first round first, set above their road through the main
 *  draw and named apart from it. "" for a player who played no qualifying (or a draw with no data): the
 *  card is then as it always was. */
export function renderQualifyingRoad(s: Snapshot, playerId: string): string {
  const steps = qualifyingRoad(s, playerId);
  if (!steps.length) return "";
  return `<h3 class="road-hd">Qualifying</h3>` +
    `<ol class="road-list qual-road" aria-label="Qualifying matches">${steps.map((step) => stepRow(s, step)).join("")}</ol>` +
    `<h3 class="road-hd">Main draw</h3>`;
}

const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The draw's qualifying, folded to one line until it is asked for: who took each qualifying place with
 *  the matches that won it (latest round first), then the lucky losers. A name picks that player on the
 *  wheel, as a seed's does. "" for a draw with no qualifying data. */
export function renderQualifyingPanel(s: Snapshot, open: boolean, pinned: string | null): string {
  const field = qualifyingField(s);
  if (!field) return "";
  const { qualifiers, luckyLosers, places } = field;
  // while the final round is being played the line says so: the ones listed are through, the rest are not yet known
  const came = qualifiers.length >= places ? count(qualifiers.length, "qualifier")
    : qualifiers.length ? `${qualifiers.length} of ${places} qualifiers so far` : "in progress";
  const toggle =
    `<button class="row ql-toggle" data-action="toggle-qualifying" aria-expanded="${open}">` +
    `<span class="ql-title">Qualifying</span>` +
    `<span class="ql-count">${came}${luckyLosers.length ? `, ${count(luckyLosers.length, "lucky loser")}` : ""}</span>` +
    `${icon("down")}</button>`;
  if (!open) return `<section class="panel qualifying">${toggle}</section>`;
  // A player's button has a key of its own: the same player has a row in the lens list below with the same
  // attributes, and after a press the page gives focus back to the first control that is "the same one".
  const block = ({ who, steps }: QualifyingEntrant): string => {
    const p = who.id ? s.players[who.id] : undefined;
    const name = `<span class="row-who">${flagImg(who.country, 11, who.country)}${nameOf(s, who)}${qualifyingSeed(who)}</span>`;
    return `<li class="ql-place">` +
      (p ? `<button ${playerRow(p.id, "row ql-who", pinned)} data-key="qualifying:${escapeHtml(p.id)}">${name}</button>` : `<div class="row ql-who">${name}</div>`) +
      `<ol class="road-list ql-steps" aria-label="Qualifying matches">${steps.map((step) => stepRow(s, step)).join("")}</ol></li>`;
  };
  return `<section class="panel qualifying">${toggle}` +
    `<ol class="ql-list" aria-label="Qualifiers">${qualifiers.map(block).join("")}</ol>` +
    (luckyLosers.length
      ? `<h3 class="ql-hd">Lucky losers</h3>` +
        `<p class="ql-note">Lost in qualifying, then took the place of a player who withdrew.</p>` +
        `<ol class="ql-list" aria-label="Lucky losers">${luckyLosers.map(block).join("")}</ol>`
      : "") +
    `</section>`;
}
