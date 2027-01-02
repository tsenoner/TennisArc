import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ageOn, birthdayInWindow, eloProvenance, formatBirthday, nameCode, nameForms, projectFavorite, shortSurname, surfaceElo, surname, winProbability } from "./player";
import { match, player } from "../fixtures/entities";
import type { EloMeta, Player, Snapshot } from "../model";

const mkPlayer = (o: Partial<Player>): Player => player("x", o);

describe("surname: the whole family name, as the player is known", () => {
  it.each([
    ["Jannik Sinner", "Sinner"], ["Alex de Minaur", "de Minaur"], ["Alejandro Davidovich Fokina", "Davidovich Fokina"],
    ["Pablo Carreno Busta", "Carreno Busta"], ["Roberto Bautista Agut", "Bautista Agut"], ["Botic van de Zandschulp", "van de Zandschulp"],
    ["Luca Van Assche", "Van Assche"], ["Felix Auger-Aliassime", "Auger-Aliassime"], ["Giovanni Mpetshi Perricard", "Mpetshi Perricard"],
    ["Jan-Lennard Struff", "Struff"], ["Juan Manuel Cerundolo", "Cerundolo"], ["Maria Camila Osorio Serrano", "Camila Osorio Serrano"],
    ["Sinner", "Sinner"], ["", ""],
  ])("%s → %s", (name, family) => expect(surname(name)).toBe(family));
  it("takes the family name from the slug, which starts with it, whatever the given names are", () => {
    const p = (name: string, sofaSlug: string | null) => ({ name, sofaSlug });
    expect(surname(p("Anna Karolina Schmiedlova", "schmiedlova-anna-karolina"))).toBe("Schmiedlova");
    expect(surname(p("Alejandro Davidovich Fokina", "davidovich-fokina-alejandro"))).toBe("Davidovich Fokina");
    expect(surname(p("Felix Auger-Aliassime", "auger-aliassime-felix"))).toBe("Auger-Aliassime");
    expect(surname(p("Marin Čilić", "cilic-marin"))).toBe("Čilić");
    expect(surname(p("Botic van de Zandschulp", "van-de-zandschulp-botic"))).toBe("van de Zandschulp");
    // a slug that says nothing useful leaves the name's own rule in charge
    expect(surname(p("Juan Manuel Cerundolo", null))).toBe("Cerundolo");
    expect(surname(p("Alex de Minaur", "someone-else"))).toBe("de Minaur");
  });
  it("drops what is not part of the name", () => {
    expect(surname("Martin Damm Jr")).toBe("Damm");
    expect(surname("Yibing Wu (CHN)")).toBe("Wu");
  });
});

describe("the shorter ways to write a family name", () => {
  it("shortens a double name to its last, with the first's initial", () => {
    expect(shortSurname("Davidovich Fokina")).toBe("D-Fokina");
    expect(shortSurname("Auger-Aliassime")).toBe("A-Aliassime");
    expect(shortSurname("van de Zandschulp")).toBe("vd Zandschulp");
  });
  it("leaves alone what is short as it stands", () => {
    expect(shortSurname("Sinner")).toBe("");
    expect(shortSurname("de Minaur")).toBe("");   // never "d Minaur"
  });
  it("has a three-letter code for the tightest spot", () => {
    expect(nameCode("de Minaur")).toBe("DEM");
    expect(nameCode("Auger-Aliassime")).toBe("AUG");
    expect(nameCode("Wu")).toBe("WU");
  });
  it("lists them best first, breaking a long name at the space or hyphen nearest its middle", () => {
    expect(nameForms("Sinner")).toEqual([["Sinner"], ["SIN"]]);
    expect(nameForms("Wu")).toEqual([["Wu"]]);
    expect(nameForms("de Minaur")).toEqual([["de Minaur"], ["de", "Minaur"], ["DEM"]]);
    expect(nameForms("Auger-Aliassime")).toEqual([["Auger-Aliassime"], ["Auger-", "Aliassime"], ["A-Aliassime"], ["AUG"]]);
    expect(nameForms("van de Zandschulp")).toEqual([["van de Zandschulp"], ["van de", "Zandschulp"], ["vd Zandschulp"], ["VAN"]]);
  });
  it("never loses a letter: every form of every name is the name, a known short form, or its code", () => {
    for (const family of ["Davidovich Fokina", "Mpetshi Perricard", "Bautista Agut", "Haddad Maia", "Sorribes Tormo", "van Rijthoven"]) {
      const [full, lines] = nameForms(family);
      expect(full).toEqual([family]);
      expect(lines.join(" ")).toBe(family);
    }
  });
});

describe("surfaceElo", () => {
  it("picks the slam surface, falling back to overall then null", () => {
    const p = mkPlayer({ elo: { overall: 2000, hard: 2100, clay: 1900, grass: 1800 } });
    expect(surfaceElo(p, "Clay")).toBe(1900);
    expect(surfaceElo(p, "Grass")).toBe(1800);
    expect(surfaceElo(p, "Hard")).toBe(2100);
    expect(surfaceElo(mkPlayer({ elo: { overall: 2000, hard: null, clay: null, grass: null } }), "Clay")).toBe(2000);
    expect(surfaceElo(mkPlayer({ elo: null }), "Clay")).toBeNull();
  });
  it("recognises the long surface names SofaScore uses", () => {
    const p = mkPlayer({ elo: { overall: 1, hard: 2, clay: 3, grass: 4 } });
    expect(["Hardcourt outdoor", "Red clay", "Natural grass"].map((s) => surfaceElo(p, s))).toEqual([2, 3, 4]);
  });
});

describe("projectFavorite", () => {
  const players: Record<string, Player> = {
    a: mkPlayer({ id: "a", seed: 5, ranking: 20, elo: { overall: 1900, hard: 1900, clay: 2200, grass: 1900 } }),
    b: mkPlayer({ id: "b", seed: 1, ranking: 2, elo: { overall: 2100, hard: 2100, clay: 2000, grass: 2100 } }),
    c: mkPlayer({ id: "c", seed: null, ranking: 50, elo: null }),
    d: mkPlayer({ id: "d", seed: null, ranking: 80, elo: null }),
  };
  it("favours higher SURFACE elo (clay specialist beats higher overall seed)", () => {
    expect(projectFavorite(players, "a", "b", "Clay")).toBe("a"); // a clay 2200 > b clay 2000
    expect(projectFavorite(players, "a", "b", "Hard")).toBe("b"); // b hard 2100 > a hard 1900
  });
  it("falls back to ranking then seed when elo is missing", () => {
    expect(projectFavorite(players, "c", "d", "Clay")).toBe("c"); // c rank 50 < d rank 80
  });
  it("lets a ranking outweigh a seed, and a seed decide when neither is ranked", () => {
    const favourite = (a: Partial<Player>, b: Partial<Player>) =>
      projectFavorite({ a: player("a", a), b: player("b", b) }, "a", "b", "Clay");
    expect(favourite({ seed: 1, ranking: 50 }, { seed: 9, ranking: 2 })).toBe("b");
    expect(favourite({ ranking: 40 }, { ranking: 12 })).toBe("b");
    expect(favourite({ seed: 9 }, { seed: 2 })).toBe("b");
  });
  it("handles null participants (TBD)", () => {
    expect(projectFavorite(players, null, "b", "Clay")).toBe("b");
    expect(projectFavorite(players, "a", null, "Clay")).toBe("a");
    expect(projectFavorite(players, null, null, "Clay")).toBeNull();
  });
});

describe("winProbability", () => {
  it("is 0.5 for equal elo and rises with the gap", () => {
    expect(winProbability(2000, 2000)).toBe(0.5);
    expect(winProbability(2200, 2000)).toBeCloseTo(0.7597, 3);
    expect(winProbability(2000, 2200)).toBeCloseTo(0.2403, 3);
    expect(winProbability(2300, 2000)).toBeGreaterThan(winProbability(2200, 2000));
    expect(winProbability(2200, 2000) + winProbability(2000, 2200)).toBeCloseTo(1, 12);
  });
});

describe("eloProvenance: where a snapshot's ratings come from", () => {
  const elo = (overall: number | null) => ({ overall, hard: null, clay: null, grass: null });
  const snap = (ratings: Array<number | null | undefined>, eloMeta?: EloMeta): Snapshot => ({
    schemaVersion: 2, generatedAt: "2026-07-13T23:44:19.450Z", tour: "ATP",
    tournament: { slam: "wimbledon", name: "Wimbledon", year: 2026, surface: "Grass", sofaUniqueTournamentId: 1, sofaSeasonId: 1, drawSize: 128, eloMeta },
    players: Object.fromEntries(ratings.map((r, i) => [`p${i}`, player(`p${i}`, { elo: r === undefined ? null : elo(r) })])),
    matches: { "0-0": match({ id: "0-0" }) }, rounds: [],
  });
  const seed = (file: string): Snapshot => JSON.parse(readFileSync(new URL(`../../public/data/slams/${file}`, import.meta.url), "utf8"));

  it("is what the snapshot says, when it says", () => {
    const meta: EloMeta = { source: "ta-board", asOf: "2026-06-29" };
    expect(eloProvenance(snap([1913.237884974346], meta))).toBe(meta);
    expect(eloProvenance(snap([], { source: "replay", asOf: null }))).toEqual({ source: "replay", asOf: null });
  });
  it("is nothing for a snapshot without ratings", () => {
    expect(eloProvenance(snap([]))).toBeNull();
    expect(eloProvenance(snap([undefined, null]))).toBeNull();
  });
  it("tells an older snapshot's replay by its unrounded numbers, and can't date it", () => {
    expect(eloProvenance(snap([2193, undefined, 1913.237884974346]))).toEqual({ source: "replay", asOf: null });
    expect(eloProvenance(snap([1913.25]))).toEqual({ source: "replay", asOf: null });
    expect(eloProvenance(seed("2025/atp-wimbledon.json"))).toEqual({ source: "replay", asOf: null });
  });
  it("takes one-decimal numbers for Tennis Abstract's board, as old as the snapshot", () => {
    // every tenth, so a rating that doesn't survive the rounding check as a float would show here
    expect(eloProvenance(snap([2075.5, 1661.6, 1946.2, 1746, null, ...Array.from({ length: 10 }, (_, i) => 1600 + i / 10)])))
      .toEqual({ source: "ta-board", asOf: "2026-07-13" });
  });
  it("says of such a snapshot with matches played that its board was read after the start", () => {
    // before the freeze every refresh read the board again, so these ratings are the last day's
    const played = snap([2075.5, 1661.6]);
    played.matches["0-0"].status = "live";
    expect(eloProvenance(played)).toEqual({ source: "ta-board", asOf: "2026-07-13", afterStart: true });
    expect(eloProvenance(seed("2026/atp-wimbledon.json"))).toEqual({ source: "ta-board", asOf: "2026-07-13", afterStart: true });
  });
});

describe("age + birthday helpers", () => {
  it("ageOn computes integer age as of a date", () => {
    expect(ageOn("1987-05-22", "2026-06-07")).toBe(39);
    expect(ageOn("1987-05-22", "2026-05-21")).toBe(38); // before birthday that year
    expect(ageOn(null, "2026-06-07")).toBeNull();
  });
  it("birthdayInWindow detects a birthday within N days before the reference", () => {
    expect(birthdayInWindow("2000-05-28", "2026-06-07", 16)).toBe(true);  // 28 May within ~2wk before 7 Jun
    expect(birthdayInWindow("2000-01-01", "2026-06-07", 16)).toBe(false);
    expect(birthdayInWindow(null, "2026-06-07", 16)).toBe(false);
  });
  it("formatBirthday gives a short day-month label", () => {
    expect(formatBirthday("1987-05-22")).toBe("22 May");
    expect(formatBirthday(null)).toBe("");
  });
});
