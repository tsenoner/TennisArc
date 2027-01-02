// The first step of `pnpm elo:scatter`. The chain reads two git-ignored data sets that none of its steps
// creates, so on a fresh checkout it used to abort half-way, at whichever step missed its input first.
// This looks for both up front and names everything that is missing in one message.
import { existsSync, readdirSync } from "node:fs";
import { CSV_CACHE, WAYBACK_DENSE } from "../paths";

const holds = (dir: string, file: RegExp): boolean => existsSync(dir) && readdirSync(dir).some((f) => file.test(f));

const missing: string[] = [];
const boards = ["atp_elo", "atp_season_yelo", "wta_elo", "wta_season_yelo"];
if (boards.some((board) => !holds(WAYBACK_DENSE, new RegExp(`^${board}_ratings_\\d{14}\\.html$`)))) {
  missing.push(
    `the archived Tennis Abstract boards in ${WAYBACK_DENSE}\n` +
      "    fetch them (network, ~144 MB, resumable):  npx tsx research/elo/fetch-wayback.ts",
  );
}
for (const tour of ["ATP", "WTA"]) {
  if (holds(CSV_CACHE, new RegExp(`^${tour}_\\d{4}\\.csv$`))) continue;
  missing.push(
    `the ${tour} season files in ${CSV_CACHE}\n` +
      (tour === "ATP"
        ? "    fetch them from the mirror (network; it has no qualifying rows):  npx tsx research/elo/calibrate.ts"
        : "    they can't be downloaded any more (Sackmann's repo is gone): restore a copy of the cache,\n" +
          "    or point ELO_CACHE_DIR at one"),
  );
}
if (missing.length) {
  console.error(`pnpm elo:scatter can't run, it is missing:\n${missing.map((m) => `  - ${m}`).join("\n")}`);
  process.exitCode = 1;
}
