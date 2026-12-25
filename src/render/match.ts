// The selected match: the slim strip above the wheel and its on-demand detail tier.
import { roundAbbrev } from "../derive/bracket";
import type { InsightSide, MatchInsight } from "../derive/insight";
import { surname } from "../derive/player";
import { formatScheduled } from "../derive/schedule";
import { isInProgress, type Round } from "../model";
import { escapeHtml, flagImg, formatDuration } from "./html";

function insightScore(ins: MatchInsight): string {
  if (!ins.score || !ins.score.length)
    return ins.status === "live" ? "Live" : ins.status === "suspended" ? "Suspended" : "—";
  return ins.score
    .map((set) => {
      const sup = set.tb != null ? `<sup>${set.tb}</sup>` : "";
      return set.p1 >= set.p2 ? `${set.p1}${sup}-${set.p2}` : `${set.p1}-${set.p2}${sup}`;
    })
    .join(" ");
}

function insightPlayer(side: InsightSide, win: boolean, rounds: Round[]): string {
  const tag = side.seed != null ? `#${side.ranking ?? "?"} · seed ${side.seed}`
    : side.ranking != null ? `#${side.ranking}` : "";
  // How deep their run went. Cumulative time-on-court is deliberately NOT repeated here —
  // it already lives in the hover/pin readout.
  const path = roundAbbrev(side.roundReached, rounds);
  const bd = side.age != null ? ` · ${side.age}y${side.birthdayNear ? ` 🎂 ${escapeHtml(side.birthday)}` : ""}` : "";
  return (
    `<div class="mi-pl${win ? " mi-win" : ""}">` +
    `<span class="mi-fl">${flagImg(side.country, 14, side.country)}</span>` +
    `<span class="mi-who"><b>${escapeHtml(side.name)}</b>${win ? ' <span class="mi-chk">✓</span>' : ""}` +
    `<small>${escapeHtml([tag, path].filter(Boolean).join(" · "))}${bd}</small></span></div>`
  );
}

function statBar(label: string, v: [number, number] | null): string {
  if (!v) return "";
  const [a, b] = v, max = Math.max(1, a + b);
  return (
    `<div class="mi-stat"><span class="mi-sv">${a}</span>` +
    `<span class="mi-bar"><i style="width:${Math.round((a / max) * 100)}%"></i><i style="width:${Math.round((b / max) * 100)}%"></i></span>` +
    `<span class="mi-sv">${b}</span><span class="mi-slab">${label}</span></div>`
  );
}

/** One side of the strip's matchup row. Both name forms are always rendered — a pure CSS
 *  media query picks the full name (wide) or the surname (≤960px), so no resize JS exists.
 *  `rev` mirrors the right-hand side: name then flag, so the flags bracket the score. */
function stripSide(side: InsightSide, win: boolean, rev: boolean, serve = false): string {
  const name = `<span class="ms-name"><span class="nm-full">${escapeHtml(side.name)}</span>` +
    `<span class="nm-short">${escapeHtml(surname(side.name))}</span></span>`;
  const chk = win ? '<span class="mi-chk">✓</span>' : "";
  const dot = serve ? '<span class="ms-serve" role="img" aria-label="serving"></span>' : "";
  const flag = `<span class="ms-fl">${flagImg(side.country, 14, side.country)}</span>`;
  return `<span class="ms-side">${rev ? `${name}${dot}${chk}${flag}` : `${flag}${name}${dot}${chk}`}</span>`;
}

/** The live current-game slot next to the set score. Rendered with placeholders; the app's
 *  8s /api/pbp tick fills the nodes IN PLACE (data-side addressing) — a redraw resets them to
 *  "–" and the tick (or the post-draw re-apply) restores the last known values. */
function gameBlock(ins: MatchInsight): string {
  if (!ins.live) return "";
  return `<span class="ms-game"><span class="ms-pts" data-side="p1">–</span>` +
    `<span class="ms-pts-sep" aria-hidden="true">·</span>` +
    `<span class="ms-pts" data-side="p2">–</span><span class="ms-chip" hidden></span></span>`;
}

/** Slim match context strip — an in-flow summary at the top of the wheel column on EVERY
 *  viewport (the same dock pattern the readout already uses ≤960px). The wheel is never
 *  covered; the heavy tail lives one tap away behind "Details ▾" (renderMatchDetail). */
export function renderMatchStrip(ins: MatchInsight, nodeId: string, opts: { expanded: boolean; focused: boolean; noZoom?: boolean; nowSec: number }): string {
  const statusTag = ins.status === "live"
    ? ` · <span class="ms-live"><span class="ms-dot" aria-hidden="true"></span>live</span>`
    : ins.status === "suspended"
    ? ` · <span class="ms-susp"><span class="ms-pause" aria-hidden="true"></span>suspended</span>` : "";
  // Upcoming match: a compact order-of-play tag in the caption — "Today 15:40 · Court 2" when
  // imminent, weekday/date + provisional time for future rounds (uniform shape, every tier). A
  // SUSPENDED match gets one too — scheduledInfo serves it only a future slot, its resume time.
  const schedTag = ins.scheduled
    ? ` · <span class="ms-sched">🗓 ${escapeHtml(formatScheduled(ins.scheduled.start, ins.scheduled.court, { nowSec: opts.nowSec }))}</span>` : "";
  // Zoom is the strip's permanent, accented action (the old ghost "Focus" button, promoted).
  // Only when the view already sits AT this match's own section does it flip to "Reset
  // zoom" — an empty data-id routed through the same focus branch (setFocus(undefined)),
  // never the nuclear reset: pin + match survive. Focused anywhere ELSE it stays "⊕ Zoom"
  // so the strip can still drill into the selected match's section. `noZoom` drops it
  // entirely for a leaf selected INSIDE its already-focused section: there is nothing deeper
  // to zoom into, and a "Reset zoom" there would silently eject to the full draw.
  const zoom = opts.noZoom ? ""
    : opts.focused
    ? `<button class="ms-zoom" data-action="focus" data-id="">Reset zoom</button>`
    : `<button class="ms-zoom" data-action="focus" data-id="${escapeHtml(nodeId)}">⊕ Zoom</button>`;
  return (
    `<div class="match-strip" role="region" aria-label="Match insight">` +
    `<div class="ms-hd"><span class="ms-rnd">${escapeHtml(ins.roundName)} · ${escapeHtml(ins.surface)}${statusTag}${schedTag}</span>` +
    // aria-controls only while expanded — the #match-detail region is removed from the DOM
    // when collapsed, and a dangling IDREF reads inconsistently on some AT; aria-expanded
    // still conveys the collapsed state on its own.
    `<button class="ms-more" data-action="detail-expand"${opts.expanded ? ' aria-controls="match-detail"' : ""} aria-expanded="${opts.expanded}">Details ${opts.expanded ? "▴" : "▾"}</button>` +
    zoom +
    `<button class="ms-close" data-action="close-detail" aria-label="Close match">✕</button></div>` +
    `<div class="ms-mu">${stripSide(ins.p1, ins.winner === "p1", false, ins.live?.serving === "p1")}` +
    `<div class="ms-score">${insightScore(ins)}${gameBlock(ins)}</div>` +
    `${stripSide(ins.p2, ins.winner === "p2", true, ins.live?.serving === "p2")}</div>` +
    `</div>`
  );
}

/** On-demand match detail tier (the strip's "Details ▾"): per-player meta, badges, ELO
 *  context, serve stats, duration and the SofaScore link. In-flow under the strip on
 *  desktop; a fixed bottom sheet with the standard grip/✕ chrome on phones. Every piece
 *  of its chrome (scrim, grip, ✕) collapses ONLY this tier — the strip stays. */
export function renderMatchDetail(ins: MatchInsight, sofaUrl: string | null, rounds: Round[], nowSec: number): string {
  // The "Upset" pill would triple-signal with the ELO line's accent — one signal only.
  const badges = ins.badges
    .filter((b) => b !== "Upset")
    .map((b) => `<span class="mi-bdg">${escapeHtml(b)}</span>`)
    .join("");
  // Provisional duration: "(live)" while a match is in progress, "(est.)" for a finished match whose
  // time is a suspension-healed estimate (until Sackmann's measured minutes backfill it).
  const durTag = ins.durationProvisional ? (isInProgress(ins.status) ? " (live)" : " (est.)") : "";
  const dur = ins.durationSec != null ? `⏱ ${formatDuration(ins.durationSec)}${durTag}` : "";
  const sched = ins.scheduled
    ? `<div class="mi-sched">🗓 ${escapeHtml(formatScheduled(ins.scheduled.start, ins.scheduled.court, { nowSec, full: true }))}` +
      ` <span class="mi-prov">· ${ins.scheduled.resume ? "resumes" : "scheduled"}, subject to change</span></div>`
    : "";
  const link = sofaUrl
    ? `<a class="mi-link" href="${escapeHtml(sofaUrl)}" target="_blank" rel="noopener noreferrer">Open in SofaScore ↗</a>` : "";
  return (
    // Scrim is inert on desktop; on phones it dims the bracket behind the bottom sheet
    // and tapping it collapses the detail tier (the strip and selection survive).
    `<div class="mi-scrim" data-action="detail-expand" aria-hidden="true"></div>` +
    // role="region", NOT dialog: on desktop this is an in-flow disclosure, and the phone
    // sheet has no focus containment — claiming a modal dialog would be dishonest to AT.
    // tabindex="-1" makes the region itself the programmatic focus target on expand
    // (desktop hides .sheet-bar, so focusing its ✕ there would silently no-op to <body>).
    `<aside id="match-detail" class="mi-detail" role="region" aria-label="Match details" tabindex="-1">` +
    `<div class="sheet-bar"><button class="sheet-grip" data-action="detail-expand" aria-label="Collapse details"><span></span></button>` +
    `<button class="sheet-close" data-action="detail-expand" aria-label="Close details">✕</button></div>` +
    `<div class="mi-mu">${insightPlayer(ins.p1, ins.winner === "p1", rounds)}` +
    `${insightPlayer(ins.p2, ins.winner === "p2", rounds)}</div>` +
    sched +
    (badges ? `<div class="mi-badges">${badges}</div>` : "") +
    statBar("Aces", ins.aces) + statBar("Double faults", ins.doubleFaults) +
    (ins.eloLine ? `<div class="mi-elo${ins.upset ? " upset" : ""}">${escapeHtml(ins.eloLine)}</div>` : "") +
    (dur ? `<div class="mi-dur">${dur}</div>` : "") +
    link +
    `</aside>`
  );
}
