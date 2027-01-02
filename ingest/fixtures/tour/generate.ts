import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Writes the two season files beside this script: `tsx ingest/fixtures/tour/generate.ts`.
//
// Every row is INVENTED: the events, the players, their ids, the scores. Only the shape is real — the
// fifty columns of a season results file, a byte-order mark on the women's, rows dated by day. No row of a
// real results file may be put here: the sources do not allow their rows to be passed on.
//
// A draw is the classic one (1 v last, and so on), the better-numbered player always wins, and the cases
// the tests lean on are placed by hand below: byes, a walkover, a retirement, a row filed under another
// event's id, a draw whose top seed has no seed, and `draw_size` naming the field in one event and the
// sheet in another.

const HEADER = "tourney_id,tourney_name,surface,draw_size,tourney_level,indoor,tourney_date,match_num,winner_id,winner_seed,winner_entry,winner_name,winner_hand,winner_ht,winner_ioc,winner_age,winner_rank,winner_rank_points,loser_id,loser_seed,loser_entry,loser_name,loser_hand,loser_ht,loser_ioc,loser_age,loser_rank,loser_rank_points,score,best_of,round,minutes,w_ace,w_df,w_svpt,w_1stIn,w_1stWon,w_2ndWon,w_SvGms,w_bpSaved,w_bpFaced,l_ace,l_df,l_svpt,l_1stIn,l_1stWon,l_2ndWon,l_SvGms,l_bpSaved,l_bpFaced".split(",");
const ROUNDS = ["R128", "R64", "R32", "R16", "QF", "SF", "F"];
const GIVEN = ["Arlo", "Bram", "Cato", "Dov", "Eske", "Finn", "Gus", "Hale", "Ivo", "Jory", "Kit", "Lars", "Milo", "Nils", "Odo", "Pax"];
const FAMILY = ["Alder", "Birch", "Cedar", "Dune", "Elm", "Fern", "Gorse", "Heath", "Ivy", "Juniper", "Kelp", "Larch", "Moss", "Nettle", "Oakes", "Pine", "Quill", "Reed", "Sedge", "Thorn", "Umber", "Vale", "Wren", "Yarrow"];
const IOC = ["ESP", "SUI", "GER", "FRA", "GRE", "USA", "NED", "ITA", "CRO", "DEN", "LAT", "ARG"];
const SCORES = ["6-4 6-4", "7-6(5) 6-3", "6-3 3-6 6-2", "6-2 6-1", "7-5 6-7(4) 6-4"];

interface Invented {
  id: string; name: string; level: string; surface: string;
  field: number;        // players in the draw
  drawSize: number;     // what the draw_size column says: the field, or the sheet
  seeds: number; start: number; // start: YYYYMMDD of the first round
  tag: string;          // what the players' ids start with; digits make numeric ids, as the women's file has
  noSeedOne?: boolean;  // the best player carries no seed
  /** Rows to alter, by round and the winner's number: another score, or another event's id. */
  special?: Record<string, { score?: string; tourneyId?: string }>;
}

type Row = Record<string, string | number>;

function player(ev: Pick<Invented, "tag" | "seeds" | "noSeedOne">, k: number, who: "winner" | "loser"): Row {
  const n = k - 1;
  return {
    [`${who}_id`]: `${ev.tag}${String(k).padStart(2, "0")}`,
    [`${who}_seed`]: k <= ev.seeds && !(ev.noSeedOne && k === 1) ? k : "",
    [`${who}_entry`]: k <= ev.seeds ? "" : k % 7 === 0 ? "Q" : k % 11 === 0 ? "WC" : k % 13 === 0 ? "LL" : "",
    [`${who}_name`]: `${GIVEN[n % GIVEN.length]} ${FAMILY[Math.floor(n / GIVEN.length) % FAMILY.length]}-${ev.tag}`,
    [`${who}_hand`]: k % 5 === 0 ? "L" : "R", [`${who}_ht`]: 170 + (k % 25), [`${who}_ioc`]: IOC[(k - 1) % IOC.length],
    [`${who}_age`]: (19 + (k % 15) + 0.5).toFixed(3), [`${who}_rank`]: k, [`${who}_rank_points`]: 9000 - k * 80,
  };
}

/** The classic order of a sheet: 1 v last, and the halves built the same way. */
function sheetOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) { const n = order.length * 2; order = order.flatMap((r) => [r, n + 1 - r]); }
  return order;
}

function rowsOf(ev: Invented): Row[] {
  let sheet = 2;
  while (sheet < ev.field) sheet *= 2;
  let alive: (number | null)[] = sheetOrder(sheet).map((k) => (k <= ev.field ? k : null));
  const rows: Row[] = [];
  for (let round = ROUNDS.length - Math.log2(sheet), day = 0; alive.length > 1; round++, day++) {
    const next: (number | null)[] = [];
    const matches = alive.length / 2;
    for (let i = 0; i < matches; i++) {
      const a = alive[2 * i], b = alive[2 * i + 1];
      if (a === null || b === null) { next.push(a ?? b); continue; } // a bye: no row
      const [w, l] = a < b ? [a, b] : [b, a];
      const special = ev.special?.[`${ROUNDS[round]}:${w}`];
      const score = special?.score ?? SCORES[(w + l + round) % SCORES.length];
      const played = score !== "W/O";
      rows.push({
        tourney_id: special?.tourneyId ?? ev.id, tourney_name: ev.name, surface: ev.surface, draw_size: ev.drawSize,
        tourney_level: ev.level, indoor: "O", tourney_date: ev.start + day, match_num: matches - i,
        ...player(ev, w, "winner"), ...player(ev, l, "loser"),
        score, best_of: 3, round: ROUNDS[round], minutes: played ? 55 + ((w * 7 + l * 3) % 90) : "",
        w_ace: played ? (w * 3 + l) % 12 : "", w_df: played ? (w + l) % 5 : "", l_ace: played ? (l * 2 + w) % 9 : "", l_df: played ? (l + 2 * w) % 6 : "",
      });
      next.push(w);
    }
    alive = next;
  }
  return rows;
}

/** A few rows of an event this path leaves alone: another level, and round-robin rows where it has them. */
function otherRows(id: string, name: string, level: string, rounds: string[], tag: string): Row[] {
  const ev = { tag, seeds: 0 };
  return rounds.map((round, i) => ({
    tourney_id: id, tourney_name: name, surface: "Hard", draw_size: 8, tourney_level: level, indoor: "O", tourney_date: 20260104 + i,
    match_num: i + 1, ...player(ev, i + 1, "winner"), ...player(ev, i + 5, "loser"), score: SCORES[i % SCORES.length], best_of: 3, round,
    minutes: 70 + i, w_ace: 3, w_df: 1, l_ace: 2, l_df: 2,
  }));
}

const csv = (rows: Row[]): string => [HEADER.join(","), ...rows.map((r) => HEADER.map((h) => r[h] ?? "").join(","))].join("\n") + "\n";

// The men's file. Larkhaven: a full draw of 32 (draw_size 32), a retirement in a semi-final. Port Merrow:
// 28 players on a sheet of 32 with draw_size naming the field, a walkover, and one first-round row filed
// under Larkhaven's id. Saltmere: the same field with draw_size naming the sheet.
const LARKHAVEN = "2026-451", PORT_MERROW = "2026-8998";
const men: Row[] = [
  ...otherRows("2026-9900", "Harbour Cup", "A", ["RR", "RR", "RR"], "HC"),
  ...rowsOf({ id: PORT_MERROW, name: "Port Merrow", level: "250", surface: "Hard", field: 28, drawSize: 28, seeds: 8, start: 20260112, tag: "PM",
    special: { "R32:12": { tourneyId: LARKHAVEN }, "QF:3": { score: "W/O" } } }),
  ...otherRows("2026-580", "Meridian Open", "G", ["R128", "R128", "R64"], "MO"),
  ...rowsOf({ id: LARKHAVEN, name: "Larkhaven", level: "500", surface: "Hard", field: 32, drawSize: 32, seeds: 8, start: 20260216, tag: "LK",
    special: { "SF:1": { score: "6-3 2-1 RET" }, "F:1": { score: "6-2 7-6(4)" } } }),
  ...rowsOf({ id: "2026-301", name: "Saltmere", level: "250", surface: "Clay", field: 28, drawSize: 32, seeds: 8, start: 20260302, tag: "SM" }),
  ...otherRows("2026-M-DC-2026-QLS-M-AAA-BBB-01", "Nations Cup QLS R1: AAA vs BBB", "D", ["RR", "RR"], "NC"),
  ...otherRows("2026-605", "Season Finals", "F", ["RR", "RR", "SF", "F"], "SF"),
];

// The women's file, with its byte-order mark and numeric ids. Larkhaven: 56 players on a sheet of 64, a
// 1000. Quillby: 30 players on a sheet of 32, and the best of them carries no seed, as the women's file
// often leaves its top seed.
const women: Row[] = [
  ...otherRows("2026-581", "Meridian Open", "G", ["R128", "R128", "R64"], "77"),
  ...rowsOf({ id: "2026-1003", name: "Larkhaven", level: "1000", surface: "Hard", field: 56, drawSize: 56, seeds: 16, start: 20260208, tag: "2031" }),
  ...rowsOf({ id: "2026-2014", name: "Quillby", level: "500", surface: "Grass", field: 30, drawSize: 30, seeds: 8, start: 20260615, tag: "2044", noSeedOne: true }),
  ...otherRows("2026-808", "Season Finals", "F", ["RR", "RR", "SF", "F"], "88"),
];

const here = (name: string): string => fileURLToPath(new URL(`./${name}`, import.meta.url));
writeFileSync(here("2026.csv"), csv(men));
writeFileSync(here("2026_wta.csv"), `\uFEFF${csv(women)}`);
console.log(`2026.csv: ${men.length} rows; 2026_wta.csv: ${women.length} rows`);
