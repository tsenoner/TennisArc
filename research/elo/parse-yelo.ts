// Parse every archived TA SEASON yElo board (data/wayback/raw-full/{atp,wta}_season_yelo_ratings_*.html)
// into a structured dataset (research/elo/yelo-boards.json, gitignored).
//
// yElo schema is a single, stable 5-cell era across 2021-2026:
//   Rank | Player | Wins | Losses | yElo
// Per the page's own prose, yElo "only considers current year results for each player, as if we had no
// previous information to draw upon" — a fresh per-CALENDAR-YEAR Elo. Listing threshold = >=5 wins in the
// current year over the SAME inclusion scope as the full board (tour-level + tour-level qualifying +
// challengers + ITF $50K+). The Wins/Losses columns give each player's EXACT counted match record this
// year — a direct check on our inclusion scope.
//   npx tsx research/elo/parse-yelo.ts
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { tableRows } from "../../ingest/elo";
import { runMain } from "../../ingest/main-guard";
import { WAYBACK_DENSE, YELO_BOARDS_JSON } from "../paths";
import { dedupeByDateKeepDeepest } from "./lib";

export interface YeloPlayer {
  rank: number;
  name: string;
  wins: number;
  losses: number;
  yelo: number;
}
export interface YeloBoard {
  tour: "ATP" | "WTA";
  captureTs: string; // full Wayback timestamp of the deepest capture for this date
  lastUpdate: number; // YYYYMMDD from "Last update:"
  year: number;
  players: YeloPlayer[];
}

const num = (s: string): number | null => {
  const v = Number.parseFloat(s.replace(/,/g, ""));
  return Number.isFinite(v) ? v : null;
};

function parseYelo(html: string, tour: "ATP" | "WTA", captureTs: string): YeloBoard | null {
  const m = html.match(/Last update:\s*(\d{4})-(\d{2})-(\d{2})/i);
  if (!m) return null;
  const lastUpdate = Number(`${m[1]}${m[2]}${m[3]}`);
  const players: YeloPlayer[] = [];
  for (const c of tableRows(html)) {
    if (c.length < 5) continue;
    const rank = num(c[0]);
    const name = c[1];
    const wins = num(c[2]);
    const losses = num(c[3]);
    const yelo = num(c[4]);
    if (rank === null || !Number.isInteger(rank) || !name || !/[A-Za-z]/.test(name)) continue;
    if (wins === null || losses === null || yelo === null || yelo < 600 || yelo > 3000) continue;
    players.push({ rank, name, wins, losses, yelo });
  }
  if (players.length < 10) return null;
  return { tour, captureTs, lastUpdate, year: Math.floor(lastUpdate / 10000), players };
}

function build(): void {
  if (!existsSync(WAYBACK_DENSE)) throw new Error(`${WAYBACK_DENSE} missing — run research/elo/fetch-wayback.ts first`);
  const out: { ATP: YeloBoard[]; WTA: YeloBoard[] } = { ATP: [], WTA: [] };
  for (const f of readdirSync(WAYBACK_DENSE).filter((f) => /_season_yelo_ratings_\d{14}\.html$/.test(f))) {
    const mt = f.match(/^(atp|wta)_season_yelo_ratings_(\d{14})\.html$/);
    if (!mt) continue;
    const tour = mt[1].toUpperCase() as "ATP" | "WTA";
    const b = parseYelo(readFileSync(resolve(WAYBACK_DENSE, f), "utf8"), tour, mt[2]);
    if (b) out[tour].push(b);
  }
  if (!out.ATP.length || !out.WTA.length) throw new Error(`no yElo boards in ${WAYBACK_DENSE} — run research/elo/fetch-wayback.ts first`);
  // Dedup by lastUpdate: keep the DEEPEST board (most players) per as-of date.
  for (const t of ["ATP", "WTA"] as const)
    out[t] = dedupeByDateKeepDeepest(out[t], (b) => b.lastUpdate, (b) => b.players.length);
  writeFileSync(YELO_BOARDS_JSON, JSON.stringify(out));
  for (const t of ["ATP", "WTA"] as const) {
    const bs = out[t];
    const years = [...new Set(bs.map((b) => b.year))].sort();
    console.log(`${t}: ${bs.length} yElo boards  ${bs[0]?.lastUpdate}..${bs[bs.length - 1]?.lastUpdate}  years ${years.join(",")}  depth ${Math.min(...bs.map((b) => b.players.length))}-${Math.max(...bs.map((b) => b.players.length))}`);
  }
  console.log(`wrote ${YELO_BOARDS_JSON}`);
}

runMain(import.meta.url, build);
