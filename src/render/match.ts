// The match card: a scoreboard. Two player rows, one column per set, then what else is known about it.
import type { MatchInsight } from "../derive/insight";
import { shortSurname } from "../derive/player";
import { slotWords } from "../derive/schedule";
import { isInProgress, isUpcoming, otherSide, setTiebreak, setWinner, type SetScore, type Side } from "../model";
import { cardHead, escapeHtml, fitName, flagImg, icon, mark, NEW_TAB, seedTag } from "./html";
import { SHARE_BUTTON, SHARE_NOTE } from "./share";

export interface MatchCardOptions {
  /** The section to zoom into, or null for no button (matchCard in view.ts decides). */
  zoomTo: string | null;
  sofaUrl: string | null;
  nowSec: number;
}

/** What the current game reads while its points aren't known. controllers/points.ts fills them in. */
export const NO_POINTS = "–";

/** "3h 46m", "1h 02m", "45m", "2h": a length of time as it is said. Past the hour the minutes keep two
 *  digits, so times set one under the other, or side by side, line up. */
const spoken = (sec: number): string => {
  const min = Math.round(sec / 60), h = Math.floor(min / 60), m = min % 60;
  return h ? `${h}h${m ? ` ${String(m).padStart(2, "0")}m` : ""}` : `${m}m`;
};

/** How the match stands, in words. Every state has some: the card never leaves it to a colour, a dot or a
 *  bare number. A live clock would be up to a refresh behind, so time on court is only said once play has
 *  stopped, and "about" marks one that is an estimate until the measured minutes arrive. */
export function matchState(ins: MatchInsight, nowSec: number): string {
  const took = ins.durationSec != null ? `, ${ins.durationProvisional ? "about " : ""}${spoken(ins.durationSec)}` : "";
  switch (ins.status) {
    case "live": {
      // the set being played: the open one, or the first before a game is on the board. Between two sets
      // (or after the last, until the result lands) there is none to name.
      const sets = ins.score ?? [], open = sets.length > 0 && setWinner(sets[sets.length - 1]) === null;
      return open || !sets.length ? `Live, set ${Math.max(1, sets.length)}` : "Live";
    }
    case "suspended":
      // today's slot needs only its time; any other day keeps its word
      return ins.scheduled
        ? `Suspended, resumes ${slotWords(ins.scheduled.start, nowSec).replace(/^Today /, "").replace(/^Tomorrow/, "tomorrow")}`
        : "Suspended";
    case "walkover": return "Walkover";
    case "bye": return "Bye, no match";
    case "retired": return `Retired${took}`;
    case "finished": return ins.winner ? `Final score${took}` : "Finished, result not known";
    default: return ins.scheduled ? slotWords(ins.scheduled.start, nowSec) : "Not scheduled yet";
  }
}

/** The state, with the mark that goes with it while play is on or paused (the words carry it alone). */
function stateTag(ins: MatchInsight, nowSec: number): string {
  const [tone, mark] = ins.status === "live" ? [" mc-live", `<span class="live-dot" aria-hidden="true"></span>`]
    : ins.status === "suspended" ? [" mc-susp", `<span class="pause" aria-hidden="true"></span>`]
    : [isUpcoming(ins.status) && ins.scheduled ? " mc-sched" : "", ""];
  return `<span class="mc-state${tone}">${mark}${escapeHtml(matchState(ins, nowSec))}</span>`;
}

/** One set for one side. The tiebreak number is the loser's points, so it sits on the loser's games:
 *  "7-6(5)" in the scoreboard's own form. A set cut short belongs to nobody. */
function setCell(score: SetScore[], i: number, side: Side): string {
  const set = score[i];
  const winner = setWinner(set);
  const loser = winner === otherSide(side) ? setTiebreak(score, i)?.loser : null;
  return `<td class="mc-set${winner === side ? " won" : ""}">${set[side]}${loser != null ? `<sup>${loser}</sup>` : ""}</td>`;
}

/** A match that stopped before its end: the word for the player who stopped, its short form on their row,
 *  and how the other one won. */
const ENDED_EARLY = {
  retired: { word: "retired", short: "ret.", by: "retirement" },
  walkover: { word: "walkover", short: "w/o", by: "walkover" },
} as const;

function playerRow(ins: MatchInsight, side: Side): string {
  const p = ins[side], name = escapeHtml(p.name);
  const won = ins.winner === side, lost = ins.winner === otherSide(side);
  // How it ended, where the winner's tick would be, on the row of the player who stopped. With the tick on
  // the other row, a retirement or a walkover never reads as an ordinary win; and the tick says how it was
  // won as well: it is the only mark on the winner's row.
  const early = ins.status === "retired" || ins.status === "walkover" ? ENDED_EARLY[ins.status] : null;
  const end = lost && early ? mark("mc-end", early.word, early.short) : "";
  // nothing was played in a walkover, so it has no set columns, whatever the feed sent along
  const score = ins.status === "walkover" ? [] : ins.score ?? [];
  return (
    `<tr class="${won ? "mc-won" : lost ? "mc-lost" : ""}">` +
    `<th scope="row"><span class="mc-who">` +
    // a slot nobody holds yet is text, said in full: where its player comes from, never a person to open
    (p.id
      // The name is there twice, whole and as the family name alone, and the row shows whichever fits
      // (.fit in base.css): five sets on a phone leave no room for a first name. A family name of several
      // parts may not fit there either, so it has a third form, the one the wheel falls back to as well:
      // "D-Fokina". The label is for a browser that reads generated text out: there the button would say
      // the family name twice.
      ? `<span>${flagImg(p.country, 14, p.country)}</span><button class="mc-name" data-action="player" data-player="${escapeHtml(p.id)}" aria-label="${name}">` +
        `${fitName(p.name, p.short, shortSurname(p.short))}</button>`
      : `<span class="mc-name mc-open">${name}</span>`) +
    seedTag(p) +
    (ins.live?.serving === side ? mark("mc-serve", "serving") : "") +
    (won ? mark("mc-tick", early ? `won by ${early.by}` : "won") : "") + end +
    `</span></th>` +
    score.map((_, i, all) => setCell(all, i, side)).join("") +
    // the current game, written IN PLACE by controllers/points.ts (data-side addressing)
    (ins.live
      ? `<td class="mc-game"><span class="mc-chip" data-side="${side}" hidden></span><span class="mc-pts" data-side="${side}">${NO_POINTS}</span></td>` : "") +
    `</tr>`
  );
}

/** How long each set took, under its column: a third row of the scoreboard, headed by what it holds, so a
 *  screen reader says "Minutes" before the figures as it says a player's name before their games. Whole
 *  minutes and nothing beside them, with the unit in the heading: two digits are no wider than a set's
 *  games, so the row makes no column wider and takes no room from the two names. (Written as "1h 04m" it
 *  took up to 12px a set, and names that fitted without the row were cut.) */
const timeRow = (ins: MatchInsight): string => (ins.setSec
  ? `<tr class="mc-times"><th scope="row">Minutes</th>${ins.setSec.map((sec) => `<td>${Math.round(sec / 60)}</td>`).join("")}</tr>` : "");

/** Where the match stands in each player's tournament: their time on court in the whole draw, through
 *  this match, or before it while it is still to come. The match's own length is in the state above; this
 *  is the sum it adds to. "about" marks a sum that leans on an estimate, as it does there. */
function courtLine(ins: MatchInsight): string {
  const court = ins.courtTime;
  if (!court) return "";
  // Each side is a piece of its own for the line to break between (.mc-court in card.css), and a time
  // never breaks at its space ("9h 05m").
  const sides = (["p1", "p2"] as const).flatMap((side) => {
    const t = court[side];
    if (!t) return [];
    const words = `${ins[side].short} ${t.provisional ? "about " : ""}${spoken(t.sec).replace(" ", "\u00a0")}`;
    return [`<span>${escapeHtml(words)}</span>`];
  });
  return `<p class="mc-court">${court.before ? "On court before this match" : "On court so far"}: ${sides.join(" · ")}</p>`;
}

/** A two-sided count: the numbers either side of their name, over a bar split in the same proportion. */
function statRow(label: string, v: [number, number] | null): string {
  if (!v) return "";
  const total = v[0] + v[1];
  const share = total ? Math.round((v[0] / total) * 100) : 50;
  return `<div class="mc-stat"><dt>${label}</dt><dd>${v[0]}</dd><dd>${v[1]}</dd>` +
    `<span class="bar" aria-hidden="true"><i style="width:${share}%"></i></span></div>`;
}

/** What the ratings expected, in one sentence, and whether a match played to its end went against them.
 *  (A retirement or a walkover is never an upset: matchInsight decides that.) */
function favouriteLine(ins: MatchInsight): string {
  if (!ins.favourite) return "";
  const { side, pct } = ins.favourite;
  const over = ins.winner !== null || !(isUpcoming(ins.status) || isInProgress(ins.status));
  const text = `${ins[side].short} ${over ? "was" : "is"} the ${pct}% favourite on ${ins.surface.toLowerCase()} Elo.`;
  return `<p class="mc-fav">${ins.upset ? "<b>Upset.</b> " : ""}${escapeHtml(text)}</p>`;
}

/** The selected match. Everything is on the card: it has its own place beside (or below) the wheel, so
 *  there is nothing to expand, and opening it never moves or covers the draw. */
export function renderMatchCard(ins: MatchInsight, { zoomTo, sofaUrl, nowSec }: MatchCardOptions): string {
  // the top line: which round (and where, when a court is known), then how it stands
  const round = ins.roundName + (ins.scheduled?.court ? `, ${ins.scheduled.court}` : "");
  const when = ins.scheduled ? `<p class="mc-when">Times can change.</p>` : "";
  const stats = statRow("Aces", ins.aces) + statRow("Double faults", ins.doubleFaults);
  const zoom = zoomTo === null ? ""
    : `<button class="btn" data-key="zoom" data-action="focus" data-id="${escapeHtml(zoomTo)}">${icon("zoomIn")}Zoom in here</button>`;
  const link = sofaUrl
    ? `<a class="btn" href="${escapeHtml(sofaUrl)}" ${NEW_TAB}>SofaScore${icon("external")}</a>` : "";
  return (
    `<section class="card match-card" aria-label="${escapeHtml(`${ins.roundName}: ${ins.p1.name} against ${ins.p2.name}`)}">` +
    cardHead(escapeHtml(round), "match", stateTag(ins, nowSec)) +
    `<table class="mc-score"><tbody>${playerRow(ins, "p1")}${playerRow(ins, "p2")}${timeRow(ins)}</tbody></table>` +
    courtLine(ins) + favouriteLine(ins) + when +
    (ins.badges.length ? `<p class="mc-facts">${escapeHtml(ins.badges.join(", "))}</p>` : "") +
    (stats ? `<dl class="mc-stats">${stats}</dl>` : "") +
    `<div class="card-actions">${zoom}${SHARE_BUTTON}${link}${SHARE_NOTE}</div>` +
    `</section>`
  );
}
