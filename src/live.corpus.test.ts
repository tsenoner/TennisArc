// The live join against every draw we hold. For each player of each committed snapshot, the short
// forms Flashscore could list them under are derived from their name, and every match of the draw
// is then offered to joinLive as a feed record under those forms. The join has to put each record on
// its own match, the right way round — or refuse it as ambiguous. A record on the WRONG match, or
// one lost for any other reason, fails the suite. Then the snapshot is put a round behind the feed:
// with a round not paired yet, none of its records may land anywhere.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, it, expect } from "vitest";
import { joinLive } from "./live";
import { isPlaceholderPlayer, type LiveRecord, type Match, type Snapshot } from "./model";
import { flashNameMatch, PARTICLES, parseFlashName, parseFullName, SUFFIXES } from "./names";

const ROOT = join(__dirname, "..", "public", "data", "slams");
const snapshots = (): Array<{ file: string; snap: Snapshot }> =>
  readdirSync(ROOT).sort().flatMap((year) =>
    readdirSync(join(ROOT, year)).filter((f) => f.endsWith(".json")).sort().map((f) => ({
      file: `${year}/${f}`, snap: JSON.parse(readFileSync(join(ROOT, year, f), "utf8")) as Snapshot,
    })));

const isParticle = (w: string): boolean => PARTICLES.has(w.toLowerCase());
const isSuffix = (w: string): boolean => SUFFIXES.has(w.replace(/\.$/, "").toLowerCase());
const initial = (w: string): string => `${w.split("-").map((p) => p[0]).join("-")}.`; // "Jan-Lennard" → "J-L."

/** The Flashscore-style short forms a full name could be listed under — "Surname I." first, then the
 *  variants: every given name abbreviated, a compound surname, a later given name as the known one. */
function flashForms(name: string): string[] {
  const w = name.replace(/\([^)]*\)/g, " ").trim().split(/\s+/).filter((x) => x && !isSuffix(x));
  if (w.length < 2) return [];
  if (/^\p{L}\.$/u.test(w[w.length - 1])) return [w.join(" ")];                  // held as "Glatch A." already
  if (/^\p{L}\.$/u.test(w[0])) return [`${w.slice(1).join(" ")} ${w[0]}`];      // held as "G. García-López"
  const last = w[w.length - 1], first = w[0];
  const forms = [`${last} ${initial(first)}`];
  if (first.includes("-")) forms.push(`${last} ${first[0]}.`);                   // "Struff J."
  if (w.length >= 3) {
    const middles = w.slice(1, -1).filter((x) => !isParticle(x));
    forms.push(`${w.slice(1).join(" ")} ${initial(first)}`);                     // "Bautista Agut R.", "De Minaur A."
    if (middles.length) {
      forms.push(`${last} ${[first, ...middles].map(initial).join(" ")}`);       // "Cerundolo J. M."
      forms.push(`${last} ${initial(middles[0])}`);                              // "Vallejo D." (Adolfo Daniel)
    }
    if (w.length >= 4) forms.push(`${w.slice(2).join(" ")} ${initial(first)} ${initial(w[1])}`); // "Del Potro J. M."
  }
  return [...new Set(forms)];
}

interface Tally { records: number; joined: number; ambiguous: number; lost: number; wrong: number }
const tally = (): Tally => ({ records: 0, joined: 0, ambiguous: 0, lost: 0, wrong: 0 });

describe("the live join over every committed draw", () => {
  // [plain "Surname I." on both sides, a variant form on one side]
  const tallies = [tally(), tally()];
  const sides = { names: 0, alone: 0, shared: 0, absent: 0 };
  const ambiguous: string[] = [], failures: string[] = [];
  const namesakes = new Set<string>();
  const behind = { records: 0, joined: 0 };
  let draws = 0, players = 0;

  beforeAll(() => { for (const { file, snap } of snapshots()) {
    draws++;
    const real = Object.values(snap.players).filter((p) => !isPlaceholderPlayer(p));
    players += real.length;
    const forms = new Map(real.map((p) => [p.id, flashForms(p.name)]));
    const full = real.map((p) => [p.id, parseFullName(p.name)] as const);

    // one name against the draw: is the player the only one at the best grade?
    for (const p of real) for (const form of forms.get(p.id)!) {
      sides.names++;
      const flash = parseFlashName(form)!;
      const grades = full.map(([id, f]) => [id, flashNameMatch(flash, f)] as const);
      const top = Math.max(...grades.map(([, g]) => g));
      const best = grades.filter(([, g]) => g === top && g > 0).map(([id]) => id);
      if (!best.includes(p.id)) { sides.absent++; failures.push(`${file}: "${form}" does not read as ${p.name}`); }
      else if (best.length === 1) sides.alone++;
      else { sides.shared++; namesakes.add(`${form} (${best.map((id) => snap.players[id].name).sort().join(" / ")})`); }
    }

    // every match as feed records, on the draw with nothing decided yet (a match in play is never
    // joined to a decided one). A batch holds one record per match, so the patch says which landed where.
    const open = (unpaired?: number): Snapshot => ({
      ...snap,
      matches: Object.fromEntries(Object.values(snap.matches).map((m) =>
        [m.id, { ...m, winner: null, p2: m.roundIndex === unpaired ? null : m.p2 }])),
    });
    const undecided = open();
    const batches: Array<Array<{ r: LiveRecord; m: Match; homeIsP1: boolean }>> = [];
    for (const m of Object.values(snap.matches)) {
      const f1 = (m.p1 && forms.get(m.p1)) || [], f2 = (m.p2 && forms.get(m.p2)) || [];
      if (!f1.length || !f2.length) continue;
      const pairs = [[f1[0], f2[0]], ...f1.slice(1).map((f) => [f, f2[0]]), ...f2.slice(1).map((f) => [f1[0], f])];
      pairs.forEach(([a, b], i) => {
        const homeIsP1 = i % 2 === 0; // both ways round
        const r: LiveRecord = { id: `${m.id}#${i}`, stage: 2, home: homeIsP1 ? a : b, away: homeIsP1 ? b : a, setsWon: [0, 0], sets: [] };
        (batches[i] ??= []).push({ r, m, homeIsP1 });
      });
    }
    batches.forEach((batch, i) => {
      const now = tallies[i ? 1 : 0];
      const { patch, unjoined } = joinLive(undecided, batch.map((b) => b.r));
      const missed = new Map(unjoined.map((u) => [u.id, u.reason]));
      for (const { r, m, homeIsP1 } of batch) {
        const label = `${file} ${m.id}: ${r.home} – ${r.away}`;
        now.records++;
        const got = patch[m.id]?.flash;
        if (got?.id === r.id && got.homeIsP1 === homeIsP1) now.joined++;
        else if (missed.get(r.id) === "ambiguous") { now.ambiguous++; ambiguous.push(label); }
        else if (missed.has(r.id)) { now.lost++; failures.push(`${label} [${missed.get(r.id)}]`); }
        else { now.wrong++; failures.push(`${label} [joined to the wrong match or the wrong way round]`); }
      }
    });

    // the snapshot a round behind: the round's matches are not paired, so its records belong nowhere
    for (const round of new Set((batches[0] ?? []).map((b) => b.m.roundIndex))) {
      const records = batches[0].filter((b) => b.m.roundIndex === round).map((b) => b.r);
      const { patch } = joinLive(open(round), records);
      behind.records += records.length;
      for (const [id, { flash }] of Object.entries(patch)) {
        behind.joined++;
        failures.push(`${file}: with round ${round} unpaired, ${flash!.id} landed on ${id}`);
      }
    }
  } }, 60_000);

  const line = (t: Tally): string =>
    `${t.joined}/${t.records} joined, ${t.ambiguous} refused as ambiguous, ${t.lost} lost, ${t.wrong} wrong`;

  it("joins every record to its own match, the right way round, or refuses it as ambiguous", () => {
    console.log(
      `live-join corpus: ${draws} draws, ${players} players, ${sides.names} short names\n` +
      `  one name alone: ${sides.alone} read as the player and nobody else, ${sides.shared} shared with a namesake ` +
      `(${namesakes.size} distinct), ${sides.absent} not read\n` +
      `  plain "Surname I." records: ${line(tallies[0])}\n` +
      `  variant-form records:       ${line(tallies[1])}\n` +
      `  a round behind the feed:    ${behind.joined}/${behind.records} of the unpaired round's records landed on another match\n` +
      `  namesakes the pair settled: ${[...namesakes].sort().join("; ")}` +
      (ambiguous.length ? `\n  refused as ambiguous:\n    ${ambiguous.join("\n    ")}` : ""),
    );
    expect(draws).toBeGreaterThan(100);
    expect(failures).toEqual([]);
    expect(behind.records).toBeGreaterThan(10_000);
    for (const t of tallies) {
      expect(t).toMatchObject({ lost: 0, wrong: 0 });
      expect(t.joined + t.ambiguous).toBe(t.records);
    }
  });
});
