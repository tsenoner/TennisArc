// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildSunburst, nodeAt } from "../derive/bracket";
import { eliminatedSet } from "../derive/standings";
import { player } from "../fixtures/entities";
import { makeSyntheticSnapshot } from "../fixtures/synthetic";
import { isPlaceholderPlayer, winnerId, type Snapshot } from "../model";
import {
  drawnIn, findPlayers, latestMatch, renderOptions, renderSearch, roundInWords, searchStatus, standing,
} from "./search";

// The synthetic draw calls everyone "Player N"; a search needs names that differ.
const NAMES = [
  "Flavio Cobolli", "Jacob Fearnley", "Alex de Minaur", "Marin Čilić",
  "Félix Auger-Aliassime", "Jan-Lennard Struff", "Łukasz Kubot", "Christopher O'Connell",
];
/** A draw whose first eight players carry NAMES (the rest stay "Player N"). */
function named(drawSize = 8, completedRounds?: number): Snapshot {
  const s = makeSyntheticSnapshot({ tour: "ATP", drawSize, seed: 3, completedRounds });
  NAMES.forEach((name, i) => { s.players[`p${i}`].name = name; });
  return s;
}
const ALL = 999;
const DATA = fileURLToPath(import.meta.url).replace(/src\/render\/[^/]+$/, "public/data/slams"); // jsdom's URL isn't Node's
const ids = (s: Snapshot, typed: string, limit = ALL) => findPlayers(s, typed, limit).hits.map((h) => h.id);
const marked = (s: Snapshot, typed: string) =>
  findPlayers(s, typed, ALL).hits.map((h) => h.marks.map(([a, b]) => h.name.slice(a, b)).join("|"));

describe("findPlayers", () => {
  const s = named();

  it("matches the start of any part of a name, never its middle", () => {
    expect(ids(s, "cob")).toEqual(["p0"]);            // Cobolli, not Jacob Fearnley
    expect(ids(s, "fla")).toEqual(["p0"]);            // a first name is a part too
    expect(ids(s, "olli")).toEqual([]);
    expect(ids(s, "ali")).toEqual(["p4"]);            // a hyphen starts a new part
    expect(ids(s, "len")).toEqual(["p5"]);
  });

  it("ignores accents, case and apostrophes, on either side", () => {
    expect(ids(s, "cilic")).toEqual(["p3"]);
    expect(ids(s, "ČILIĆ")).toEqual(["p3"]);
    expect(ids(s, "luk")).toEqual(["p6"]);            // Ł has no decomposition: names.ts maps it
    expect(ids(s, "felix au")).toEqual(["p4"]);
    expect(ids(s, "oconn")).toEqual(["p7"]);
    expect(ids(s, "o'conn")).toEqual(["p7"]);
  });

  it("takes several parts in any order, each starting a part of the name", () => {
    expect(ids(s, "de min")).toEqual(["p2"]);
    expect(ids(s, "minaur alex")).toEqual(["p2"]);
    expect(ids(s, "alex cob")).toEqual([]);
  });

  it("marks what was typed in the name as it is written", () => {
    expect(marked(s, "cob")).toEqual(["Cob"]);
    expect(marked(s, "cil")).toEqual(["Čil"]);
    expect(marked(s, "cilic")).toEqual(["Čilić"]);
    expect(marked(s, "ali")).toEqual(["Ali"]);
    expect(marked(s, "de min")).toEqual(["de|Min"]);
    expect(marked(s, "oc")).toEqual(["O'C"]);
    expect(marked(s, "luk")).toEqual(["Łuk"]);
  });

  it("shows how an unseeded player got in where a seed would be", () => {
    const s = named();
    Object.assign(s.players.p0, { seed: null, entry: "WC" });
    const html = renderOptions(findPlayers(s, s.players.p0.name, ALL).hits, s.rounds.length, 0);
    expect(html).toContain('<span class="seed entry" role="img" aria-label="wild card" title="Wild card">WC</span>');
  });
  it("finds a seed by its number, and only that seed", () => {
    const big = named(64);
    const twelfth = Object.values(big.players).find((p) => p.seed === 12)!;
    expect(ids(big, "12")).toEqual([twelfth.id]);
    expect(ids(big, " 1 ")).toEqual([Object.values(big.players).find((p) => p.seed === 1)!.id]);
    expect(ids(big, "64")).toEqual([]);               // nobody is seeded that low
  });

  it("finds a nation by the start of its code or of its name", () => {
    const big = named(64);
    const from = (code: string) => Object.values(big.players).filter((p) => p.country === code).map((p) => p.id).sort();
    expect(ids(big, "ita").sort()).toEqual(from("ITA"));
    expect(ids(big, "ital").sort()).toEqual(from("ITA"));
    expect(ids(big, "GB").sort()).toEqual(from("GBR"));
    expect(ids(big, "great brit").sort()).toEqual(from("GBR"));
    expect(ids(big, "united st").sort()).toEqual(from("USA"));
    expect(from("ITA").length).toBeGreaterThan(1);
  });

  it("puts a name before a nation", () => {
    const big = named(64);
    const other = Object.values(big.players).find((p) => p.country !== "ITA" && p.seed == null)!;
    other.name = "Italo Rossi";
    const { hits } = findPlayers(big, "ita", ALL);
    expect(hits[0].id).toBe(other.id);
    expect(hits.slice(1).every((h) => h.country === "ITA")).toBe(true);
  });

  it("lists whoever is still in first, then the better seed, then by name", () => {
    const big = named(64, 2); // two rounds played: a quarter of the draw is still in
    const { hits } = findPlayers(big, "player", ALL);
    const out = eliminatedSet(big);
    const expected = [...hits].sort((a, b) =>
      Number(out.has(a.id)) - Number(out.has(b.id)) || (a.seed ?? 1e9) - (b.seed ?? 1e9) || a.name.localeCompare(b.name));
    expect(hits.map((h) => h.id)).toEqual(expected.map((h) => h.id));
    expect(hits.every((h) => h.alive === !out.has(h.id))).toBe(true);
    // the fixture has all four kinds, so every step of the order is exercised
    for (const alive of [true, false]) for (const seeded of [true, false]) {
      expect(hits.filter((h) => h.alive === alive && (h.seed != null) === seeded).length, `${alive} ${seeded}`).toBeGreaterThan(1);
    }
  });

  it("shows no more than the limit, and still counts them all", () => {
    const big = named(64);
    const found = findPlayers(big, "player", 6);
    expect(found.hits).toHaveLength(6);
    expect(found.total).toBe(64 - NAMES.length);
  });

  it("finds nothing for an empty field, or for a slot nobody has been drawn into", () => {
    expect(findPlayers(s, "   ", ALL)).toEqual({ total: 0, hits: [] });
    const withSlot = named();
    withSlot.players.x = player("x", { name: "R16P1" });
    expect(ids(withSlot, "r")).toEqual([]);
  });

  for (const file of ["2026/atp-wimbledon", "2025/wta-roland-garros"]) {
    it(`finds every player of ${file} by their surname, and by their whole name`, () => {
      const snap: Snapshot = JSON.parse(readFileSync(`${DATA}/${file}.json`, "utf8"));
      const players = Object.values(snap.players).filter((p) => !isPlaceholderPlayer(p));
      expect(players.length).toBeGreaterThanOrEqual(128);
      for (const p of players) {
        expect(ids(snap, p.name.split(" ").pop()!), p.name).toContain(p.id);
        expect(ids(snap, p.name), p.name).toContain(p.id);
        expect(ids(snap, p.name.toUpperCase().normalize("NFD").replace(/\p{Diacritic}/gu, "")), p.name).toContain(p.id);
      }
    });
  }
});

describe("where a player stands", () => {
  it("names the last three rounds, and numbers the ones before", () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((i) => roundInWords(i, 7))).toEqual(
      ["first round", "second round", "third round", "fourth round", "quarterfinal", "semifinal", "final"]);
    expect([0, 1, 2].map((i) => roundInWords(i, 3))).toEqual(["quarterfinal", "semifinal", "final"]);
  });

  it("says it in plain words", () => {
    expect(standing({ alive: true, reached: 7 }, 7)).toBe("Champion");
    expect(standing({ alive: false, reached: 6 }, 7)).toBe("Runner-up");
    expect(standing({ alive: true, reached: 6 }, 7)).toBe("In the final");
    expect(standing({ alive: true, reached: 5 }, 7)).toBe("In the semifinal");
    expect(standing({ alive: false, reached: 1 }, 7)).toBe("Out in the second round");
    expect(standing({ alive: true, reached: 0 }, 7)).toBe("In the first round");
  });

  it("reads it off the draw: the champion, the runner-up, and a first-round loser", () => {
    const s = named(16);
    const final = Object.values(s.matches).find((m) => m.nextMatchId === null)!;
    const champion = winnerId(final)!, runnerUp = final.p1 === champion ? final.p2! : final.p1!;
    const first = s.matches["0-0"], loser = first.winner === "p1" ? first.p2! : first.p1!;
    const where = (id: string) => {
      const hit = findPlayers(s, s.players[id].name, ALL).hits.find((h) => h.id === id)!;
      return standing(hit, s.rounds.length);
    };
    expect(where(champion)).toBe("Champion");
    expect(where(runnerUp)).toBe("Runner-up");
    expect(where(loser)).toBe("Out in the first round");
  });
});

describe("latestMatch", () => {
  it("is the last round a player played, or the one they are due to play", () => {
    const s = named(8, 1); // the first round is played, the rest is to come
    const first = s.matches["0-0"];
    const winner = winnerId(first)!, loser = first.p1 === winner ? first.p2! : first.p1!;
    expect(latestMatch(s, loser)).toBe(first);
    expect(latestMatch(s, winner)).toBe(s.matches[first.nextMatchId!]);
    expect(latestMatch(s, "nobody")).toBeUndefined();
  });
});

describe("drawnIn", () => {
  it("says whether a player was drawn into a part of the wheel", () => {
    const s = named();
    const tree = buildSunburst(s);
    const quarter = nodeAt(tree, "r.0.0")!;
    const inside = Object.keys(s.players).filter((id) => drawnIn(quarter, id));
    expect(inside.sort()).toEqual([s.matches["0-0"].p1, s.matches["0-0"].p2].sort());
    expect(Object.keys(s.players).every((id) => drawnIn(tree, id))).toBe(true);
  });
});

describe("the search's markup", () => {
  it("is a dialog holding a combobox wired to its listbox and its status line", () => {
    const el = document.createElement("div");
    el.innerHTML = renderSearch();
    const input = el.querySelector("input")!;
    expect(el.querySelector('[role="dialog"]')!.getAttribute("aria-label")).toBe("Find a player");
    expect(input.getAttribute("role")).toBe("combobox");
    expect(input.getAttribute("aria-autocomplete")).toBe("list");
    expect(input.getAttribute("aria-expanded")).toBe("false");
    expect(el.querySelector(`#${input.getAttribute("aria-controls")}`)!.getAttribute("role")).toBe("listbox");
    expect(el.querySelector(`#${input.getAttribute("aria-describedby")}`)!.getAttribute("role")).toBe("status");
    for (const b of el.querySelectorAll("button")) expect(b.getAttribute("aria-label")).toBeTruthy();
  });

  it("writes each suggestion as an option: flag, name with the typed part in bold, seed, standing", () => {
    const s = named();
    const { hits } = findPlayers(s, "cob", ALL);
    const el = document.createElement("ul");
    el.innerHTML = renderOptions(hits, s.rounds.length, 0);
    const option = el.querySelector('[role="option"]')!;
    expect(option.id).toBe("find-opt-0");
    expect(option.getAttribute("aria-selected")).toBe("true");
    expect(option.getAttribute("data-player")).toBe("p0");
    expect(option.querySelector(".nm")!.innerHTML).toBe("Flavio <b>Cob</b>olli");
    expect(option.querySelector(".seed")!.textContent).toBe(`seed ${s.players.p0.seed}`);
    expect(option.querySelector("img.flag")!.getAttribute("alt")).toBe(s.players.p0.country);
    expect(option.querySelector(".find-where")!.textContent).toBe(standing(hits[0], s.rounds.length));
  });

  it("escapes a name, and an id, on their way into the page", () => {
    const s = named();
    s.players.p0.name = `Flavio <img src=x onerror=alert(1)> "Cobolli"`;
    const html = renderOptions(findPlayers(s, "cob", ALL).hits, s.rounds.length, 0);
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    const odd = renderOptions([{ id: `"><i>`, name: "A", country: "", seed: null, entry: null, alive: true, reached: 0, marks: [] }], 3, -1);
    expect(odd).toContain('data-player="&quot;&gt;&lt;i&gt;"');
  });

  it("says what to type, how many it found, or that it found nobody", () => {
    const s = named(64);
    expect(searchStatus("", findPlayers(s, "", 6))).toBe("Type a name, a seed or a country");
    expect(searchStatus("cob", findPlayers(s, "cob", 6))).toBe("1 player found");
    expect(searchStatus("player", findPlayers(s, "player", 6))).toBe("56 players found, showing the first 6");
    expect(searchStatus(" zzz ", findPlayers(s, " zzz ", 6))).toBe("No player in this draw matches “zzz”");
  });
});
