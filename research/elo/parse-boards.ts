// Reverse-engineering TA's Elo from the BOARDS THEMSELVES (issue #25, fresh approach 2026-06-15).
// Parse every archived TA board (data/wayback/raw, auto-extracted from the committed tarball) into a
// full-depth dataset (research/elo/boards.json, gitignored).
// Each board is TA's own published rating state on its "Last update" date; consecutive boards (~monthly)
// let us read the month-to-month update rule (K, seed, dock, eligibility) directly.
//
//   npx tsx research/elo/parse-boards.ts   (or `pnpm elo:scatter` which runs the whole pipeline)
//
// Schema eras (overall is ALWAYS cells[3], name cells[1], age cells[2]):
//   8  cells (2016):  Rank Player Age Elo | PeakMatch PeakAge PeakElo
//   12 cells (2019):  Rank Player Age Elo | Hard Clay Grass | PeakMatch PeakAge PeakElo
//   16 cells (2024):  Rank Player Age Elo | HardRaw ClayRaw GrassRaw | hElo cElo gElo | PeakMatch PeakAge PeakElo
//   17 cells (2026):  EloRank Player Age Elo | hRank hElo cRank cElo gRank gElo | PeakElo PeakMonth | TourRank LogDiff
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { tableRows } from "../../ingest/elo";
import { runMain } from "../../ingest/main-guard";
import { BOARDS_JSON, WAYBACK_DENSE, WAYBACK_MONTHLY, WAYBACK_TARBALL } from "../paths";
import { dayNum, dedupeByDateKeepDeepest } from "./lib";

/** Unpack the committed tarball of monthly boards unless that was done before, so a clean checkout works. */
export function ensureRaw(): void {
  const hasHtml = existsSync(WAYBACK_MONTHLY) && readdirSync(WAYBACK_MONTHLY).some((f) => f.endsWith(".html"));
  if (hasHtml) return;
  if (!existsSync(WAYBACK_TARBALL)) throw new Error(`no raw boards in ${WAYBACK_MONTHLY} and tarball missing at ${WAYBACK_TARBALL}`);
  mkdirSync(WAYBACK_MONTHLY, { recursive: true });
  execFileSync("tar", ["-xzf", WAYBACK_TARBALL, "-C", WAYBACK_MONTHLY]);
  console.log(`extracted ${readdirSync(WAYBACK_MONTHLY).filter((f) => f.endsWith(".html")).length} boards from the tarball`);
}

type Surfaces = [hard: number | null, clay: number | null, grass: number | null];

export interface BoardPlayer {
  name: string;
  overall: number;
  /** The surface-only ratings, and those blended 50/50 with overall, where the era publishes them. Nothing
   *  reads them yet: they are the ground truth for the surface engine planned in issue #28. */
  surfaceRaw?: Surfaces;
  surfaceBlended?: Surfaces;
}

/** Where each era (by cell count, spacer columns included) keeps its hard, clay and grass ratings. */
const SURFACE_CELLS: Record<number, { raw?: number[]; blended?: number[] }> = {
  12: { raw: [5, 6, 7] },
  16: { raw: [5, 6, 7], blended: [9, 10, 11] },
  17: { blended: [6, 8, 10] },
};

export interface Board {
  lastUpdate: number; // YYYYMMDD from the page's "Last update:" (the true as-of date)
  players: BoardPlayer[]; // in rank order
}

const num = (s: string): number | null => {
  const v = Number.parseFloat(s);
  return Number.isFinite(v) ? v : null;
};
const okElo = (v: number | null): v is number => v !== null && v > 800 && v < 3000;

export function parseBoard(html: string): Board | null {
  const m = html.match(/Last update:\s*(\d{4})-(\d{2})-(\d{2})/i);
  if (!m) return null;
  const players: BoardPlayer[] = [];
  const surfaces = (c: string[], at?: number[]) => at && (at.map((i) => num(c[i])) as Surfaces);
  for (const c of tableRows(html)) {
    if (c.length < 4) continue;
    const name = c[1];
    const overall = num(c[3]);
    if (!name || !/[A-Za-z]/.test(name) || !okElo(overall)) continue;
    const era = SURFACE_CELLS[c.length];
    players.push({ name, overall, surfaceRaw: surfaces(c, era?.raw), surfaceBlended: surfaces(c, era?.blended) });
  }
  if (players.length < 30) return null;
  return { lastUpdate: Number(`${m[1]}${m[2]}${m[3]}`), players };
}

function build(): void {
  ensureRaw();
  const out: { ATP: Board[]; WTA: Board[] } = { ATP: [], WTA: [] };
  // (1) the committed monthly tarball set (data/wayback/raw, filename atp_YYYYMMDD.html)
  for (const f of readdirSync(WAYBACK_MONTHLY).filter((f) => f.endsWith(".html"))) {
    const mt = f.match(/^(atp|wta)_(\d{8})\.html$/);
    if (!mt) continue;
    const tour = mt[1].toUpperCase() as "ATP" | "WTA";
    const b = parseBoard(readFileSync(resolve(WAYBACK_MONTHLY, f), "utf8"));
    if (b) out[tour].push(b);
  }
  // (2) the dense weekly captures (data/wayback/raw-full, filename atp_elo_ratings_<14-digit-ts>.html) —
  //     many more board dates in recent years; deduped against (1) by lastUpdate below.
  if (existsSync(WAYBACK_DENSE)) {
    for (const f of readdirSync(WAYBACK_DENSE).filter((f) => /_elo_ratings_\d{14}\.html$/.test(f) && !/yelo/.test(f))) {
      const mt = f.match(/^(atp|wta)_elo_ratings_(\d{8})/);
      if (!mt) continue;
      const tour = mt[1].toUpperCase() as "ATP" | "WTA";
      const b = parseBoard(readFileSync(resolve(WAYBACK_DENSE, f), "utf8"));
      if (b) out[tour].push(b);
    }
  }
  // Dedup by lastUpdate (keep the deepest board per as-of date), then sort chronologically.
  for (const t of ["ATP", "WTA"] as const)
    out[t] = dedupeByDateKeepDeepest(out[t], (b) => b.lastUpdate, (b) => b.players.length);
  writeFileSync(BOARDS_JSON, JSON.stringify(out));
  for (const t of ["ATP", "WTA"] as const) {
    const bs = out[t];
    const depths = bs.map((b) => b.players.length);
    console.log(`${t}: ${bs.length} boards  ${bs[0]?.lastUpdate}..${bs[bs.length - 1]?.lastUpdate}  depth ${Math.min(...depths)}-${Math.max(...depths)}`);
    // window sizes between consecutive boards (days)
    const gaps = bs.slice(1).map((b, i) => dayNum(b.lastUpdate) - dayNum(bs[i].lastUpdate));
    gaps.sort((a, b) => a - b);
    console.log(`   window gaps (days): min ${gaps[0]}, median ${gaps[Math.floor(gaps.length / 2)]}, max ${gaps[gaps.length - 1]}`);
  }
  console.log(`wrote ${BOARDS_JSON}`);
}

runMain(import.meta.url, build);
