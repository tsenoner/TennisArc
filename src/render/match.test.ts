// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { matchInsight, type MatchInsight } from "../derive/insight";
import { makeSyntheticSnapshot } from "../fixtures/synthetic";
import { matchState, renderMatchCard } from "./match";

const NOW = 1_782_999_600; // Thu 02 Jul 2026, 13:40 UTC
const base: MatchInsight = {
  roundName: "Final", surface: "Clay", status: "finished", winner: "p1",
  score: [{ p1: 4, p2: 6 }, { p1: 7, p2: 6, tb: 7, tb2: 5 }, { p1: 6, p2: 3 }],
  durationSec: 11760, durationProvisional: false, setSec: null, courtTime: null,
  p1: { id: "a", name: "Carlos Alcaraz", short: "Alcaraz", country: "ESP", seed: 2, entry: null },
  p2: { id: "b", name: "Jannik Sinner", short: "Sinner", country: "ITA", seed: 1, entry: null },
  badges: ["From a set down", "1 tiebreak"], favourite: { side: "p2", pct: 65 }, upset: true,
  aces: [9, 12], doubleFaults: [3, 2], scheduled: null, live: null,
};
const card = (o: Partial<MatchInsight> = {}, opts: object = {}) => {
  const el = document.createElement("div");
  el.innerHTML = renderMatchCard({ ...base, ...o }, { zoomTo: "r.0", sofaUrl: null, nowSec: NOW, ...opts });
  return el;
};
const rows = (el: Element) => [...el.querySelectorAll(".mc-score tr")];
const sets = (el: Element) => rows(el).map((r) => [...r.querySelectorAll(".mc-set")].map((c) => c.innerHTML + (c.classList.contains("won") ? "*" : "")));

describe("renderMatchCard — the scoreboard", () => {
  it("is one row per player and one column per set, each set's winner marked, the tiebreak on its loser", () => {
    expect(sets(card())).toEqual([["4", "7*", "6*"], ["6*", "6<sup>5</sup>", "3"]]);
  });
  it("leaves out tiebreak points it can't know, and marks a set cut short as nobody's", () => {
    const el = card({ status: "retired", score: [{ p1: 7, p2: 6, tb: 7 }, { p1: 6, p2: 7, tb: 3 }, { p1: 3, p2: 1 }] });
    expect(sets(el)).toEqual([["7*", "6<sup>3</sup>", "3"], ["6", "7*", "1"]]);
  });
  it("marks who won the match, in words too: a tick named 'won', and a losing row that is its own class", () => {
    const [a, b] = rows(card());
    expect(a.className).toBe("mc-won");
    expect(a.querySelector('.mc-tick[role="img"]')!.getAttribute("aria-label")).toBe("won");
    expect(b.className).toBe("mc-lost");
    expect(b.querySelector(".mc-tick")).toBeNull();
    expect(b.querySelector(".mc-end")).toBeNull(); // played out: nothing to say about how it ended
  });
  it("writes a name whole and as the family name alone, for the row to show whichever fits; it is read out whole", () => {
    const name = rows(card())[0].querySelector<HTMLElement>("button.mc-name")!;
    expect(name.textContent).toBe("Carlos Alcaraz");
    expect(name.getAttribute("aria-label")).toBe("Carlos Alcaraz");
    expect(name.querySelector<HTMLElement>(".fit")!.dataset.short).toBe("Alcaraz");
  });
  it("gives a family name of several parts a third form, the scoreboard's, for a row that holds neither", () => {
    const el = card({ p2: { id: "b", name: "Alejandro Davidovich Fokina", short: "Davidovich Fokina", country: "ESP", seed: 22, entry: null } });
    const [one, two] = rows(el).map((r) => r.querySelector<HTMLElement>("button.mc-name")!);
    expect({ ...two.querySelector<HTMLElement>(".fit > .fit-less")!.dataset }).toEqual({ short: "Davidovich Fokina", shorter: "D-Fokina" });
    expect(two.querySelector<HTMLElement>(".fit")!.dataset.short).toBeUndefined(); // one place for the short form, not two
    expect(two.textContent).toBe("Alejandro Davidovich Fokina");                   // the text itself is there once
    expect(one.querySelector(".fit-less")).toBeNull();                              // "Alcaraz" has nothing shorter
  });
  it("makes each name a way to that player; an open slot is only text", () => {
    const el = card({ p2: { id: null, name: "To be decided", short: "To be decided", country: "", seed: null, entry: null }, winner: null, status: "scheduled", score: null });
    expect(rows(el)[0].querySelector("button")!.dataset.player).toBe("a");
    expect(rows(el)[1].querySelector("button")).toBeNull();
    expect(rows(el)[1].textContent).toContain("To be decided");
    expect(rows(el)[1].querySelector("img")).toBeNull();
  });
  it("a match in play: no winner, the open set belongs to nobody, points and the serve are on their rows", () => {
    const el = card({ status: "live", winner: null, score: [{ p1: 6, p2: 4 }, { p1: 3, p2: 2 }], live: { serving: "p2" } as MatchInsight["live"] });
    expect(sets(el)).toEqual([["6*", "3"], ["4", "2"]]);
    expect(el.querySelector(".mc-state")!.textContent).toBe("Live, set 2");
    expect([...el.querySelectorAll<HTMLElement>(".mc-pts")].map((p) => [p.dataset.side, p.textContent])).toEqual([["p1", "–"], ["p2", "–"]]);
    expect([...el.querySelectorAll<HTMLElement>(".mc-chip")].every((c) => c.hidden)).toBe(true);
    expect(rows(el).map((r) => !!r.querySelector('[aria-label="serving"]'))).toEqual([false, true]);
  });
  it("has no points column when the match isn't live", () => {
    expect(card().querySelector(".mc-pts")).toBeNull();
  });
});

describe("renderMatchCard — around the score", () => {
  it("says whom the ratings favoured, and calls an upset an upset", () => {
    expect(card().querySelector(".mc-fav")!.textContent).toBe("Upset. Sinner was the 65% favourite on clay Elo.");
    expect(card({ upset: false, winner: "p2" }).querySelector(".mc-fav")!.textContent).toBe("Sinner was the 65% favourite on clay Elo.");
    expect(card({ upset: false, winner: null, status: "scheduled" }).querySelector(".mc-fav")!.textContent).toContain("Sinner is the");
    expect(card({ favourite: null, upset: false }).querySelector(".mc-fav")).toBeNull();
  });
  it("says a played match was favoured, not is, even before anyone says who won it", () => {
    expect(card({ upset: false, winner: null }).querySelector(".mc-fav")!.textContent).toContain("Sinner was the");
    expect(card({ upset: false, winner: null, status: "suspended" }).querySelector(".mc-fav")!.textContent).toContain("Sinner is the");
  });
  it("keeps what stood out apart from the time it took, which the top line says", () => {
    expect(card({ durationProvisional: true }).querySelector(".mc-facts")!.textContent).toBe("From a set down, 1 tiebreak");
    expect(card({ badges: [] }).querySelector(".mc-facts")).toBeNull();
  });
  it("shows the counts there are, and no empty section when there are none", () => {
    expect([...card({ doubleFaults: null }).querySelectorAll(".mc-stat dt")].map((d) => d.textContent)).toEqual(["Aces"]);
    expect(card({ aces: [0, 0] }).querySelector<HTMLElement>(".bar i")!.style.width).toBe("50%");
    expect(card({ aces: null, doubleFaults: null }).querySelector(".mc-stats")).toBeNull();
  });
  it("offers to zoom in, or nothing", () => {
    const zoom = (zoomTo: string | null) => card({}, { zoomTo }).querySelector<HTMLElement>('[data-action="focus"]');
    expect([zoom("r.0")!.textContent, zoom("r.0")!.dataset.id]).toEqual(["Zoom in here", "r.0"]);
    expect(zoom(null)).toBeNull();
  });
  it("always offers Share, with a place beside it to say what happened", () => {
    for (const el of [card(), card({}, { zoomTo: null })]) {
      const actions = el.querySelector(".card-actions")!;
      expect(actions.querySelector('button[data-action="share"]')!.textContent).toBe("Share");
      const note = actions.querySelector(".share-note")!;
      expect(note.getAttribute("role")).toBe("status");
      expect(note.textContent).toBe("");                                   // silent until Share has something to say
    }
  });
  it("escapes the SofaScore address and opens it safely", () => {
    const a = card({}, { sofaUrl: 'https://x/"><img src=x onerror=1>' }).querySelector<HTMLAnchorElement>("a")!;
    expect(a.getAttribute("href")).toBe('https://x/"><img src=x onerror=1>');
    expect(a.rel).toBe("noopener noreferrer");
    expect(a.querySelector("img")).toBeNull();
  });
});

describe("renderMatchCard — the top line says the round and the state, in words", () => {
  const upcoming: Partial<MatchInsight> = { status: "scheduled", winner: null, score: null, durationSec: null, badges: [], upset: false };
  const head = (o: Partial<MatchInsight>) => {
    const el = card(o);
    return [el.querySelector(".card-hd h2")!.textContent, el.querySelector(".card-hd .mc-state")!.textContent];
  };
  const slot = { start: NOW + 7200, court: "Centre Court" }; // 15:40 the same day

  it("live: the set being played, and none while it is between two", () => {
    expect(head({ status: "live", winner: null, score: [{ p1: 6, p2: 4 }, { p1: 6, p2: 7, tb: 5 }, { p1: 3, p2: 2 }] })).toEqual(["Final", "Live, set 3"]);
    expect(head({ status: "live", winner: null, score: [] })[1]).toBe("Live, set 1");
    expect(head({ status: "live", winner: null, score: null })[1]).toBe("Live, set 1");
    expect(head({ status: "live", winner: null, score: [{ p1: 6, p2: 4 }] })[1]).toBe("Live");
    expect(card({ status: "live", winner: null }).querySelector(".mc-state .live-dot")!.getAttribute("aria-hidden")).toBe("true");
  });
  it("suspended: when it resumes, or only that it is suspended when no slot is known", () => {
    const o = { status: "suspended" as const, winner: null, score: [{ p1: 6, p2: 3 }, { p1: 2, p2: 2 }] };
    expect(head({ ...o, scheduled: { ...slot, resume: true } })).toEqual(["Final, Centre Court", "Suspended, resumes 15:40"]);
    expect(head({ ...o, scheduled: { start: NOW + 86400, court: null, resume: true } })[1]).toBe("Suspended, resumes tomorrow 13:40");
    expect(head({ ...o, scheduled: { start: NOW + 3 * 86400, court: null, resume: true } })[1]).toBe("Suspended, resumes Sun 13:40");
    expect(head({ ...o, scheduled: null })).toEqual(["Final", "Suspended"]);
  });
  it("scheduled: the day and the time, with the court beside the round", () => {
    expect(head({ ...upcoming, scheduled: slot })).toEqual(["Final, Centre Court", "Today 15:40"]);
    expect(head({ ...upcoming, scheduled: { start: NOW + 86400, court: null } })).toEqual(["Final", "Tomorrow 13:40"]);
    expect(head({ ...upcoming, scheduled: { start: NOW + 10 * 86400, court: null } })[1]).toBe("12 Jul 13:40");
    expect(card({ ...upcoming, scheduled: slot }).querySelector(".mc-when")!.textContent).toBe("Times can change.");
  });
  it("not scheduled: says so, whichever of the two upcoming statuses it carries", () => {
    expect(head({ ...upcoming, scheduled: null })).toEqual(["Final", "Not scheduled yet"]);
    expect(head({ ...upcoming, status: "notstarted", scheduled: null })[1]).toBe("Not scheduled yet");
    expect(card({ ...upcoming, scheduled: null }).querySelector(".mc-when")).toBeNull();
  });
  it("finished: 'Final score', with the time it took when that is known, and an estimate marked as one", () => {
    expect(head({})).toEqual(["Final", "Final score, 3h 16m"]);
    expect(head({ durationSec: null })[1]).toBe("Final score");
    expect(head({ durationProvisional: true })[1]).toBe("Final score, about 3h 16m");
    expect(head({ durationSec: 2700 })[1]).toBe("Final score, 45m");
    expect(head({ durationSec: 7200 })[1]).toBe("Final score, 2h");
    expect(head({ winner: null })[1]).toBe("Finished, result not known"); // the live feed can't name who won
  });
  it("retired: the word, and the time it took when that is known", () => {
    expect(head({ status: "retired", durationSec: 7800 })).toEqual(["Final", "Retired, 2h 10m"]);
    expect(head({ status: "retired", durationSec: null })[1]).toBe("Retired");
  });
  it("walkover: the word alone, and never a time", () => {
    expect(head({ status: "walkover", score: null, durationSec: null })).toEqual(["Final", "Walkover"]);
  });
  it("never leaves the state out, and escapes a court's name", () => {
    for (const status of ["notstarted", "scheduled", "live", "suspended", "finished", "retired", "walkover"] as const)
      for (const winner of ["p1", null] as const)
        expect(matchState({ ...base, status, winner, scheduled: null, durationSec: null }, NOW)).toMatch(/^[A-Z][a-z]/);
    const el = card({ ...upcoming, scheduled: { start: NOW + 7200, court: "<b>Court</b> 1" } });
    expect(el.querySelector("h2")!.textContent).toBe("Final, <b>Court</b> 1");
    expect(el.querySelector("h2 b")).toBeNull();
  });
});

describe("renderMatchCard — a match that wasn't played out", () => {
  const marks = (el: Element) => rows(el).map((r) => [...r.querySelectorAll('[role="img"]')].map((m) => `${m.getAttribute("aria-label")}:${m.textContent}`));

  it("retired: 'ret.' on the row of the player who stopped, where the winner's tick would be", () => {
    const el = card({ status: "retired", badges: [], upset: false });
    // the tick says it too: "won" alone would be heard as a match played to its end
    expect(marks(el)).toEqual([["won by retirement:"], ["retired:ret."]]);
    expect(rows(el).map((r) => r.className)).toEqual(["mc-won", "mc-lost"]);
    expect(marks(card({ status: "retired", winner: "p2" }))).toEqual([["retired:ret."], ["won by retirement:"]]);
  });
  it("retired: shows the sets as they stood, and the unfinished one is nobody's", () => {
    const el = card({ status: "retired", score: [{ p1: 6, p2: 3 }, { p1: 4, p2: 6 }, { p1: 2, p2: 1 }] });
    expect(sets(el)).toEqual([["6*", "4", "2"], ["3", "6*", "1"]]);
    expect(rows(el).map((r) => r.querySelectorAll(".mc-set")[2].classList.contains("won"))).toEqual([false, false]);
  });
  it("walkover: 'w/o' on the row of the player who withdrew, and no set columns at all", () => {
    const el = card({ status: "walkover", winner: "p2", score: null, durationSec: null, badges: [], upset: false });
    expect(marks(el)).toEqual([["walkover:w/o"], ["won by walkover:"]]);
    expect(el.querySelector(".mc-set")).toBeNull();
    // even a feed that sends a score along gets none
    expect(card({ status: "walkover", score: [{ p1: 0, p2: 0 }] }).querySelector(".mc-set")).toBeNull();
  });
  it("names nobody as the one who stopped while it isn't known who won", () => {
    for (const status of ["retired", "walkover"] as const)
      expect(card({ status, winner: null }).querySelector(".mc-end, .mc-tick")).toBeNull();
  });
  it("never calls it an upset or a straight-sets win, read from a real draw's rules", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 4, seed: 1 });
    const m = s.matches["0-0"], won = m.winner!, lost = won === "p1" ? "p2" : "p1";
    s.players[m[won]!].elo = { overall: 1800, hard: 1800, clay: 1800, grass: 1800 };
    s.players[m[lost]!].elo = { overall: 2000, hard: 2000, clay: 2000, grass: 2000 };
    m.score = [{ p1: 6, p2: 4 }, { p1: 6, p2: 3 }].map((set) => (won === "p1" ? set : { p1: set.p2, p2: set.p1 }));
    const text = (status: "finished" | "retired" | "walkover") => {
      const el = document.createElement("div");
      el.innerHTML = renderMatchCard(matchInsight(s, { ...m, status, score: status === "walkover" ? null : m.score }, NOW), { zoomTo: null, sofaUrl: null, nowSec: NOW });
      return el.textContent!;
    };
    expect(text("finished")).toMatch(/Upset\..*Straight sets/);
    for (const status of ["retired", "walkover"] as const) {
      expect(text(status)).not.toMatch(/Upset|Straight sets/);
      expect(text(status)).toContain("was the 76% favourite on clay Elo."); // still one plain sentence
    }
  });
});

describe("renderMatchCard — how an unseeded player got in", () => {
  it("prints the draw sheet's code after the name, with its meaning in words", () => {
    const el = card({ p2: { id: "b", name: "Jannik Sinner", short: "Sinner", country: "ITA", seed: null, entry: "Q" } });
    const [seeded, qualifier] = rows(el).map((r) => r.querySelector<HTMLElement>(".seed")!);
    expect(seeded.textContent).toBe("seed 2");
    expect(seeded.hasAttribute("aria-label")).toBe(false);
    expect(qualifier.textContent).toBe("Q");
    expect(qualifier.getAttribute("aria-label")).toBe("qualifier");
    expect(qualifier.title).toBe("Qualifier");
  });
  it("prints nothing for a direct entrant", () => {
    const el = card({ p2: { id: "b", name: "Jannik Sinner", short: "Sinner", country: "ITA", seed: null, entry: null } });
    expect(rows(el)[1].querySelector(".seed")).toBeNull();
  });
});

describe("renderMatchCard — a player who isn't known yet", () => {
  it("says where they come from, as text and never as a person to open", () => {
    const el = card({ status: "scheduled", winner: null, score: null, durationSec: null, favourite: null, upset: false, badges: [],
      p2: { id: null, name: "Winner of Zverev v Fritz", short: "Winner of Zverev v Fritz", country: "", seed: null, entry: null } });
    const open = rows(el)[1];
    expect(open.querySelector(".mc-name.mc-open")!.textContent).toBe("Winner of Zverev v Fritz");
    expect(open.querySelector("button, img")).toBeNull();
    expect(el.querySelector("section")!.getAttribute("aria-label")).toBe("Final: Carlos Alcaraz against Winner of Zverev v Fritz");
  });
  it("is fed by the draw: both feeders known, one, or neither", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3, completedRounds: 0 });
    const last = (id: string | null) => s.players[id!].name.split(" ").pop()!;
    const names = (id: string) => {
      const el = document.createElement("div");
      el.innerHTML = renderMatchCard(matchInsight(s, s.matches[id], NOW), { zoomTo: null, sofaUrl: null, nowSec: NOW });
      return rows(el).map((r) => r.querySelector(".mc-name")!.textContent);
    };
    const [a, b] = [s.matches["0-0"], s.matches["0-1"]];
    expect(names("1-0")).toEqual([`Winner of ${last(a.p1)} v ${last(a.p2)}`, `Winner of ${last(b.p1)} v ${last(b.p2)}`]);
    b.p1 = null;
    expect(names("1-0")[1]).toBe(`Winner of ${last(b.p2)} v to be decided`);
    b.p2 = null;
    expect(names("1-0")[1]).toBe("To be decided");
    expect(names("2-0")).toEqual(["To be decided", "To be decided"]); // the final: its semifinals have nobody yet
  });
});

describe("renderMatchCard — how long each set took", () => {
  const times = (el: Element) => el.querySelector(".mc-times");
  it("is a third row of the scoreboard: headed 'Minutes', one figure under each set, in whole minutes", () => {
    const row = times(card({ setSec: [2280, 3720, 3600] }))!;
    expect(rows(row.closest("table")!)).toHaveLength(3);
    expect(row.querySelector('th[scope="row"]')!.textContent).toBe("Minutes");
    // digits alone, the unit is in the heading: a figure must be no wider than a set's games (card.css)
    expect([...row.querySelectorAll("td")].map((c) => c.innerHTML)).toEqual(["38", "62", "60"]);
    // the player rows are as they were: the figures are no set of anybody's
    expect(sets(row.closest("table")!)).toEqual([["4", "7*", "6*"], ["6*", "6<sup>5</sup>", "3"], []]);
  });
  it("is not there when the sets' times aren't known", () => {
    expect(times(card())).toBeNull();
    expect(rows(card())).toHaveLength(2);
  });
  it("is read from the draw only where there is a time for every set, on a match that was played through", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 4, seed: 1 });
    const m = s.matches["0-0"], each = m.score!.map((_, i) => 1800 + i * 600);
    const row = (over: object) => {
      const el = document.createElement("div");
      el.innerHTML = renderMatchCard(matchInsight(s, { ...m, ...over }, NOW), { zoomTo: null, sofaUrl: null, nowSec: NOW });
      return times(el);
    };
    expect([...row({ setSec: each })!.querySelectorAll("td")]).toHaveLength(m.score!.length);
    expect(row({})).toBeNull();                                        // an old snapshot: no such field
    expect(row({ setSec: each.slice(1) })).toBeNull();                 // one short
    expect(row({ setSec: [...each, 1200] })).toBeNull();               // one over
    expect(row({ setSec: each, wasSuspended: true })).toBeNull();      // a stoppage may sit inside a set
    expect(row({ setSec: each, status: "walkover" })).toBeNull();      // nothing was played
    expect(row({ setSec: each, status: "live", winner: null })).toBeNull();
  });
});

describe("renderMatchCard — time on court in the whole draw", () => {
  const line = (o: Partial<MatchInsight>) => card(o).querySelector(".mc-court")?.textContent ?? null;
  const t = (sec: number, provisional = false) => ({ sec, provisional });
  it("says each player's time through the match once it is in play or over, right under the scoreboard", () => {
    const el = card({ courtTime: { before: false, p1: t(32700), p2: t(42000) } });
    expect(el.querySelector(".mc-score + .mc-court")!.textContent).toBe("On court so far: Alcaraz 9h\u00a005m · Sinner 11h\u00a040m");
  });
  it("says the time before it while the match is still to come", () => {
    expect(line({ status: "scheduled", winner: null, score: null, courtTime: { before: true, p1: t(7200), p2: t(9000) } }))
      .toBe("On court before this match: Alcaraz 2h · Sinner 2h\u00a030m");
  });
  it("names only the side that has a time, and is left out when neither has", () => {
    expect(line({ courtTime: { before: true, p1: null, p2: t(2700) } })).toBe("On court before this match: Sinner 45m");
    expect(line({ courtTime: null })).toBeNull();
  });
  it("marks a sum that leans on an estimate with the word the match's own time has", () => {
    expect(line({ courtTime: { before: false, p1: t(32700, true), p2: t(42000) } }))
      .toBe("On court so far: Alcaraz about 9h\u00a005m · Sinner 11h\u00a040m");
  });
  it("escapes a name", () => {
    const el = card({ p1: { ...base.p1, short: "<i>x</i>" }, courtTime: { before: false, p1: t(3600), p2: null } });
    expect(el.querySelector(".mc-court i")).toBeNull();
    expect(el.querySelector(".mc-court")!.textContent).toBe("On court so far: <i>x</i> 1h");
  });
});
