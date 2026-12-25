// The three lens lists: most time on court, seeds, nations. A player row pins that player.
import { roundAbbrev } from "../derive/bracket";
import type { LeaderRow, NationRow, SeedProgress } from "../derive/standings";
import type { Round } from "../model";
import { escapeHtml, flagImg, formatDuration } from "./html";

/** The attributes that make a button a player row: a press pins them, hovering lights their path. */
const playerRow = (id: string, cls: string, pinned: string | null): string =>
  `class="${cls}${pinned === id ? " row-pinned" : ""}" data-action="player" data-player="${escapeHtml(id)}" ` +
  `data-occupant="${escapeHtml(id)}" aria-pressed="${pinned === id}"`;

export function renderLeaderboard(rows: LeaderRow[], pinned: string | null): string {
  // Fewer than 3 fully-covered players means the source has no real duration data for this event —
  // a 1-2 row "leaderboard" misleads more than it informs, so say so instead of ranking them.
  const sparse = rows.length < 3;
  const max = Math.max(1, ...rows.map((r) => r.sec));
  const items = sparse
    ? ""
    : rows
        .map((r, i) => {
          const w = Math.round((r.sec / max) * 100);
          return (
            `<li><button ${playerRow(r.playerId, "row lb-row", pinned)}>` +
            `<span class="lb-rank">${i + 1}</span>` +
            `<span class="row-who">${flagImg(r.country, 11, r.country)}<span class="nm">${escapeHtml(r.name)}</span>` +
            `</span>` +
            `<span class="lb-bar"><span aria-hidden="true" style="width:${w}%"></span></span>` +
            `<span class="lb-time">${formatDuration(r.sec)}${r.provisional ? "*" : ""}</span>` +
            `</button></li>`
          );
        })
        .join("");
  return (
    `<section class="panel leaderboard"><h2>Most time on court</h2>` +
    (sparse
      ? `<div class="panel-empty">No match times for this draw yet</div>`
      : `<ol class="lb-list">${items}</ol>`) +
    `</section>`
  );
}

/**
 * Seed lens panel. A Seed|ELO toggle reorders the list AND recolours the wheel:
 * "seed" lists the seeds in seed order; "elo" lists (and lights) the top 32 by surface ELO,
 * flagging the unseeded contenders the seeding leaves out. How far each got, not the giant-killers.
 */
export function renderSeedPanel(prog: SeedProgress, rounds: Round[], pinned: string | null): string {
  const pct = prog.total ? Math.round((prog.remaining / prog.total) * 100) : 0;
  const elo = prog.mode === "elo";
  const toggle =
    `<div class="seg sp-sort" role="group" aria-label="Rank by">` +
    `<button class="ctrl${!elo ? " active" : ""}" data-action="seed-sort" data-sort="seed" aria-pressed="${!elo}">Seed</button>` +
    `<button class="ctrl${elo ? " active" : ""}" data-action="seed-sort" data-sort="elo" aria-pressed="${elo}">Elo</button>` +
    `</div>`;
  const title = elo ? "Top 32 by Elo still in" : "Seeds still in";
  const rows = prog.rows
    .map((r) => {
      const champ = r.roundReached >= rounds.length;
      const label = roundAbbrev(r.roundReached, rounds);
      // Rows still in carry the .on tint and full ink; screen readers get the same distinction in words.
      const where = champ
        ? `<span class="sp-rd champ">Champion</span>`
        : r.alive
        ? `<span class="sp-rd alive"><span class="sr-only">in the </span>${escapeHtml(label)}</span>`
        : `<span class="sp-rd out"><span class="sr-only">out in the </span>${escapeHtml(label)}</span>`;
      const bolt = r.upset ? `<span class="sp-tag upset" title="Lost to a player with a lower Elo rating">upset</span>` : "";
      const elov = r.elo != null ? `<span class="sp-elo" title="Surface Elo">${Math.round(r.elo)}</span>` : "";
      // In ELO mode, flag the contenders the seeding leaves out (the whole point of the view).
      const tag = elo && r.seed == null ? `<span class="sp-tag">unseeded</span>` : "";
      return (
        `<li><button ${playerRow(r.playerId, `row sp-row${r.alive ? " on" : ""}`, pinned)}>` +
        `<span class="sp-seed">${r.rank}</span>` +
        `<span class="row-who"><span class="nm">${escapeHtml(r.name)}</span>${tag}</span>` +
        `<span class="sp-meta">${bolt}${elov}${where}</span>` +
        `</button></li>`
      );
    })
    .join("");
  return (
    `<section class="panel seed-panel">` +
    toggle +
    `<div class="seeds-in"><div class="seeds-top"><span>${title}</span><b>${prog.remaining} / ${prog.total}</b></div>` +
    `<div class="seeds-track"><span style="width:${pct}%"></span></div></div>` +
    (rows ? `<ol class="sp-list">${rows}</ol>` : `<div class="panel-empty">No seeds in this draw</div>`) +
    `</section>`
  );
}

export function renderCountryPanel(rows: NationRow[], selected: string | undefined, rounds: Round[], pinned: string | null): string {
  const items = rows
    .map((r) => {
      const on = selected === r.country;
      const head =
        `<li><button class="row ct-row${on ? " on" : ""}" data-action="country" data-country="${escapeHtml(r.country)}" aria-expanded="${on}">` +
        `<span class="ct-flag">${flagImg(r.country, 13)}</span>` +
        `<span class="ct-name">${escapeHtml(r.country)}</span>` +
        `<span class="ct-cnt"><b>${r.stillIn}</b> of ${r.entrants} still in</span></button>`;
      if (!on) return head + "</li>";
      const expand = r.players
        .map((p) =>
          `<li><button ${playerRow(p.id, "row ct-pl", pinned)}><span class="nm">${escapeHtml(p.name)}</span>` +
          `<span class="sp-rd${p.alive ? " alive" : ""}">${escapeHtml(roundAbbrev(p.roundReached, rounds))}</span></button></li>`)
        .join("");
      return head + `<ul class="ct-expand">${expand}</ul></li>`;
    })
    .join("");
  return `<section class="panel country-panel"><h2>Players by nation</h2><ol class="ct-list">${items}</ol></section>`;
}
