// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { drawWith, QUALIFYING } from "../fixtures/qualifying";
import { renderQualifyingPanel, renderQualifyingRoad } from "./qualifying";
import { renderPlayerCard } from "./readout";

const dom = (html: string): HTMLElement => { const el = document.createElement("div"); el.innerHTML = html; return el; };
const text = (el: Element | null): string => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const snap = drawWith(QUALIFYING);

describe("renderQualifyingRoad", () => {
  it("is nothing for a player who played no qualifying, or a draw with no data", () => {
    expect(renderQualifyingRoad(snap, "1")).toBe("");
    expect(renderQualifyingRoad(drawWith(), "7")).toBe("");
  });

  it("has a row per round, first round first, under a heading of its own and ahead of the main draw's", () => {
    const el = dom(renderQualifyingRoad(snap, "7"));
    expect([...el.querySelectorAll("h3")].map(text)).toEqual(["Qualifying", "Main draw"]);
    expect(el.querySelector("ol")!.getAttribute("aria-label")).toBe("Qualifying matches");
    expect([...el.querySelectorAll(".road-rd [aria-hidden]")].map(text)).toEqual(["Q1", "Q2", "Q3"]);
  });

  it("says each row in words: the round, won or lost, who against with their seed, the score and the time", () => {
    const rows = [...dom(renderQualifyingRoad(snap, "9")).querySelectorAll("li")];
    // what a screen reader is given (the visible "Q1" is hidden from it)
    const spoken = rows.map((li) => { li.querySelectorAll("[aria-hidden]").forEach((n) => n.remove()); return text(li); });
    expect(spoken).toEqual([
      "Qualifying round 1: beat Eve Ellis seed 19, 6-4 6-3 in 1h20",
      "Qualifying round 2: beat Fay Ford, 6-3 2-0 retired in 1h20",
      "Final qualifying round: lost to Ann Archer seed 3, 7-6(5) 4-6 6-7(8) in 1h20",
    ]);
    expect(rows.map((li) => li.querySelector(".road")!.classList.contains("won"))).toEqual([true, true, false]);
  });

  it("writes a walkover in a word, with no score and no time", () => {
    const row = dom(renderQualifyingRoad(snap, "7")).querySelectorAll("li")[1];
    expect(text(row.querySelector(".road-score"))).toBe(", Walkover");
    expect(row.querySelector(".road-time")).toBeNull();
  });

  it("writes a name whole with its shorter forms beside it, for the page to show whichever fits", () => {
    const name = dom(renderQualifyingRoad(snap, "7")).querySelector(".road-who .fit")!;
    expect(name.getAttribute("data-short")).toBe("Bond");
    expect(text(name)).toBe("Bea Bond"); // the short forms are generated: the name is in the page once
    const long = QUALIFYING.map((m) => ({ ...m, loser: { ...m.loser, name: "Alejandro Davidovich Fokina" } }));
    const forms = dom(renderQualifyingRoad(drawWith(long), "7")).querySelector<HTMLElement>(".road-who .fit-less")!;
    expect([forms.dataset.short, forms.dataset.shorter]).toEqual(["Davidovich Fokina", "D-Fokina"]);
  });

  it("opens nothing: a qualifying match is not on the wheel", () => {
    expect(dom(renderQualifyingRoad(snap, "7")).querySelector("button, [data-action]")).toBeNull();
  });

  it("escapes a name from the file", () => {
    const evil = QUALIFYING.map((m) => ({ ...m, loser: { ...m.loser, name: `<img src=x onerror=1> "O'Neil"` } }));
    expect(dom(renderQualifyingRoad(drawWith(evil), "7")).querySelector("img[src=x]")).toBeNull();
  });
});

describe("the player's card", () => {
  it("puts the qualifying road above the main draw's, for a qualifier", () => {
    const el = dom(renderPlayerCard(snap, "7", undefined, 0));
    const lists = [...el.querySelectorAll("ol")].map((ol) => ol.getAttribute("aria-label"));
    expect(lists).toEqual(["Qualifying matches", "Matches"]);
  });
  it("is as it was for a player who played none", () => {
    const el = dom(renderPlayerCard(snap, "1", undefined, 0));
    expect([...el.querySelectorAll("ol")].map((ol) => ol.getAttribute("aria-label"))).toEqual(["Matches"]);
    expect(el.querySelector("h3")).toBeNull();
  });
});

describe("renderQualifyingPanel", () => {
  it("is nothing for a draw with no qualifying data", () => {
    expect(renderQualifyingPanel(drawWith(), false, null)).toBe("");
    expect(renderQualifyingPanel(drawWith(), true, null)).toBe("");
  });

  it("is one line until it is opened, saying how many came through", () => {
    const el = dom(renderQualifyingPanel(snap, false, null));
    const toggle = el.querySelector("button")!;
    expect(toggle.dataset.action).toBe("toggle-qualifying");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(text(toggle)).toBe("Qualifying2 qualifiers, 1 lucky loser");
    expect(el.querySelectorAll("button")).toHaveLength(1);
    expect(el.querySelector("ol")).toBeNull();
  });

  it("says so while the final round is still being played, and claims no qualifier before it has one", () => {
    const line = (q: typeof QUALIFYING): string => text(dom(renderQualifyingPanel(drawWith(q), false, null)).querySelector(".ql-count"));
    expect(line(QUALIFYING.filter((m) => !(m.round === 3 && m.winner.name === "Gus Gray")))).toBe("1 of 2 qualifiers so far, 1 lucky loser");
    expect(line(QUALIFYING.filter((m) => m.round < 3))).toBe("in progress");
  });

  it("gives a player's button a key of its own, apart from the same player's row in a lens list", () => {
    const el = dom(renderQualifyingPanel(snap, true, null));
    expect([...el.querySelectorAll<HTMLElement>("button.ql-who")].map((b) => b.dataset.key)).toEqual(["qualifying:7", "qualifying:9"]);
  });

  it("leaves lucky losers out of the count and the list where there are none", () => {
    const none = drawWith(QUALIFYING.map((m) => ({ ...m, loser: { ...m.loser, id: null } })));
    expect(text(dom(renderQualifyingPanel(none, false, null)).querySelector("button"))).toBe("Qualifying2 qualifiers");
    expect(dom(renderQualifyingPanel(none, true, null)).querySelector(".ql-hd")).toBeNull();
  });

  it("opened, has a block per qualifying place with the matches that won it, latest round first", () => {
    const el = dom(renderQualifyingPanel(snap, true, null));
    expect(el.querySelector(".ql-toggle")!.getAttribute("aria-expanded")).toBe("true");
    const places = [...el.querySelector('ol[aria-label="Qualifiers"]')!.querySelectorAll(":scope > li")];
    expect(places.map((li) => text(li.querySelector(".ql-who")))).toEqual(["Ann Archer seed 3", "Gus Gray"]);
    expect([...places[0].querySelectorAll(".road-rd [aria-hidden]")].map(text)).toEqual(["Q3", "Q2", "Q1"]);
  });

  it("lists the lucky losers apart, under their own heading, the defeat first", () => {
    const el = dom(renderQualifyingPanel(snap, true, null));
    expect(text(el.querySelector(".ql-hd"))).toBe("Lucky losers");
    const lucky = el.querySelector('ol[aria-label="Lucky losers"]')!;
    expect(text(lucky.querySelector(".ql-who"))).toBe("Dee Dunn");
    expect(lucky.querySelector(".road")!.classList.contains("won")).toBe(false);
  });

  it("makes a player of the draw a row that picks them, like a seed's, and leaves anyone else as text", () => {
    const el = dom(renderQualifyingPanel(snap, true, "9"));
    const rows = [...el.querySelectorAll(".ql-who")];
    expect(rows.map((r) => [r.tagName, (r as HTMLElement).dataset.action ?? null, (r as HTMLElement).dataset.player ?? null]))
      .toEqual([["BUTTON", "player", "7"], ["DIV", null, null], ["BUTTON", "player", "9"]]);
    expect(rows.map((r) => r.getAttribute("aria-pressed"))).toEqual(["false", null, "true"]);
    expect(rows[2].classList.contains("row-pinned")).toBe(true);
  });
});
