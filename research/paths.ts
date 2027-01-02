import { resolve } from "node:path";
import { eloCacheDir } from "../ingest/elo-rows";

// Where the offline Elo and ranking-points research keeps its data. Scripts run from the repo root.
const at = (path: string): string => resolve(process.cwd(), path);

/** Season CSVs, 1968 to today: the cache the shipped engine reads too, so ELO_CACHE_DIR moves both. Never
 *  delete them: Sackmann's repos went 404 in July 2026, so the WTA files can't be downloaded again. */
export const CSV_CACHE = eloCacheDir();

/** Archived Tennis Abstract pages: the monthly set unpacked from the committed tarball, and the dense set. */
export const WAYBACK_TARBALL = at("data/wayback/ta-elo-boards-2016-2026.tar.gz");
export const WAYBACK_MONTHLY = at("data/wayback/raw");
export const WAYBACK_DENSE = at("data/wayback/raw-full");

/** Top 40 of every monthly board (committed). */
export const TA_HISTORY = at("research/fixtures/ta-elo-historical.json");

/** The dashboard's folder: its page plus the generated, gitignored JSON it loads. */
export const DASHBOARD_DIR = at("research/elo");
export const BOARDS_JSON = resolve(DASHBOARD_DIR, "boards.json");
export const YELO_BOARDS_JSON = resolve(DASHBOARD_DIR, "yelo-boards.json");
export const yeloScatterJson = (tour: string): string => resolve(DASHBOARD_DIR, `yelo-scatter-${tour}.json`);
export const DASHBOARD_JSON = resolve(DASHBOARD_DIR, "dashboard-data.json");
export const POINTS_JSON = resolve(DASHBOARD_DIR, "points-data.json");

export const POINTS_TABLES = at("research/points/POINTS-TABLES.md");
export const TIER_LISTS = at("research/points/TIER-LISTS.md");
export const POINTS_GROUND_TRUTH = at("research/points/ground-truth.json");
