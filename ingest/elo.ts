import type { Player, PlayerElo, Tour } from "../src/model";
import { fullKey } from "../src/names";
import { fetchText } from "./sources";

const ELO_URL: Record<Tour, string> = {
  ATP: "https://tennisabstract.com/reports/atp_elo_ratings.html",
  WTA: "https://tennisabstract.com/reports/wta_elo_ratings.html",
};

export interface EloEntry {
  name: string;
  elo: PlayerElo;
}

const numOrNull = (s: string): number | null => {
  const v = Number.parseFloat(s);
  return Number.isFinite(v) ? v : null;
};

/** The text of every `<td>`, row by row, of a Tennis Abstract report page (header rows have none). */
export function tableRows(html: string): string[][] {
  return (html.match(/<tr[^>]*>[\s\S]*?<\/tr>/g) ?? []).map((row) =>
    [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) =>
      m[1].replace(/<[^>]+>/g, "").replace(/&nbsp;|\u00a0/g, " ").trim()));
}

/** Parse a Tennis Abstract Elo ratings HTML table into a name→ratings map. */
export function parseEloTable(html: string): Map<string, EloEntry> {
  const out = new Map<string, EloEntry>();
  for (const cells of tableRows(html)) {
    if (cells.length < 11) continue;
    const name = cells[1];
    if (!name) continue;
    out.set(fullKey(name), {
      name,
      elo: {
        overall: numOrNull(cells[3]),
        hard: numOrNull(cells[6]),
        clay: numOrNull(cells[8]),
        grass: numOrNull(cells[10]),
      },
    });
  }
  return out;
}

/**
 * Mutate `players`: attach ELO from `elo` by normalized name.
 * Unmatched players get `elo: null`. Returns match stats for logging/curation.
 */
export function applyElo(
  players: Record<string, Player>,
  elo: Map<string, EloEntry>,
): { matched: number; unmatched: string[] } {
  let matched = 0;
  const unmatched: string[] = [];
  for (const p of Object.values(players)) {
    const entry = elo.get(fullKey(p.name));
    if (entry) {
      p.elo = entry.elo;
      matched++;
    } else {
      p.elo = null;
      unmatched.push(p.name);
    }
  }
  return { matched, unmatched };
}

/** Fetch + parse the current Tennis Abstract Elo table for a tour (plain HTTPS, no Cloudflare). */
export async function fetchElo(tour: Tour): Promise<Map<string, EloEntry>> {
  return parseEloTable(await fetchText(ELO_URL[tour], "elo", tour));
}
