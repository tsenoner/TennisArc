// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { MatchInsight } from "../derive/insight";
import { renderMatchCard } from "./match";

const NOW = 1_782_999_600; // Thu 02 Jul 2026, 13:40 UTC
const base: MatchInsight = {
  roundName: "Final", surface: "Clay", status: "finished", winner: "p1",
  score: [{ p1: 4, p2: 6 }, { p1: 7, p2: 6, tb: 7, tb2: 5 }, { p1: 6, p2: 3 }],
  durationSec: 11760, durationProvisional: false,
  p1: { id: "a", name: "Carlos Alcaraz", country: "ESP", seed: 2 },
  p2: { id: "b", name: "Jannik Sinner", country: "ITA", seed: 1 },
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
  it("marks who won the match, in words too", () => {
    const [a, b] = rows(card());
    expect(a.className).toBe("mc-won");
    expect(a.querySelector('[aria-label="winner"]')).not.toBeNull();
    expect(b.className).toBe("mc-lost");
    expect(b.querySelector('[aria-label="winner"]')).toBeNull();
  });
  it("makes each name a way to that player; an open slot is only text", () => {
    const el = card({ p2: { id: null, name: "To be decided", country: "", seed: null }, winner: null, status: "scheduled", score: null });
    expect(rows(el)[0].querySelector("button")!.dataset.player).toBe("a");
    expect(rows(el)[1].querySelector("button")).toBeNull();
    expect(rows(el)[1].textContent).toContain("To be decided");
    expect(rows(el)[1].querySelector("img")).toBeNull();
  });
  it("a match in play: no winner, the open set belongs to nobody, points and the serve are on their rows", () => {
    const el = card({ status: "live", winner: null, score: [{ p1: 6, p2: 4 }, { p1: 3, p2: 2 }], live: { serving: "p2" } as MatchInsight["live"] });
    expect(sets(el)).toEqual([["6*", "3"], ["4", "2"]]);
    expect(el.querySelector(".mc-state")!.textContent).toBe("Live");
    expect([...el.querySelectorAll<HTMLElement>(".mc-pts")].map((p) => [p.dataset.side, p.textContent])).toEqual([["p1", "–"], ["p2", "–"]]);
    expect([...el.querySelectorAll<HTMLElement>(".mc-chip")].every((c) => c.hidden)).toBe(true);
    expect(rows(el).map((r) => !!r.querySelector('[aria-label="serving"]'))).toEqual([false, true]);
  });
  it("has no points column when the match isn't live", () => {
    expect(card().querySelector(".mc-pts")).toBeNull();
  });
});

describe("renderMatchCard — around the score", () => {
  const state = (o: Partial<MatchInsight>) => card(o).querySelector(".mc-state")?.textContent;
  it("says how the match stands", () => {
    expect(state({})).toBe("3h16");
    expect(state({ status: "suspended", winner: null })).toBe("Suspended");
    expect(state({ status: "walkover", score: null, durationSec: null })).toBe("Walkover");
    expect(state({ status: "scheduled", winner: null, score: null, durationSec: null })).toBeUndefined();
  });
  it("puts a retirement on the row of the player who retired", () => {
    expect(rows(card({ status: "retired" })).map((r) => r.textContent!.includes("retired"))).toEqual([false, true]);
  });
  it("gives a scheduled match its time and court, and a suspended one the time it resumes", () => {
    const scheduled = { start: NOW + 7200, court: "Centre Court" };
    const at = (o: object) => card({ winner: null, score: null, durationSec: null, status: "scheduled", ...o }).querySelector(".mc-when")!.textContent!;
    expect(at({ scheduled })).toMatch(/^Starts .*15:40.*Centre Court/);
    expect(at({ scheduled: { ...scheduled, resume: true }, status: "suspended" })).toMatch(/^Resumes /);
  });
  it("says whom the ratings favoured, and calls an upset an upset", () => {
    expect(card().querySelector(".mc-fav")!.textContent).toBe("Upset. Sinner was the 65% favourite on clay Elo.");
    expect(card({ upset: false, winner: "p2" }).querySelector(".mc-fav")!.textContent).toBe("Sinner was the 65% favourite on clay Elo.");
    expect(card({ upset: false, winner: null, status: "scheduled" }).querySelector(".mc-fav")!.textContent).toContain("Sinner is the");
    expect(card({ favourite: null, upset: false }).querySelector(".mc-fav")).toBeNull();
  });
  it("marks an estimated duration as one", () => {
    expect(card({ durationProvisional: true }).querySelector(".mc-facts")!.textContent).toMatch(/^About 3h16, /);
  });
  it("shows the counts there are, and no empty section when there are none", () => {
    expect([...card({ doubleFaults: null }).querySelectorAll(".mc-stat dt")].map((d) => d.textContent)).toEqual(["Aces"]);
    expect(card({ aces: [0, 0] }).querySelector<HTMLElement>(".bar i")!.style.width).toBe("50%");
    expect(card({ aces: null, doubleFaults: null }).querySelector(".mc-stats")).toBeNull();
  });
  it("offers to zoom in, or out, or neither", () => {
    const zoom = (zoomTo: string | null) => card({}, { zoomTo }).querySelector<HTMLElement>('[data-action="focus"]');
    expect([zoom("r.0")!.textContent, zoom("r.0")!.dataset.id]).toEqual(["Zoom in here", "r.0"]);
    expect([zoom("")!.textContent, zoom("")!.dataset.id]).toEqual(["Zoom out", ""]);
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
