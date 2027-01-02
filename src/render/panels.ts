// The list beside the wheel: what a live draw has on (or who won a finished one), then the three lens lists:
// court time (most time on court, or the longest matches), seeds, nations. A player row pins that player; a
// match row opens that match.
import { roundAbbrev } from "../derive/bracket";
import { OPEN_SLOT, scoreLine } from "../derive/insight";
import { formatBirthday, surname } from "../derive/player";
import { scheduledInfo, slotWords } from "../derive/schedule";
import type { LeaderRow, LongMatchRow, NationRow, SeedProgress, TimeMode } from "../derive/standings";
import {
  isUndecidedInPlay, isUpcoming, otherSide, setTiebreak, setWinner, winnerId,
  type EloMeta, type Match, type Round, type SetScore, type Side, type Snapshot,
} from "../model";
import { escapeHtml, fitName, flagImg, formatDuration, seedTag, segBtn } from "./html";

/** How many matches "Next" names: enough for the rest of a day's order of play, short enough to scan. */
const NEXT_LIMIT = 6;

/** What a draw in progress has going. */
export interface OnNow {
  live: Match[];      // being played
  suspended: Match[]; // stopped mid-match and held over
  next: Match[];      // not started, with a published slot: soonest first, NEXT_LIMIT at most
}

/** The matches a fan opens the app for during a slam. "Next" takes only a real published slot
 *  (`scheduledPrecise`) that scheduledInfo still vouches for: a round's nominal day stamp is a placeholder,
 *  not an order of play, and a match nobody has reached yet has no one to name. */
export function onNow(s: Snapshot, nowSec: number): OnNow {
  const all = Object.values(s.matches);
  const biggestFirst = (a: Match, b: Match): number => b.roundIndex - a.roundIndex || a.slot - b.slot;
  const inPlay = (status: Match["status"]): Match[] =>
    all.filter((m) => m.status === status && isUndecidedInPlay(m)).sort(biggestFirst);
  return {
    live: inPlay("live"),
    suspended: inPlay("suspended"),
    next: all
      .filter((m) => isUpcoming(m.status) && m.scheduledPrecise && (m.p1 || m.p2) && scheduledInfo(m, nowSec, s.tournament.slam))
      .sort((a, b) => a.scheduledStart! - b.scheduledStart! || biggestFirst(a, b))
      .slice(0, NEXT_LIMIT),
  };
}

/** One side's games, a column per set, as on the match card: a set they took is bold, and the tiebreak
 *  number (the loser's points) sits on the loser's games. */
const setColumns = (score: SetScore[] | null, side: Side): string =>
  `<span class="on-sets">` + (score ?? []).map((set, i, all) => {
    const winner = setWinner(set);
    const tb = winner === otherSide(side) ? setTiebreak(all, i)?.loser : null;
    return `<span class="on-set${winner === side ? " won" : ""}">${set[side]}${tb != null ? `<sup>${tb}</sup>` : ""}</span>`;
  }).join("") + `</span>`;

/** One match as a row that opens it: the round, the two players one above the other, then the sets so far
 *  (or, before it starts, when and where). The columns alone would read out as a string of digits, so the
 *  button says the same in a sentence. */
function matchRow(s: Snapshot, m: Match, nowSec: number, kind: keyof OnNow): string {
  const slot = kind === "live" ? null : scheduledInfo(m, nowSec, s.tournament.slam);
  const when = slot ? slotWords(slot.start, nowSec) : "";
  const sides = [m.p1, m.p2].map((id) => s.players[id ?? ""]);
  const score = scoreLine(m.score, "p1");
  const label = `${s.rounds[m.roundIndex]?.name ?? "Match"}: ` +
    sides.map((p) => (p ? surname(p) : "to be decided")).join(" against ") +
    (score ? `, ${score}` : "") + (when ? `, ${kind === "suspended" ? "resumes " : ""}${when}` : "") +
    (slot?.court ? `, ${slot.court}` : "");
  const who = sides.map((p) => `<span class="on-p">` + (p
    ? `${flagImg(p.country, 11, p.country)}<span class="nm">${escapeHtml(surname(p))}</span>${seedTag(p)}`
    : `<span class="nm on-tbd">${OPEN_SLOT}</span>`) + `</span>`).join("");
  const end = kind === "next"
    ? `<span class="on-slot"><span>${escapeHtml(when)}</span>` +
      (slot?.court ? `<span class="on-court">${escapeHtml(slot.court)}</span>` : "") + `</span>`
    : `<span class="on-score">${setColumns(m.score, "p1")}${setColumns(m.score, "p2")}</span>`;
  const note = kind === "suspended" && slot
    ? `<span class="on-note">Resumes ${escapeHtml(when + (slot.court ? `, ${slot.court}` : ""))}</span>` : "";
  return `<li><button class="on-row" data-action="open-match" data-match="${escapeHtml(m.id)}" aria-label="${escapeHtml(label)}">` +
    `<span class="on-rd">${escapeHtml(roundAbbrev(m.roundIndex, s.rounds))}</span>` +
    `<span class="on-who">${who}</span>${end}${note}</button></li>`;
}

/** The top of a live draw's list: "On court now", "Suspended", "Next". A part with nothing in it is left
 *  out, heading and all, so a quiet hour shows no empty headings. */
export function renderOnNow(s: Snapshot, nowSec: number): string {
  const now = onNow(s, nowSec);
  const part = (kind: keyof OnNow, title: string, mark = ""): string => (now[kind].length
    ? `<section class="panel on-now on-${kind}"><h2>${mark}${title}</h2>` +
      `<ul>${now[kind].map((m) => matchRow(s, m, nowSec, kind)).join("")}</ul></section>` : "");
  return part("live", "On court now", `<span class="live-dot" aria-hidden="true"></span>`) +
    part("suspended", "Suspended", `<span class="pause" aria-hidden="true"></span>`) +
    part("next", "Next");
}

/** The top of a finished draw's list: who won it and how the final went, in one line that opens the final.
 *  "" when the final has no winner on record. */
export function renderChampionLine(s: Snapshot): string {
  const final = s.matches[s.rounds[s.rounds.length - 1]?.matchIds[0] ?? ""];
  const champ = final && s.players[winnerId(final) ?? ""];
  if (!final?.winner || !champ) return "";
  const runnerUp = s.players[final[otherSide(final.winner)] ?? ""];
  const score = scoreLine(final.score, final.winner);
  const told = runnerUp ? ` beat ${surname(runnerUp)} in the final` : " won the final";
  // the score keeps to one line of its own when the sentence has to wrap: a set never breaks in two
  const how = final.status === "walkover" ? " by walkover"
    : (score ? `, <span class="champ-score">${escapeHtml(score)}</span>` : "") + (final.status === "retired" ? " (retired)" : "");
  return `<section class="panel champion"><button class="row champ-row" data-action="open-match" data-match="${escapeHtml(final.id)}">` +
    `${flagImg(champ.country, 13, champ.country)}<span><b>${escapeHtml(champ.name)}</b>${escapeHtml(told)}${how}</span></button></section>`;
}

/** The attributes that make a button a player row: a press pins them, hovering lights their path. */
export const playerRow = (id: string, cls: string, pinned: string | null): string =>
  `class="${cls}${pinned === id ? " row-pinned" : ""}" data-action="player" data-player="${escapeHtml(id)}" ` +
  `data-occupant="${escapeHtml(id)}" aria-pressed="${pinned === id}"`;

/** The court-time lens's own switch, heading its list as Seed | Elo heads the seeds: what the colours
 *  count (each player's time summed so far, or the length of each single match) and which list follows. */
const timeToggle = (mode: TimeMode): string =>
  `<div class="seg wide" role="group" aria-label="Court time shows">` +
  segBtn("time-mode", "mode", "total", "Total so far", mode === "total") +
  segBtn("time-mode", "mode", "match", "This match", mode === "match") +
  `</div>`;

/** Either court-time list: the switch, the heading, then a row per entry (rank, who, a bar as long as its
 *  share of the longest, the time). `open` is a row's button attributes, `who` what it says of whom.
 *  Fewer than 3 rows means the source has no real duration data for this event: a list of one or two is
 *  no ranking and misleads more than it informs, so the panel says so instead. */
function timePanel<R extends { sec: number; provisional: boolean }>(
  mode: TimeMode, title: string, rows: R[], open: (r: R) => string, who: (r: R) => string,
): string {
  const max = Math.max(1, ...rows.map((r) => r.sec));
  const items = rows.map((r, i) =>
    `<li><button ${open(r)}>` +
    `<span class="rank">${i + 1}</span>` +
    `<span class="row-who">${who(r)}</span>` +
    `<span class="bar" aria-hidden="true"><i style="width:${Math.round((r.sec / max) * 100)}%"></i></span>` +
    // the digits and the star each in an element of its own: a place each, and a box each to measure
    `<span class="lb-time"><span class="lb-dur">${formatDuration(r.sec)}</span>${r.provisional ? `<span class="lb-est">*</span>` : ""}</span>` +
    `</button></li>`).join("");
  return (
    `<section class="panel leaderboard">${timeToggle(mode)}<h2>${title}</h2>` +
    (rows.length < 3 ? `<div class="panel-empty">No match times for this draw yet</div>` : `<ol>${items}</ol>`) +
    `</section>`
  );
}

export const renderLeaderboard = (rows: LeaderRow[], pinned: string | null): string =>
  timePanel("total", "Most time on court", rows,
    (r) => playerRow(r.playerId, "row lb-row", pinned),
    (r) => flagImg(r.country, 11, r.country) + fitName(r.name, r.short));

/** The court-time lens with "This match" picked: the draw's longest matches, a row each that opens the
 *  match, with the round after the two names. The row would read out as two names and a letter, so the
 *  button says it in a sentence, as "On court now" does. */
export const renderLongestMatches = (rows: LongMatchRow[], rounds: Round[]): string =>
  timePanel("match", "Longest matches", rows,
    (r) => {
      const label = `${rounds[r.roundIndex]?.name ?? "Match"}: ${r.names.join(" against ")}, ` +
        `${r.provisional ? "about " : ""}${formatDuration(r.sec)}`;
      return `class="row lb-row lm-row" data-action="open-match" data-match="${escapeHtml(r.matchId)}" aria-label="${escapeHtml(label)}"`;
    },
    (r) => `<span class="lm-names">${escapeHtml(r.names.join(" – "))}</span>` +
      `<span class="lm-rd">${escapeHtml(roundAbbrev(r.roundIndex, rounds))}</span>`);

/** Whose ratings the Elo list ranks by and the day they are from: a rating with no date reads as one that
 *  follows the matches on the wheel, and ours never does. */
function eloSource(meta: EloMeta): string {
  const day = formatBirthday(meta.asOf);
  const [who, why] = meta.source === "replay"
    ? ["pre-tournament", "Our own replay of every tour match up to the day before this tournament began."]
    : ["Tennis Abstract", meta.afterStart
      ? "Tennis Abstract's weekly ratings, read after this tournament had begun — they can include its results."
      : "Tennis Abstract's weekly ratings, frozen when the first match began — they do not change during the tournament."];
  return `<p class="sp-src" title="${why}">Elo · ${who}${day && `, as of ${day}`}</p>`;
}

/**
 * Seed lens panel. A Seed|ELO toggle reorders the list AND recolours the wheel:
 * "seed" lists the seeds in seed order; "elo" lists (and lights) the top 32 by surface ELO (fewer on a smaller sheet),
 * flagging the unseeded contenders the seeding leaves out. How far each got, not the giant-killers.
 * `eloMeta` is where the ratings come from (`eloProvenance`), named under the toggle in "elo"; it also
 * decides whether a row's rating may be called pre-tournament.
 */
export function renderSeedPanel(
  prog: SeedProgress, rounds: Round[], pinned: string | null, finished = false, eloMeta: EloMeta | null = null,
): string {
  const pct = prog.total ? Math.round((prog.remaining / prog.total) * 100) : 0;
  const elo = prog.mode === "elo";
  const toggle =
    `<div class="seg wide" role="group" aria-label="Rank by">` +
    segBtn("seed-sort", "sort", "seed", "Seed", !elo) + segBtn("seed-sort", "sort", "elo", "Elo", elo) +
    `</div>` + (elo && eloMeta ? eloSource(eloMeta) : "");
  // Once the draw is over nobody is "still in": the count would only ever say the champion, so the list is
  // named for what it shows instead.
  const summary = finished
    ? `<h2>${elo ? `How far the top ${prog.top ?? 32} by Elo got` : "How far the seeds got"}</h2>`
    : `<div class="seeds-in"><div class="seeds-top"><span>${elo ? `Top ${prog.top ?? 32} by Elo still in` : "Seeds still in"}</span>` +
      `<b>${prog.remaining} / ${prog.total}</b></div>` +
      `<div class="bar" aria-hidden="true"><i style="width:${pct}%"></i></div></div>`;
  const rows = prog.rows
    .map((r) => {
      const champ = r.roundReached >= rounds.length;
      // Rows still in carry full ink; screen readers get the same distinction in words.
      const where = `<span class="sp-rd${champ ? " champ" : r.alive ? " alive" : ""}">` +
        (champ ? "" : `<span class="sr-only">${r.alive ? "in" : "out in"} the </span>`) +
        `${escapeHtml(roundAbbrev(r.roundReached, rounds))}</span>`;
      const bolt = r.upset ? `<span class="sp-tag upset" title="Lost to a player with a lower Elo rating">upset</span>` : "";
      const elov = r.elo != null ? `<span class="sp-elo" title="Surface Elo${eloMeta?.afterStart ? "" : " before the tournament"}">${Math.round(r.elo)}</span>` : "";
      // In ELO mode, flag the contenders the seeding leaves out (the whole point of the view).
      const tag = elo && r.seed == null ? `<span class="sp-tag">unseeded</span>` : "";
      return (
        `<li><button ${playerRow(r.playerId, `row sp-row${r.alive ? " on" : ""}`, pinned)}>` +
        `<span class="rank">${r.rank}</span>` +
        `<span class="row-who">${fitName(r.name, r.short)}${tag}</span>` +
        `<span class="sp-meta">${bolt}${elov}${where}</span>` +
        `</button></li>`
      );
    })
    .join("");
  return (
    `<section class="panel seed-panel">` +
    toggle + summary +
    (rows ? `<ol>${rows}</ol>` : `<div class="panel-empty">No seeds in this draw</div>`) +
    `</section>`
  );
}

export function renderCountryPanel(
  rows: NationRow[], selected: string | undefined, rounds: Round[], pinned: string | null, finished = false,
): string {
  const items = rows
    .map((r) => {
      const on = selected === r.country;
      // a finished draw has nobody still in: say how many each nation sent
      const count = finished ? `<b>${r.entrants}</b> ${r.entrants === 1 ? "player" : "players"}`
        : `<b>${r.stillIn}</b> of ${r.entrants} still in`;
      const head =
        `<li><button class="row ct-row${on ? " on" : ""}" data-action="country" data-country="${escapeHtml(r.country)}" aria-expanded="${on}">` +
        `<span>${flagImg(r.country, 13)}</span><span>${escapeHtml(r.country)}</span>` +
        `<span class="ct-cnt">${count}</span></button>`;
      if (!on) return head + "</li>";
      const expand = r.players
        .map((p) =>
          `<li><button ${playerRow(p.id, "row ct-pl", pinned)}>${fitName(p.name, p.short)}` +
          `<span class="sp-rd${p.alive ? " alive" : ""}">${escapeHtml(roundAbbrev(p.roundReached, rounds))}</span></button></li>`)
        .join("");
      return head + `<ul class="ct-expand">${expand}</ul></li>`;
    })
    .join("");
  return `<section class="panel country-panel"><h2>Players by nation</h2><ol>${items}</ol></section>`;
}
