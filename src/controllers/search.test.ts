// @vitest-environment jsdom
// Find a player, through the whole app: the header's button and "/", the combobox's keys, and what a pick does.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import { player } from "../fixtures/entities";
import { installDomShims } from "../fixtures/dom";
import { makeSyntheticSnapshot } from "../fixtures/synthetic";
import type { SlamIndex, Snapshot } from "../model";
import { latestMatch } from "../render/search";

const NAMES = [
  "Flavio Cobolli", "Jacob Fearnley", "Alex de Minaur", "Marin Čilić",
  "Félix Auger-Aliassime", "Jan-Lennard Struff", "Łukasz Kubot", "Carlos Alcaraz",
];
const SNAP: Snapshot = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3 });
NAMES.forEach((name, i) => { SNAP.players[`p${i}`].name = name; });
SNAP.players.late = player("late", { name: "Late Entrant", country: "ITA" }); // in the draw, in no match yet
const INDEX: SlamIndex = {
  schemaVersion: 1, generatedAt: "2026-06-07T00:00:00.000Z",
  slams: [{ tour: "ATP", year: 2026, slam: "roland-garros", name: "Roland Garros", surface: "Clay", status: "complete",
    generatedAt: "2026-06-07T00:00:00.000Z", drawSize: 8 }],
};

const mounted: Array<() => void> = [];
beforeEach(() => {
  installDomShims();
  globalThis.fetch = (async (url: unknown) => {
    const body = String(url).includes("index.json") ? INDEX : String(url).includes("roland-garros") ? SNAP : null;
    return { ok: body != null, status: body != null ? 200 : 404, json: async () => structuredClone(body) };
  }) as unknown as typeof fetch;
});
afterEach(async () => {
  for (const dispose of mounted) dispose();
  mounted.length = 0;
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); // let a zoom's history.back() land in the void
  document.body.innerHTML = "";
  delete document.documentElement.dataset.theme;
  history.replaceState(null, "", "/");
});

async function mountApp(): Promise<HTMLElement> {
  document.body.innerHTML = `<div id="app"></div>`;
  const root = document.getElementById("app")!;
  mounted.push(createApp(root));
  await vi.waitFor(() => {
    if (!root.querySelector(".sunburst path.arc")) throw new Error("bracket not rendered yet");
  }, { timeout: 2000, interval: 1 });
  return root;
}

const click = (el: Element) => el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
/** Press a key on whatever has focus; false when something took the press for itself. */
const press = (key: string, init: KeyboardEventInit = {}) =>
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));
const findBtn = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-action="find-player"]')!;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="Find a player"]');
const field = () => document.querySelector<HTMLInputElement>('input[role="combobox"]')!;
const options = () => [...document.querySelectorAll<HTMLElement>('[role="listbox"] [role="option"]')];
const status = () => document.querySelector('.find [role="status"]')!.textContent;
/** The option the field points at: the one Enter picks. */
const active = () => document.getElementById(field().getAttribute("aria-activedescendant") ?? "");
function type(text: string): void {
  field().value = text;
  field().dispatchEvent(new Event("input", { bubbles: true }));
}
const card = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-region="card"]')!;
const litArcs = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>(".sunburst path.arc-hl")];
const wheel = (root: HTMLElement) => root.querySelector(".sunburst svg")!.getAttribute("viewBox");

describe("opening and closing the search", () => {
  it("opens from the header's button: an empty field with the caret in it, and a hint of what to type", async () => {
    const root = await mountApp();
    expect(dialog()).toBeNull();
    click(findBtn(root));
    expect(dialog()).not.toBeNull();
    expect(root.contains(dialog())).toBe(false);          // outside the page's regions: no redraw can wipe it
    expect(document.activeElement).toBe(field());
    expect(field().value).toBe("");
    expect(field().getAttribute("aria-expanded")).toBe("false");
    expect(options()).toHaveLength(0);
    expect(document.querySelector<HTMLElement>('[role="listbox"]')!.hidden).toBe(true);
    expect(status()).toBe("Type a name, a seed or a country");
    expect(root.hasAttribute("inert")).toBe(true);        // the page behind is out of reach while it is up
  });

  it("opens on “/” from anywhere but a text field, and the slash is not typed", async () => {
    const root = await mountApp();
    root.querySelector<HTMLElement>(".chart")!.focus();
    expect(press("/")).toBe(false);                       // taken: it must not land in the field
    expect(document.activeElement).toBe(field());
    expect(field().value).toBe("");
    type("cob");
    expect(press("/")).toBe(true);                        // inside the field it is just a character
    expect(options()).toHaveLength(1);
    press("Escape");
    expect(press("/", { metaKey: true })).toBe(true);     // a browser shortcut stays the browser's
    expect(dialog()).toBeNull();
  });

  it("leaves “/” alone while Help is open", async () => {
    const root = await mountApp();
    click(root.querySelector('[data-action="toggle-help"]')!);
    press("/");
    expect(dialog()).toBeNull();
  });

  it("closes on Escape and gives focus back to the button that opened it, leaving the card alone", async () => {
    const root = await mountApp();
    click(root.querySelector(".leaderboard .row")!);      // someone is already picked
    const before = card(root).innerHTML;
    expect(before).not.toBe("");
    findBtn(root).focus();
    click(findBtn(root));
    type("cob");
    press("Escape");
    expect(dialog()).toBeNull();
    expect(root.hasAttribute("inert")).toBe(false);
    expect(document.activeElement).toBe(findBtn(root));
    expect(card(root).innerHTML).toBe(before);            // one press, one layer
    press("Escape");
    expect(card(root).innerHTML).toBe("");                // the next one is the card's
  });

  it("gives focus back to where it was when “/” opened it", async () => {
    const root = await mountApp();
    const tab = root.querySelector<HTMLElement>('[data-action="colordim"][data-dim="seed"]')!;
    tab.focus();
    press("/");
    press("Escape");
    expect(document.activeElement).toBe(tab);
  });

  it("closes on a press outside, and on its own ✕", async () => {
    const root = await mountApp();
    click(findBtn(root));
    click(document.querySelector(".find-scrim")!);
    expect(dialog()).toBeNull();
    click(findBtn(root));
    click(document.querySelector('.find button[aria-label="Close search"]')!);
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(findBtn(root));
  });

  it("keeps the caret in the field when the search is pressed anywhere else", async () => {
    const root = await mountApp();
    click(findBtn(root));
    type("a");
    const down = (el: Element) => el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    expect(down(options()[0])).toBe(false);               // prevented: focus stays where it is
    expect(down(document.querySelector(".find-status")!)).toBe(false);
    expect(down(field())).toBe(true);                     // the field itself takes a press as usual
  });

  it("keeps Tab inside: the field and the ✕ are its two stops", async () => {
    const root = await mountApp();
    click(findBtn(root));
    const close = document.querySelector<HTMLElement>(".find-close")!;
    expect(press("Tab")).toBe(false);
    expect(document.activeElement).toBe(close);
    expect(press("Tab", { shiftKey: true })).toBe(false);
    expect(document.activeElement).toBe(field());
  });

  it("survives a redraw of the page behind it, with what was typed", async () => {
    const root = await mountApp();
    click(findBtn(root));
    type("cob");
    const header = root.querySelector('[data-region="header"]')!.innerHTML;
    // Repaints the header the button lives in. (jsdom doesn't enforce `inert`, so this press gets through
    // here; in a browser only a background redraw, a score or the clock, can repaint behind the search.)
    click(root.querySelector('[data-action="theme"]')!);
    expect(root.querySelector('[data-region="header"]')!.innerHTML).not.toBe(header);
    expect(field().value).toBe("cob");
    expect(options()).toHaveLength(1);
    press("Escape");                                      // from wherever focus is, Escape is the search's
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(findBtn(root));   // the button it goes back to is the redrawn one
  });

  it("goes with the app when it is unmounted", async () => {
    const root = await mountApp();
    click(findBtn(root));
    mounted.pop()!();
    expect(dialog()).toBeNull();
    expect(root.hasAttribute("inert")).toBe(false);
  });
});

describe("the suggestions", () => {
  it("follow every keystroke, and say how many there are", async () => {
    const root = await mountApp();
    click(findBtn(root));
    type("a");                                            // Alex, Auger, Aliassime, Alcaraz
    expect(options().map((o) => o.dataset.player).sort()).toEqual(["p2", "p4", "p7"]);
    expect(field().getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(field().getAttribute("aria-controls")!)!.getAttribute("role")).toBe("listbox");
    expect(status()).toBe("3 players found");
    type("alc");
    expect(options().map((o) => o.dataset.player)).toEqual(["p7"]);
    expect(options()[0].querySelector("b")!.textContent).toBe("Alc");
    expect(status()).toBe("1 player found");
  });

  it("say so plainly when nobody matches, and Enter then does nothing", async () => {
    const root = await mountApp();
    click(findBtn(root));
    type("zzz");
    expect(options()).toHaveLength(0);
    expect(field().getAttribute("aria-expanded")).toBe("false");
    expect(field().hasAttribute("aria-activedescendant")).toBe(false);
    expect(status()).toBe("No player in this draw matches “zzz”");
    press("Enter");
    press("ArrowDown");
    expect(dialog()).not.toBeNull();
    expect(card(root).innerHTML).toBe("");
  });

  it("start on the first; Down and Up move through them and loop, and focus never leaves the field", async () => {
    const root = await mountApp();
    click(findBtn(root));
    type("a");
    const [first, second, third] = options();
    const selected = () => options().filter((o) => o.getAttribute("aria-selected") === "true");
    expect(active()).toBe(first);
    expect(selected()).toEqual([first]);
    expect(press("ArrowDown")).toBe(false);               // the caret stays put
    expect(active()).toBe(second);
    expect(selected()).toEqual([second]);
    press("ArrowDown");
    expect(active()).toBe(third);
    press("ArrowDown");
    expect(active()).toBe(first);                         // round to the top
    press("ArrowUp");
    expect(active()).toBe(third);                         // and back round to the bottom
    press("ArrowUp");
    expect(active()).toBe(second);
    expect(document.activeElement).toBe(field());
  });

  it("go back to the first when the field changes", async () => {
    const root = await mountApp();
    click(findBtn(root));
    type("a");
    press("ArrowDown");
    type("al");
    expect(active()).toBe(options()[0]);
  });
});

describe("picking a player", () => {
  it("Enter picks the active one: the search closes, their path lights and their latest match is on the card", async () => {
    const root = await mountApp();
    const before = wheel(root);
    click(findBtn(root));
    type("a");
    press("ArrowDown");
    const id = active()!.dataset.player!;
    expect(press("Enter")).toBe(false);
    expect(dialog()).toBeNull();
    expect(root.hasAttribute("inert")).toBe(false);
    const match = latestMatch(SNAP, id)!;
    const names = [...card(root).querySelectorAll(".mc-name")].map((n) => n.textContent);
    expect(names.sort()).toEqual([SNAP.players[match.p1!].name, SNAP.players[match.p2!].name].sort());
    expect(card(root).querySelector(".match-card")).not.toBeNull();
    expect(litArcs(root).length).toBeGreaterThan(0);
    expect(litArcs(root).every((a) => a.dataset.occupant === id)).toBe(true);
    expect(document.activeElement).toBe(card(root).querySelector(".card-close")); // on to what was found
    expect(wheel(root)).toBe(before);                     // the wheel is where it was
  });

  it("a press on a suggestion picks it too", async () => {
    const root = await mountApp();
    click(findBtn(root));
    type("cilic");
    click(options()[0].querySelector(".nm")!);
    expect(dialog()).toBeNull();
    expect(litArcs(root).every((a) => a.dataset.occupant === "p3")).toBe(true);
    expect(card(root).textContent).toContain("Marin Čilić");
  });

  it("opens exactly what a press on that match in their road opens", async () => {
    const root = await mountApp();
    click(findBtn(root));
    type("cob");
    press("Enter");
    const found = card(root).innerHTML;
    const lit = litArcs(root).map((a) => a.dataset.id);
    press("Escape");                                      // let go, then come by the list and the road instead
    click(root.querySelector('.leaderboard .row[data-player="p0"]') ?? root.querySelector('[data-action="colordim"][data-dim="seed"]')!);
    if (!root.querySelector(".player-card")) click(root.querySelector('.row[data-player="p0"]')!);
    click(root.querySelector(`.road[data-match="${latestMatch(SNAP, "p0")!.id}"]`)!);
    expect(card(root).innerHTML).toBe(found);
    expect(litArcs(root).map((a) => a.dataset.id)).toEqual(lit);
  });

  it("only pins someone who has no match yet", async () => {
    const root = await mountApp();
    click(findBtn(root));
    type("late");
    expect(options()[0].querySelector(".find-where")!.textContent).toBe("In the quarterfinal");
    press("Enter");
    expect(card(root).querySelector(".match-card")).toBeNull();
    expect(card(root).querySelector(".player-card h2")!.textContent).toContain("Late Entrant");
    expect(document.activeElement).toBe(card(root).querySelector(".card-close"));
  });

  it("zooms back out when the wheel is zoomed in on a part they are not in", async () => {
    const root = await mountApp();
    const zoomed = () => root.querySelector(".chart nav")?.getAttribute("aria-label");
    click(root.querySelector('[data-action="focus"][data-id="r.0.0"]')!);
    expect(zoomed()).toBeTruthy();
    const inside = SNAP.matches["0-0"].p1!, outside = SNAP.matches["0-3"].p1!;
    click(findBtn(root));
    type(SNAP.players[inside].name);
    press("Enter");
    expect(zoomed()).toBeTruthy();                        // they are in it: stay
    click(findBtn(root));
    type(SNAP.players[outside].name);
    press("Enter");
    expect(zoomed()).toBeUndefined();
    expect(litArcs(root).length).toBeGreaterThan(0);
  });
});
