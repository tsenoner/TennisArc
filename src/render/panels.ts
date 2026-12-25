// The three lens panels (time leaderboard, seeds, nations) and their mobile drawer chrome.
import type { ColorDim } from "../color";
import { roundAbbrev } from "../derive/bracket";
import type { LeaderRow, NationRow, SeedProgress, SeedSort } from "../derive/standings";
import type { Round } from "../model";
import { escapeHtml, flagImg, formatDuration } from "./html";

/** Mobile-only floating button that opens the lens drawer; its label names the active lens. */
export function renderPanelFab(dim: ColorDim, seedSort: SeedSort = "seed"): string {
  const label = dim === "time" ? "Time on court"
    : dim === "seed" ? (seedSort === "elo" ? "Top 32 · ELO" : "Seeds")
    : "Nations";
  return `<button class="panel-fab" data-action="panel" aria-label="Open ${escapeHtml(label)} panel">${escapeHtml(label)}</button>`;
}

/** Mobile bottom-sheet chrome shared by every lens panel: a grip pill that toggles
 *  peek/expanded height, and an explicit close. Display: none on desktop. */
export function sheetBar(): string {
  return (
    `<div class="sheet-bar">` +
    `<button class="sheet-grip" data-action="panel-expand" aria-label="Expand or collapse panel"><span></span></button>` +
    `<button class="sheet-close" data-action="panel" aria-label="Close panel">✕</button>` +
    `</div>`
  );
}

export function renderLeaderboard(rows: LeaderRow[]): string {
  // Fewer than 3 fully-covered players means the source has no real duration data for this event —
  // a 1-2 row "leaderboard" misleads more than it informs, so show an empty state instead of a
  // ranking. Keep the <aside> + sheet-bar (as renderSeedPanel/renderCountryPanel do): returning ""
  // would strand an opened mobile drawer with no on-screen close once the FAB hides itself.
  const sparse = rows.length < 3;
  const max = Math.max(1, ...rows.map((r) => r.sec));
  const items = sparse
    ? ""
    : rows
        .map((r, i) => {
          const w = Math.round((r.sec / max) * 100);
          return (
            `<li class="lb-row" data-hl-path data-occupant="${escapeHtml(r.playerId)}">` +
            `<span class="lb-rank">${i + 1}</span>` +
            `<span class="lb-name"><span class="lb-who">${escapeHtml(r.name)}</span>` +
            `<span class="lb-ctry">${flagImg(r.country, 10)} ${escapeHtml(r.country)}</span></span>` +
            `<span class="lb-bar"><span aria-hidden="true" style="width:${w}%"></span></span>` +
            `<span class="lb-time">${formatDuration(r.sec)}${r.provisional ? "*" : ""}</span>` +
            `</li>`
          );
        })
        .join("");
  return (
    `<aside class="panel leaderboard">${sheetBar()}<h2>Most time on court</h2>` +
    (sparse
      ? `<div class="panel-empty">No duration data for this event yet</div>`
      : `<ol class="lb-list">${items}</ol>`) +
    `</aside>`
  );
}

/**
 * Seed lens panel. A Seed|ELO toggle reorders the list AND recolours the wheel:
 * "seed" lists the seeds in seed order; "elo" lists (and lights) the top 32 by surface ELO,
 * flagging the unseeded contenders the seeding leaves out. How far each got, not the giant-killers.
 */
export function renderSeedPanel(prog: SeedProgress, rounds: Round[]): string {
  const pct = prog.total ? Math.round((prog.remaining / prog.total) * 100) : 0;
  const elo = prog.mode === "elo";
  const toggle =
    `<div class="seg sp-sort" role="group" aria-label="Rank by">` +
    `<button class="ctrl${!elo ? " active" : ""}" data-action="seed-sort" data-sort="seed" aria-pressed="${!elo}">Seed</button>` +
    `<button class="ctrl${elo ? " active" : ""}" data-action="seed-sort" data-sort="elo" aria-pressed="${elo}">ELO</button>` +
    `</div>`;
  const title = elo ? "Top 32 by ELO" : "Seeds still in";
  const sub = elo ? "By surface ELO" : "Seed progress";
  const rows = prog.rows
    .map((r) => {
      const champ = r.roundReached >= rounds.length;
      const label = roundAbbrev(r.roundReached, rounds);
      // The visible label is intentionally word-free ("→ R16" / "R64"); the aria-label keeps the
      // in/out distinction for screen readers, since colour alone shouldn't carry that meaning.
      const where = champ
        ? `<span class="sp-rd champ" aria-label="champion">🏆 Champion</span>`
        : r.alive
        ? `<span class="sp-rd alive" aria-label="in, reached ${escapeHtml(label)}">→ ${escapeHtml(label)}</span>`
        : `<span class="sp-rd out" aria-label="out, ${escapeHtml(label)}">${escapeHtml(label)}</span>`;
      const bolt = r.upset ? `<span class="sp-bolt" role="img" aria-label="upset — lost as the favourite">⚡</span>` : "";
      const elov = r.elo != null ? `<span class="sp-elo" title="surface ELO">${Math.round(r.elo)}</span>` : "";
      // In ELO mode, flag the contenders the seeding leaves out (the whole point of the view).
      const tag = elo && r.seed == null ? `<span class="sp-tag uns" title="not seeded">unseeded</span>` : "";
      return (
        `<li class="sp-row${r.alive ? " on" : ""}" data-hl-path data-occupant="${escapeHtml(r.playerId)}">` +
        `<span class="sp-seed">${r.rank}</span>` +
        `<span class="sp-name"><span class="nm">${escapeHtml(r.name)}</span>${tag}</span>` +
        `<span class="sp-meta">${elov}${bolt}${where}</span>` +
        `</li>`
      );
    })
    .join("");
  return (
    `<aside class="panel seed-panel">` +
    sheetBar() +
    toggle +
    `<div class="seeds-in"><div class="seeds-top"><span>${title}</span><b>${prog.remaining} / ${prog.total}</b></div>` +
    `<div class="seeds-track"><span style="width:${pct}%"></span></div></div>` +
    (rows ? `<div class="panel-sub">${sub}</div><ol class="sp-list">${rows}</ol>` : `<div class="panel-empty">No data for this draw</div>`) +
    `</aside>`
  );
}

export function renderCountryPanel(rows: NationRow[], selected: string | undefined, rounds: Round[]): string {
  const items = rows
    .map((r) => {
      const on = selected === r.country;
      const head =
        `<li class="ct-row${on ? " on" : ""}" data-action="country" data-country="${escapeHtml(r.country)}">` +
        `<span class="ct-flag">${flagImg(r.country, 13)}</span>` +
        `<span class="ct-name">${escapeHtml(r.country)}</span>` +
        `<span class="ct-cnt"><b>${r.stillIn}</b>/${r.entrants}</span></li>`;
      if (!on) return head;
      const expand = r.players
        .map((p) =>
          `<div class="ct-pl" data-hl-path data-occupant="${escapeHtml(p.id)}"><b>${escapeHtml(p.name)}</b>` +
          `<span class="ct-rd${p.alive ? " alive" : ""}">${p.alive ? "in · " : ""}${escapeHtml(roundAbbrev(p.roundReached, rounds))}</span></div>`)
        .join("");
      return head + `<li class="ct-expand">${expand}</li>`;
    })
    .join("");
  return `<aside class="panel country-panel">${sheetBar()}<div class="panel-sub">Nations — still in</div><ol class="ct-list">${items}</ol></aside>`;
}
