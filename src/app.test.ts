// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { installDomShims, JOIN_NAMES, JOIN_RECORD, setHidden } from "./fixtures/dom";
import { player } from "./fixtures/entities";
import { makeSyntheticSnapshot } from "./fixtures/synthetic";
import type { SlamIndex, Snapshot } from "./model";

import { createApp } from "./app";

const SNAP = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3 });
// the ATP slam the synthetic snapshot describes (the bootstrap default), plus a second
// switchable slam ("upcoming" — pickDefaultSlam never prefers it) so tests can exercise
// slam switching (resetSelection, year/slam grammar)
const INDEX: SlamIndex = {
  schemaVersion: 1,
  generatedAt: "2026-06-07T00:00:00.000Z",
  slams: [{
    tour: "ATP", year: 2026, slam: "roland-garros", name: "Roland Garros",
    surface: "Clay", status: "complete", generatedAt: "2026-06-07T00:00:00.000Z", drawSize: 8,
  }, {
    tour: "ATP", year: 2026, slam: "wimbledon", name: "Wimbledon",
    surface: "Grass", status: "upcoming", generatedAt: "2026-06-07T00:00:00.000Z", drawSize: 8,
  }],
};
// INDEX with the first slam flipped live — every live-gated flow (polling, /api/live overlay,
// the both-contenders highlight) shares this one copy.
const LIVE_INDEX: SlamIndex = { ...INDEX, slams: [{ ...INDEX.slams[0], status: "live" as const }, INDEX.slams[1]] };

beforeEach(() => {
  installDomShims();
  installFetchStub();
});

/** The standard network: manifest + the two synthetic slams, overridable per test (a live
 *  manifest, a snapshot body re-read per request). Tests that simulate outages overwrite
 *  globalThis.fetch and call this to bring the network back. Returns a counter of
 *  roland-garros snapshot fetches (the live-score endpoint's own query string names the slam
 *  too, e.g. "/api/live?tour=atp&slam=roland-garros" — excluded so it isn't double-counted). It
 *  answers /api/live with `live` (default: an empty overlay, so live-gated tests here don't
 *  spuriously redraw). */
function installFetchStub(overrides: { index?: () => unknown; snap?: () => unknown; live?: () => unknown } = {}): () => number {
  const index = overrides.index ?? (() => INDEX);
  const snap = overrides.snap ?? (() => SNAP);
  const live = overrides.live ?? (() => ({ matches: [] }));
  const fn = vi.fn(async (url: string | URL | Request) => {
    const u = String(url);
    if (u.includes("/api/live")) return { ok: true, status: 200, json: async () => live() } as Response;
    const body = u.includes("index.json") ? index()
      : u.includes("roland-garros") || u.includes("wimbledon") ? snap() : null;
    return { ok: body != null, status: body != null ? 200 : 404, json: async () => body } as Response;
  });
  globalThis.fetch = fn as unknown as typeof fetch;
  return () => fn.mock.calls.filter(([u]) => String(u).includes("roland-garros") && !String(u).includes("/api/live")).length;
}

// Dispose every app mounted during a test (createApp returns a disposer that detaches its
// window/document/root listeners), so no handler leaks across mounts; then reset shared globals.
const mounted: Array<() => void> = [];
afterEach(async () => {
  vi.useRealTimers();                       // a failed fake-timer test must not starve the drain below
  setHidden(false); // polling gate reset
  for (const dispose of mounted) dispose();
  mounted.length = 0;
  // A prior test's REAL history.back() fires popstate on a later macrotask; dispose has already
  // detached every app's listener, so draining a few ticks here lets that stray traversal land in
  // the void instead of in the NEXT test (where the view-aware popstate would clobber its draw).
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  document.body.innerHTML = "";
  delete document.documentElement.dataset.theme;
  vi.restoreAllMocks();                     // history spies must never leak across tests
  history.replaceState(null, "", "/");      // …nor a hash/path a test pushed
});

/** Pick another draw the way a visitor does: the draw's title opens the tournament browser (outside the app
 *  root), and the draw is a link in its season. */
function pickDraw(root: HTMLElement, slam: string): void {
  click(root.querySelector('[data-action="browse"]')!);
  click(document.querySelector(`.tb a[data-tb="draw"][data-slam="${slam}"]`)!);
}
function click(el: Element): void {
  el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
}
function touch(el: Element): void {
  el.dispatchEvent(new Event("touchstart", { bubbles: true }));
}
/** An occupied, match-bearing arc (skips empty/projected arcs and the reset hub). */
function pickArc(root: HTMLElement): HTMLElement {
  return [...root.querySelectorAll<HTMLElement>(".sunburst path.arc[data-occupant][data-match]")]
    .find((a) => a.dataset.occupant && SNAP.matches[a.dataset.match ?? ""])!;
}
const tip = () => document.querySelector<HTMLElement>(".tip")!;
const hover = (el: Element) => el.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" }));
/** What the zoomed wheel says it is showing, or undefined on the full draw. */
const zoomedTo = (root: HTMLElement) => root.querySelector(".chart nav")?.getAttribute("aria-label")?.replace("Zoomed to ", "");
const pinnedRows = (root: HTMLElement) => root.querySelectorAll(".row-pinned");
const litArcs = (root: HTMLElement) => root.querySelectorAll(".sunburst path.arc-hl");
/** Whose paths are lit. */
const litOccs = (root: HTMLElement) => new Set([...litArcs(root)].map((a) => (a as HTMLElement).dataset.occupant));
/** Switch to a colour lens by its control button. The centre pill shows a DECIDED result on every
 *  lens; a PROJECTION (live slam) or the all-TBD section-title fallback only on Seed. */
const setLens = (root: HTMLElement, dim: string) =>
  click(root.querySelector<HTMLElement>(`[data-action="colordim"][data-dim="${dim}"]`)!);

/** vi.waitFor looks every 50 ms by default, which adds up to most of this file's run time. */
const waitFor = (check: () => void) => vi.waitFor(check, { timeout: 2000, interval: 1 });

/** Mount the app and wait for the bracket (async bootstrap: fetch index → snapshot → draw). */
async function mountApp(): Promise<HTMLElement> {
  document.body.innerHTML = `<div id="app"></div>`;
  const root = document.getElementById("app")!;
  mounted.push(createApp(root));
  await waitFor(() => {
    if (!root.querySelector(".sunburst path.arc")) throw new Error("bracket not rendered yet");
  });
  return root;
}

describe("page furniture", () => {
  it("credits the duration source in the status line (CC BY-NC-SA attribution)", async () => {
    const root = await mountApp();
    const status = root.querySelector(".status")!;
    expect(status.innerHTML).toContain("tennisabstract.com");
    expect(status.textContent).toContain("Tennis Abstract");
  });

  it("names the current tournament and its year in document.title", async () => {
    await mountApp();
    expect(document.title).toBe(`${SNAP.tournament.name} ${SNAP.tournament.year} — TennisArc`);
  });

});

describe("picking a player from a list", () => {
  it("lights their path and opens their card; a second press lets go", async () => {
    const root = await mountApp();
    const row = () => root.querySelector<HTMLElement>(".leaderboard .row")!;
    const occ = row().dataset.occupant!;

    click(row());
    expect(row().classList.contains("row-pinned")).toBe(true);
    expect(row().getAttribute("aria-pressed")).toBe("true");
    expect(litArcs(root).length).toBeGreaterThan(0);
    expect(root.querySelector(".player-card h2")!.textContent).toContain(SNAP.players[occ].name);

    click(row());
    expect(pinnedRows(root).length).toBe(0);
    expect(litArcs(root).length).toBe(0);
    expect(root.querySelector(".player-card")).toBeNull();
  });

  it("their card lists their matches, and each opens on the match card with its arc outlined", async () => {
    const root = await mountApp();
    const champ = root.querySelector<HTMLElement>('path.arc[data-id="r"]')!.dataset.occupant!;
    click(root.querySelector(`.leaderboard [data-occupant="${champ}"]`)!);
    const road = [...root.querySelectorAll<HTMLElement>(".road")];
    expect(road).toHaveLength(SNAP.rounds.length);                         // the champion played every round…
    expect(road[0].textContent).toMatch(/^F/);                             // …latest first
    expect(root.querySelector(".arc-sel")!.getAttribute("d")).toBeFalsy();   // nothing outlined yet
    click(road[0]);
    expect(root.querySelector(".match-card h2")!.textContent).toBe("Final");
    const d = (id: string) => root.querySelector(`path.arc[data-id="${id}"]`)!.getAttribute("d")!;
    expect(root.querySelector(".arc-sel")!.getAttribute("d")).toBe(d("r.0") + d("r.1")); // a final is its two finalists
    expect(document.activeElement).toBe(root.querySelector(".card-close")); // the pressed row is gone; focus isn't
  });

  it("a name on the match card opens that player's card", async () => {
    const root = await mountApp();
    click(pickArc(root));
    const name = root.querySelector<HTMLElement>(".mc-lost .mc-name")!;
    click(name);
    expect(root.querySelector(".match-card")).toBeNull();
    expect(root.querySelector(".player-card")!.getAttribute("aria-label")).toBe(name.textContent);
  });
});

describe("arc tap → lit path + match card (one grammar on every input)", () => {
  it("touch: a SINGLE tap lights the player AND opens the match (no second-tap dance)", async () => {
    const root = await mountApp();
    const arc = pickArc(root);

    touch(arc); click(arc);
    expect(litArcs(root).length).toBeGreaterThan(0);                       // pinned path lit
    expect(root.querySelector(".match-card")).not.toBeNull();   // open on the FIRST tap
  });

  it("desktop: a click lights the player AND opens the match", async () => {
    const root = await mountApp();
    const arc = pickArc(root);

    click(arc);
    expect(root.querySelector(".match-card")).not.toBeNull();     // the click opens the match
    const lit = litArcs(root).length;
    expect(lit).toBeGreaterThan(0);                                // the player's path is lit
    root.dispatchEvent(new Event("pointerleave"));                 // a mere hover-preview would clear here…
    expect(litArcs(root).length).toBe(lit);                        // …but a pin keeps it lit → the click stuck
  });

  it("only an empty part of the chart lets go; the card's own dead space doesn't", async () => {
    const root = await mountApp();
    click(pickArc(root));
    const lit = litArcs(root).length;
    expect(lit).toBeGreaterThan(0);

    click(root.querySelector(".match-card")!);          // padding/score area: no [data-action]
    expect(litArcs(root).length).toBe(lit);              // pin survives
    expect(root.querySelector(".match-card")).not.toBeNull();

    click(root.querySelector(".chart svg")!);            // truly-empty chart region lets go
    expect(litArcs(root).length).toBe(0);
    expect(root.querySelector(".match-card")).toBeNull();
  });
});

describe("selecting an in-play match lights BOTH contenders' paths", () => {
  /** Round 0 decided, later rounds scheduled — then flip the first semifinal in-play, so the
   *  selected arc has two REAL contenders while its occupant is only the projected favourite. */
  function inPlaySnap(status: "live" | "suspended" = "live") {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3, completedRounds: 1 });
    const m = s.matches["1-0"];
    m.status = status;
    m.score = [{ p1: 4, p2: 3 }];
    m.live = { set: 1, game: "30-15", server: "p1" };
    return s;
  }
  /** Serve `s`, mount, and select the semifinal by tapping its arc. */
  async function mountAndSelect(s = inPlaySnap()) {
    installFetchStub({ snap: () => s });
    const root = await mountApp();
    click(root.querySelector<HTMLElement>('.sunburst path.arc[data-match="1-0"]')!);
    return { root, m: s.matches["1-0"] };
  }

  for (const status of ["live", "suspended"] as const) {
    it(`${status}: an arc tap lights the paths of both players, not just the ELO favourite's`, async () => {
      const { root, m } = await mountAndSelect(inPlaySnap(status));
      expect(root.querySelector(".match-card")).not.toBeNull();
      expect(litOccs(root)).toEqual(new Set([m.p1!, m.p2!]));
    });
  }

  it("hovering the selected in-play arc keeps both paths (no collapse to the favourite)", async () => {
    const { root, m } = await mountAndSelect();
    // the pointer is still ON the arc just clicked — the very next move must not drop a path
    root.querySelector<HTMLElement>('.sunburst path.arc[data-match="1-0"]')!
      .dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
    expect(litOccs(root)).toEqual(new Set([m.p1!, m.p2!]));
  });

  it("hovering elsewhere previews that player alone; leaving restores both contenders", async () => {
    const { root, m } = await mountAndSelect();
    const other = [...root.querySelectorAll<HTMLElement>(".sunburst path.arc[data-occupant]")]
      .find((a) => a.dataset.occupant && a.dataset.occupant !== m.p1 && a.dataset.occupant !== m.p2)!;
    other.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
    expect(litOccs(root)).toEqual(new Set([other.dataset.occupant])); // hover preview: that player only

    root.dispatchEvent(new Event("pointerleave"));                    // off-target: the selection re-lights
    expect(litOccs(root)).toEqual(new Set([m.p1!, m.p2!]));
  });

  it("a DECIDED match keeps the single-path highlight (the loser's run is over)", async () => {
    const root = await mountApp();                       // default SNAP: fully played
    const arc = pickArc(root);
    click(arc);
    const occs = litOccs(root);
    expect(occs).toEqual(new Set([arc.dataset.occupant]));
  });

  it("a data-lag match (winner set, status still 'live') counts as decided: single path", async () => {
    const s = inPlaySnap();
    s.matches["1-0"].winner = "p1"; // SofaScore sets the winner before flipping the status code
    const { root, m } = await mountAndSelect(s);
    const occs = litOccs(root);
    expect(occs).toEqual(new Set([m.p1])); // the decided arc pins its winner — loser stays unlit
  });

  it("picking one contender swaps the match for their card and lights them alone", async () => {
    const { root, m } = await mountAndSelect();
    click(root.querySelector<HTMLElement>(`.match-card .mc-name[data-player="${m.p2}"]`)!);
    expect(root.querySelector(".match-card")).toBeNull();
    expect(root.querySelector(".player-card")).not.toBeNull();
    expect(litOccs(root)).toEqual(new Set([m.p2]));
  });


  it("the /api/live overlay path (production shape) lights both contenders too", async () => {
    // The raw snapshot still says "scheduled"; only the Flashscore overlay (applyLivePatch in
    // draw) flips the match live — the pin must read the PATCHED snapshot, not the raw one.
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3, completedRounds: 1 });
    const m = s.matches["1-0"];
    s.players[m.p1!] = { ...s.players[m.p1!], name: JOIN_NAMES[0] }; // make the name-join resolve (see JOIN_NAMES)
    s.players[m.p2!] = { ...s.players[m.p2!], name: JOIN_NAMES[1] };
    installFetchStub({ index: () => LIVE_INDEX, snap: () => s, live: () => ({ matches: [JOIN_RECORD] }) });

    const root = await mountApp();
    await waitFor(() => { // the mount-time loadLive() has applied the overlay once the arc hatches
      if (!root.querySelector('.sunburst path.arc.live[data-match="1-0"]')) throw new Error("overlay not applied yet");
    });

    click(root.querySelector<HTMLElement>('.sunburst path.arc[data-match="1-0"]')!);
    expect(litOccs(root)).toEqual(new Set([m.p1!, m.p2!]));
  });

  it("a live feed match that finds no match in the draw is said out loud, once — not on every poll (#185)", async () => {
    // Nobody in the synthetic draw answers to the record's names, so the card would keep the
    // snapshot's score under a live tag with nothing to show for it.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const served = vi.fn(() => ({ matches: [JOIN_RECORD] }));
    installFetchStub({ index: () => LIVE_INDEX, live: served });

    const root = await mountApp();
    await waitFor(() => expect(warn).toHaveBeenCalled());
    const [said] = warn.mock.calls[0] as [string];
    expect(said).toContain("1 feed match(es) found no match in the");
    expect(said).toContain("(1 in play)");
    expect(said).toContain(`${JOIN_RECORD.home} – ${JOIN_RECORD.away} [unknown-player]`);
    expect(root.querySelector(".sunburst path.arc.live")).toBeNull(); // and nothing was joined

    // the same miss on the next overlay polls is not repeated
    const polls = served.mock.calls.length;
    await vi.advanceTimersByTimeAsync(31_000);
    expect(served.mock.calls.length).toBeGreaterThan(polls);
    expect(warn).toHaveBeenCalledTimes(1);

    // nor after a read the function could not answer: that is no answer, not "no misses any more"
    served.mockReturnValueOnce({ matches: [], upstream: 503 } as unknown as ReturnType<typeof served>);
    const before = served.mock.calls.length;
    await vi.advanceTimersByTimeAsync(31_000);
    expect(served.mock.calls.length).toBeGreaterThan(before + 1);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("the match card", () => {
  it("shows everything at once, and ✕ closes it with keyboard focus landing on the wheel", async () => {
    const root = await mountApp();
    click(pickArc(root));
    expect(root.querySelector(".match-card .mc-score")).not.toBeNull();
    click(root.querySelector(".match-card .card-close")!);
    expect(root.querySelector(".match-card")).toBeNull();
    expect(litArcs(root).length).toBe(0);                                  // the lit path goes with it
    expect(document.activeElement).toBe(root.querySelector(".chart"));     // not <body>
  });

  it("never moves or rebuilds the wheel's own box: it lives beside it, above the list", async () => {
    const root = await mountApp();
    const box = root.querySelector(".sunburst")!, svg = root.querySelector(".chart svg");
    click(pickArc(root));
    expect(root.querySelector(".chart svg")).toBe(svg);                    // not even redrawn: only outlined
    expect(root.querySelector(".side .match-card")).not.toBeNull();
    expect(box.querySelector(".match-card")).toBeNull();
    expect(root.querySelector(".sunburst")).toBe(box);
    const [card, list] = [root.querySelector(".match-card")!, root.querySelector(".leaderboard")!];
    expect(card.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});


describe("keyboard focus survives what a press does to the page", () => {
  const press = (el: HTMLElement) => { el.focus(); click(el); };
  it("a name on the match card leads to the player card, not to the top of the page", async () => {
    const root = await mountApp();
    click(pickArc(root));
    press(root.querySelector<HTMLElement>(".mc-lost .mc-name")!);
    expect(document.activeElement).toBe(root.querySelector(".player-card .card-close"));
  });
  it("handing focus on never scrolls: a redraw must not pull the page back to the button pressed last", async () => {
    const root = await mountApp();
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    press(root.querySelector<HTMLElement>(".lb-row")!);              // the list is redrawn around the pressed row
    expect(document.activeElement).toBe(root.querySelector(".lb-row.row-pinned"));
    expect(focus.mock.calls.length).toBeGreaterThan(2);
    for (const [how] of focus.mock.calls.slice(1)) expect(how).toEqual({ preventScroll: true }); // [0] is press()'s own
    focus.mockRestore();
  });
  it("a match in 'On court now' opens its card and keeps the focus: the row stays where it is", async () => {
    const s = structuredClone(SNAP);
    Object.assign(s.matches["0-0"], { status: "live", winner: null, score: [{ p1: 4, p2: 3 }] });
    installFetchStub({ index: () => LIVE_INDEX, snap: () => s });
    const root = await mountApp();
    const box = root.querySelector(".sunburst")!, svg = root.querySelector(".chart svg");
    const row = root.querySelector<HTMLElement>('.on-live .on-row[data-match="0-0"]')!;
    expect(root.querySelectorAll(".on-row").length).toBe(1); // nothing suspended or given a slot: no other part
    press(row);
    expect(root.querySelector(".match-card .mc-live")).not.toBeNull();
    expect(document.activeElement).toBe(root.querySelector('.on-live .on-row[data-match="0-0"]')); // nothing under the card moved
    expect(root.querySelector(".sunburst")).toBe(box);         // and the wheel was neither moved nor rebuilt
    expect(root.querySelector(".chart svg")).toBe(svg);
    click(root.querySelector(".match-card .card-close")!);
    expect(root.querySelector('.on-live .on-row[data-match="0-0"]')).not.toBeNull(); // and still there when the card goes
  });
  it("the champion line of a finished draw opens the final and keeps the focus: the line stays", async () => {
    const root = await mountApp();
    const line = root.querySelector<HTMLElement>(".champ-row")!;
    const final = SNAP.rounds[SNAP.rounds.length - 1].matchIds[0];
    expect(line.dataset.match).toBe(final);
    press(line);
    expect(root.querySelector(".match-card")).not.toBeNull();
    const d = (id: string) => root.querySelector(`path.arc[data-id="${id}"]`)!.getAttribute("d")!;
    expect(root.querySelector(".arc-sel")!.getAttribute("d")).toBe(d("r.0") + d("r.1")); // the two finalists
    expect(document.activeElement).toBe(root.querySelector(".champ-row"));
  });
  it("Escape inside a card leaves focus on the wheel", async () => {
    const root = await mountApp();
    click(pickArc(root));
    root.querySelector<HTMLElement>(".match-card .mc-name")!.focus();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(root.querySelector(".match-card")).toBeNull();
    expect(document.activeElement).toBe(root.querySelector(".chart"));
  });
});

describe("an arc nobody has reached", () => {
  it("opens its match and lets go of the path that was lit for someone else", async () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3, completedRounds: 0 });
    for (const id of ["0-0", "0-1"]) Object.assign(s.matches[id], { p1: null, p2: null });
    installFetchStub({ snap: () => s });
    const root = await mountApp();
    click(root.querySelector('.sunburst path.arc[data-match="0-3"]')!);
    expect(litArcs(root).length).toBeGreaterThan(0);
    click(root.querySelector('.sunburst path.arc[data-match="0-0"]')!);
    expect(root.querySelector(".match-card")!.textContent).toContain("To be decided");
    expect(litArcs(root).length).toBe(0);
  });
});

describe("a match still to be played", () => {
  const urlPlayer = () => new URLSearchParams(location.search).get("p");

  it("opened from its arc picks nobody: both its players light, not the one the ratings favour", async () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3, completedRounds: 1 });
    installFetchStub({ snap: () => s });
    const root = await mountApp();
    const arc = root.querySelector<HTMLElement>('.sunburst path.arc[data-match="1-0"]')!;
    expect(arc.classList.contains("projected")).toBe(true);
    expect(arc.dataset.occupant).toBeTruthy();                   // the arc is drawn for the favourite…
    click(arc);
    const m = s.matches["1-0"];
    expect(root.querySelector(".match-card h2")!.textContent).toBe("Semifinal");
    expect(litOccs(root)).toEqual(new Set([m.p1!, m.p2!]));      // …and the card is about the two of them
    expect(pinnedRows(root).length).toBe(0);
    expect(urlPlayer()).toBeNull();                              // a link to it names the match, and nobody
    // closing the card leaves no path lit behind it
    click(root.querySelector<HTMLElement>(".card-close")!);
    expect(litArcs(root).length).toBe(0);
  });

  it("with nobody in it yet names its round and where its players come from, and lights nothing", async () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3, completedRounds: 1 });
    installFetchStub({ snap: () => s });
    const root = await mountApp();
    click(root.querySelector<HTMLElement>('.sunburst path.arc[data-match="2-0"]')!); // the final: its semifinals are unplayed
    const card = root.querySelector(".match-card")!;
    expect(card.querySelector("h2")!.textContent).toBe("Final");
    const names = [...card.querySelectorAll(".mc-score th")].map((th) => th.textContent);
    expect(names).toHaveLength(2);
    for (const name of names) expect(name).toMatch(/^Winner of \S.* v \S.*$/);
    expect(card.querySelector(".mc-score button, .mc-score img, .mc-score .seed, .mc-tick")).toBeNull(); // nobody to open, flag or seed
    expect(card.textContent).not.toMatch(/R\d+|🏳/u);
    expect(litArcs(root).length).toBe(0);
    // a mouse is still on the arc it pressed: that must not bring the ratings' favourite back
    const final = root.querySelector<HTMLElement>('.sunburst path.arc[data-match="2-0"]')!;
    expect(final.dataset.occupant).toBeTruthy();
    hover(final);
    expect(litArcs(root).length).toBe(0);
    expect(pinnedRows(root).length).toBe(0);
    expect(root.querySelector(".player-card")).toBeNull();
    expect(urlPlayer()).toBeNull();
  });

  it("with one player known lights that player, who is in it, and still picks nobody", async () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3, completedRounds: 1 });
    const semi = s.matches["1-0"], final = s.matches["2-0"];
    Object.assign(semi, { status: "finished", winner: "p1", score: [{ p1: 6, p2: 4 }, { p1: 6, p2: 4 }] });
    final.p1 = semi.p1;                                           // the other semifinal is still to be played
    expect(final.p2).toBeNull();
    installFetchStub({ snap: () => s });
    const root = await mountApp();
    click(root.querySelector<HTMLElement>('.sunburst path.arc[data-id="r"]')!);
    expect(root.querySelector(".match-card h2")!.textContent).toBe("Final");
    expect(litOccs(root)).toEqual(new Set([final.p1]));
    expect(pinnedRows(root).length).toBe(0);
    expect(urlPlayer()).toBeNull();
  });

  it("in the Nations lens picks no nation for the one the ratings favour, and lights no path over the nations", async () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3, completedRounds: 1 });
    installFetchStub({ snap: () => s });
    const root = await mountApp();
    setLens(root, "country");
    click(root.querySelector<HTMLElement>('.sunburst path.arc[data-match="1-0"]')!);
    expect(root.querySelector(".match-card h2")!.textContent).toBe("Semifinal");
    expect(root.querySelector(".ct-row.on")).toBeNull();        // a guess is no nation's either
    expect(litArcs(root).length).toBe(0);                       // the lens lights nations, not paths
    // a nation picked before stays picked, and is not dimmed behind two players' paths
    click(root.querySelector<HTMLElement>(".card-close")!);
    click(root.querySelector<HTMLElement>(".ct-row")!);
    expect(root.querySelector(".ct-row.on")).not.toBeNull();
    click(root.querySelector<HTMLElement>('.sunburst path.arc[data-match="1-0"]')!);
    expect(root.querySelector(".ct-row.on")).not.toBeNull();
    expect(litArcs(root).length).toBe(0);
    expect(root.querySelector(".sunburst")!.classList.contains("arc-dim-mode")).toBe(false);
  });

  it("opened from a player's road keeps that player's path, as picking them did", async () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3, completedRounds: 1 });
    installFetchStub({ snap: () => s });
    const root = await mountApp();
    const me = s.matches["1-0"].p2!;
    click(root.querySelector<HTMLElement>(`.sunburst path.arc[data-match="0-1"][data-occupant="${me}"]`)!);
    click(root.querySelector<HTMLElement>(`.match-card .mc-name[data-player="${me}"]`)!);
    click(root.querySelector<HTMLElement>('.player-card .road[data-match="1-0"]')!);
    expect(root.querySelector(".match-card h2")!.textContent).toBe("Semifinal");
    expect(litOccs(root)).toEqual(new Set([me]));
  });
});

describe("a slot code an older draw lists as a player", () => {
  /** The draw as the data branch had it on 2026-09-02 (issue 189): the final between "WSF1" and "WSF2". */
  function withCodes(): Snapshot {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3, completedRounds: 2 });
    for (const [side, code] of [["p1", "WSF1"], ["p2", "WSF2"]] as const) {
      const id = code.toLowerCase();
      s.players[id] = player(id, { name: code });
      s.matches["2-0"][side] = id;
    }
    return s;
  }

  it("is nowhere on the page: not on the wheel, the card, the lists or the tip, and no flag stands in for one", async () => {
    installFetchStub({ snap: withCodes });
    const root = await mountApp();
    const final = root.querySelector<HTMLElement>('.sunburst path.arc[data-match="2-0"]')!;
    hover(final);
    expect(tip().textContent).not.toMatch(/WSF/);
    click(final);
    for (const dim of ["seed", "country", "time"]) {
      setLens(root, dim);
      expect(document.body.textContent, dim).not.toMatch(/WSF\d|🏳/u);
      expect(document.body.innerHTML, dim).not.toMatch(/wsf\d/i);   // nor as anything to press or link to
    }
    const names = [...root.querySelectorAll(".match-card .mc-score th")].map((th) => th.textContent);
    expect(names).toHaveLength(2);
    for (const name of names) expect(name).toMatch(/^Winner of /);
    expect(litArcs(root).length).toBe(0);
  });

  it("cannot be found by name, nor picked by a link that names it", async () => {
    history.replaceState(null, "", "/atp/2026/roland-garros?p=wsf1");
    installFetchStub({ snap: withCodes });
    const root = await mountApp();
    expect(root.querySelector(".player-card")).toBeNull();
    expect(litArcs(root).length).toBe(0);
    click(root.querySelector<HTMLElement>('[data-action="find-player"]')!);
    const box = document.querySelector<HTMLInputElement>('input[role="combobox"]')!;
    box.value = "wsf";
    box.dispatchEvent(new Event("input", { bubbles: true }));
    expect(document.body.textContent).toContain("No player in this draw matches “wsf”");
    expect(document.querySelector('[role="option"]')).toBeNull();
  });
});

describe("pin lifecycle", () => {
  it("a tour/slam switch clears the pin", async () => {
    const root = await mountApp();
    click(root.querySelector<HTMLElement>(".leaderboard .row")!);
    expect(litArcs(root).length).toBeGreaterThan(0);

    click(root.querySelector<HTMLElement>('[data-action="tour"][data-tour="ATP"]')!);
    expect(pinnedRows(root).length).toBe(0);
    expect(litArcs(root).length).toBe(0);
  });

  it("Escape releases a pinned path", async () => {
    const root = await mountApp();
    click(root.querySelector<HTMLElement>(".leaderboard .row")!);
    expect(litArcs(root).length).toBeGreaterThan(0);

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(pinnedRows(root).length).toBe(0);
    expect(litArcs(root).length).toBe(0);
  });

  it("another draw closes the match; another lens keeps it (same match, other colours)", async () => {
    const root = await mountApp();
    click(pickArc(root));
    setLens(root, "seed");
    expect(root.querySelector(".match-card")).not.toBeNull();
    expect(litArcs(root).length).toBeGreaterThan(0);
    click(root.querySelector<HTMLElement>('[data-action="tour"][data-tour="ATP"]')!);
    expect(root.querySelector(".match-card")).toBeNull();
  });
});


describe("country lens — nation select vs player pin", () => {
  it("a nation row lights the nation; a player under it lights just them", async () => {
    const root = await mountApp();
    setLens(root, "country");
    click(root.querySelector(".country-panel .ct-row")!);
    expect(root.querySelector(".ct-row.on")!.getAttribute("aria-expanded")).toBe("true");
    expect(pinnedRows(root).length).toBe(0);
    expect(litArcs(root).length).toBe(0);                 // the nation is shown by colour, not by a lit path

    click(root.querySelector(".country-panel .ct-pl")!);
    expect(pinnedRows(root).length).toBe(1);
    expect(litArcs(root).length).toBeGreaterThan(0);
    expect(root.querySelector(".player-card")).not.toBeNull();
  });

  it("an empty part of the chart lets go of the card first, then of the nation", async () => {
    const root = await mountApp();
    setLens(root, "country");
    click(pickArc(root));
    expect(root.querySelector(".ct-row.on")).not.toBeNull();
    click(root.querySelector(".chart svg")!);
    expect(root.querySelector(".match-card")).toBeNull();
    expect(root.querySelector(".ct-row.on")).not.toBeNull();
    click(root.querySelector(".chart svg")!);
    expect(root.querySelector(".ct-row.on")).toBeNull();
  });
});

describe("country lens — an arc tap means the same as on the others, and lights the nation too", () => {
  it("opens the match and selects the nation; a second tap zooms", async () => {
    const root = await mountApp();
    setLens(root, "country");
    click(qArc(root));
    expect(root.querySelector(".ct-row.on")).not.toBeNull();
    expect(root.querySelector(".match-card")).not.toBeNull();
    expect(litArcs(root).length).toBe(0);                      // one player's path would dim the nation
    expect(zoomedTo(root)).toBeUndefined();
    click(qArc(root));
    expect(zoomedTo(root)).toBeDefined();
    expect(root.querySelector(".ct-row.on")).not.toBeNull();   // …without dropping the nation
  });

  it("the focused hub still zooms out (checked before the nation)", async () => {
    const root = await mountApp();
    mockBack();
    setLens(root, "country");
    click(root.querySelector(".corner")!);                     // focuses r.0.0
    expect(zoomedTo(root)).toMatch(/'s quarter$/);
    click(root.querySelector('path.arc[data-id="r.0.0"]')!);
    expect(zoomedTo(root)).toBe("Top half");
    expect(root.querySelector(".ct-row.on")).toBeNull();
  });
});

describe("createApp lifecycle", () => {
  it("dispose() detaches the app's window/document listeners", async () => {
    document.body.innerHTML = `<div id="app"></div>`;
    const root = document.getElementById("app")!;
    const dispose = createApp(root);
    await waitFor(() => {
      if (!root.querySelector(".sunburst path.arc")) throw new Error("bracket not rendered yet");
    });

    click(root.querySelector<HTMLElement>(".leaderboard .row")!);
    expect(litArcs(root).length).toBeGreaterThan(0);   // pinned

    dispose();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    // a disposed app's window-keydown handler must not fire — the pin stays lit
    expect(litArcs(root).length).toBeGreaterThan(0);
  });
});

describe("finalist pill + tip", () => {
  it("shows a finished slam's champion (flag + surname) in the centre on all three lenses", async () => {
    const root = await mountApp();                            // default SNAP is a fully-played slam → decided champion
    for (const dim of ["time", "seed", "country"]) {
      setLens(root, dim);
      const pill = root.querySelector(".center-id");
      expect(pill, `pill on ${dim}`).not.toBeNull();
      expect(pill!.classList.contains("projected"), `decided (full-weight) on ${dim}`).toBe(false);
      expect(pill!.querySelector(".flag, img.flag"), `flag on ${dim}`).not.toBeNull();
      expect(pill!.textContent!.trim(), `surname on ${dim}`).not.toBe("");
    }
  });

  it("shows the final's schedule in the centre — never a predicted champion — while the slam is in progress", async () => {
    // final unplayed → no champion yet; the centre names the final's slot on EVERY lens,
    // never a projected favourite (predictions were removed from the pill entirely)
    const live = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3, completedRounds: 1 });
    const final = Object.values(live.matches).find((m) => !m.nextMatchId)!;
    final.scheduledStart = Math.floor(Date.now() / 1000) + 3 * 86400; // 3 days out: unflagged nominal stamp
    installFetchStub({ snap: () => live });
    const root = await mountApp();
    for (const dim of ["time", "seed", "country"]) {
      setLens(root, dim);
      expect(root.querySelector(".center-id.projected"), `no projected pill on ${dim}`).toBeNull();
      const sched = root.querySelector("text.arc-center");
      expect(sched, `final sched tag on ${dim}`).not.toBeNull();
      expect(sched!.textContent, `dates + times the final on ${dim}`).toMatch(/\d{2}:\d{2}/);
    }
    // SVG <text> inside role="img" is presentational to AT — the slot must also reach the
    // chart's accessible name.
    expect(root.querySelector('svg[role="img"]')!.getAttribute("aria-label")).toMatch(/final .*\d{2}:\d{2}/);
  });

  it("includes the provisional time in the centre tag for a far-future (8-day) slot", async () => {
    const live = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3, completedRounds: 1 });
    const final = Object.values(live.matches).find((m) => !m.nextMatchId)!;
    final.scheduledStart = Math.floor(Date.now() / 1000) + 8 * 86400;
    // SofaScore's provisional showpiece slots arrive flagged like this; display no longer depends
    // on the flag (it governs hide rules only — the trust-at-any-distance rule is derive/schedule.test.ts's).
    final.scheduledPrecise = true;
    installFetchStub({ snap: () => live });
    const root = await mountApp();
    expect(root.querySelector("text.arc-center")!.textContent).toMatch(/\d{2}:\d{2}$/);
  });

  it("keeps the centre empty while the final is undecided AND unscheduled", async () => {
    const live = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3, completedRounds: 1 });
    installFetchStub({ snap: () => live });
    const root = await mountApp();
    for (const dim of ["time", "seed", "country"]) {
      setLens(root, dim);
      expect(root.querySelector(".center-id"), `clean centre on ${dim}`).toBeNull();
      expect(root.querySelector("text.arc-center"), `no sched tag on ${dim}`).toBeNull();
    }
  });

  it("keeps naming the finalist in the centre while another player is picked", async () => {
    const root = await mountApp();
    const champ = root.querySelector<HTMLElement>('path.arc[data-id="r"]')!.dataset.occupant!;
    click([...root.querySelectorAll<HTMLElement>(".leaderboard .row")].find((r) => r.dataset.occupant !== champ)!);
    const pill = root.querySelector(".center-id")!.textContent!;
    expect(pill).not.toBe("");
    expect(root.querySelector(".player-card h2")!.textContent).not.toContain(pill);
  });

  it("the tip names the arc under the pointer and what happened there, and goes when the pointer does", async () => {
    const root = await mountApp();
    expect(tip().hidden).toBe(true);
    for (const id of ["r", "r.0.0"]) {                               // the champion's own disc counts too
      const arc = root.querySelector<HTMLElement>(`path.arc[data-id="${id}"]`)!;
      const m = SNAP.matches[arc.dataset.match!];
      hover(arc);
      expect(tip().hidden).toBe(false);
      expect(tip().textContent).toContain(SNAP.players[arc.dataset.occupant!].name);
      expect(tip().textContent).toContain(`${SNAP.rounds[m.roundIndex].name}: beat`);
    }
    root.dispatchEvent(new Event("pointerleave"));
    expect(tip().hidden).toBe(true);
  });

  it("the tip names BOTH players of an undecided match, never the predicted winner alone", async () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3, completedRounds: 1 });
    installFetchStub({ snap: () => s });
    const root = await mountApp();
    const m = s.matches["1-0"];
    hover(root.querySelector('path.arc[data-match="1-0"]')!);
    for (const id of [m.p1!, m.p2!]) expect(tip().textContent).toContain(s.players[id].name.split(" ").pop());
    hover(root.querySelector('path.arc[data-id="r"]')!);
    expect(tip().textContent).toContain("To be decided");
  });

  it("hovering an arc lights that player's path", async () => {
    const root = await mountApp();
    const arc = pickArc(root);
    arc.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
    expect(litArcs(root).length).toBeGreaterThan(0);
  });

  it("follows the finger to the arc under the pointer, not the touchstart arc (touch capture)", async () => {
    const root = await mountApp();
    const startArc = pickArc(root);
    const otherArc = [...root.querySelectorAll<HTMLElement>(".sunburst path.arc[data-occupant]")]
      .find((a) => a.dataset.occupant && a.dataset.occupant !== startArc.dataset.occupant)!;

    // On a touchscreen the pointer is implicitly captured to the pointerdown arc, so every
    // pointermove arrives with e.target pinned to startArc even as the finger slides over
    // otherArc. The handler must hit-test the element actually under the finger by coordinates.
    // pointerType:"touch" — only touch/pen take the elementFromPoint branch (a mouse keeps e.target).
    const spy = vi.spyOn(document, "elementFromPoint").mockReturnValue(otherArc);
    startArc.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "touch", clientX: 10, clientY: 10 }));
    spy.mockRestore();

    const lit = [...litArcs(root)] as HTMLElement[];
    expect(lit.length).toBeGreaterThan(0);                                       // a path is lit…
    expect(lit.every((a) => a.dataset.occupant === otherArc.dataset.occupant))   // …the under-finger
      .toBe(true);                                                               // player's, not startArc's
  });

});


// the depth-2 arc "r.0.0" of the 8-draw fixture: a quarter — non-leaf, never the root
const qArc = (root: HTMLElement) => root.querySelector<HTMLElement>('path.arc[data-id="r.0.0"]')!;
/** Zoom to the quarter r.0.0 the way a reader does: a second tap on an arc goes to its match's part of the
 *  draw, and a first-round player's match is the quarter's own. */
function zoomQuarter(root: HTMLElement): void {
  const leaf = () => root.querySelector<HTMLElement>('path.arc[data-id="r.0.0.0"]')!;
  click(leaf()); click(leaf());
}
const esc = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
/** Escape pressed where the keyboard is (inside an open dialog), from where it rises to the window. */
const escIn = () => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
// jsdom's history.back() traverses asynchronously — mock it so focus exits stay deterministic
const mockBack = () => vi.spyOn(history, "back").mockImplementation(() => {});

describe("tap-again zoom + hub zoom-out (focus grammar)", () => {
  it("re-tapping the selected arc zooms to its match's part of the draw; the corners are the way out", async () => {
    const root = await mountApp();
    mockBack();
    click(qArc(root));                                                // tap 1: a semifinalist → their semifinal
    expect(root.querySelector(".match-card h2")!.textContent).toBe("Semifinal");
    expect(root.querySelector('.corner[data-id=""]')).toBeNull();     // not focused yet
    click(qArc(root));                                                // tap 2: the half that semifinal is in
    expect(zoomedTo(root)).toBe("Top half");
    expect(root.querySelector('path.arc[data-id="r"]')).toBeNull();   // …arcs outside it gone
    expect(root.querySelector(".match-card")).not.toBeNull();         // selection survives the zoom
    expect(root.querySelector('.card-actions [data-action="focus"]')).toBeNull(); // already there: nothing to offer
    click(root.querySelector<HTMLElement>('.corner[data-id=""]')!);
    expect(root.querySelector('.corner[data-id=""]')).toBeNull();     // out again…
    expect(root.querySelector(".match-card")).not.toBeNull();         // …and that is NOT the nuclear reset:
    expect(litArcs(root).length).toBeGreaterThan(0);                  // match + pin both survive
  });

  it("an arc opens the match of its ring, whichever of the two players is tapped", async () => {
    const root = await mountApp();
    const arc = (id: string) => root.querySelector<HTMLElement>(`path.arc[data-id="${id}"]`)!;
    expect(arc("r.0.0").dataset.match).toBe(arc("r.0.1").dataset.match);       // the two semifinalists of one semifinal
    expect(arc("r.0.0").dataset.match).not.toBe(arc("r.1.0").dataset.match);
    click(arc("r.0.0")); click(arc("r.0.1"));                                   // the other player: same match, no zoom
    expect(root.querySelector(".match-card h2")!.textContent).toBe("Semifinal");
    expect(zoomedTo(root)).toBeUndefined();
    const d = (id: string) => arc(id).getAttribute("d")!;
    expect(root.querySelector(".arc-sel")!.getAttribute("d")).toBe(d("r.0.0") + d("r.0.1"));
  });

  it("re-tapping a selected LEAF zooms to its parent (a leaf's section IS its match)", async () => {
    const root = await mountApp();
    const leaf = () => root.querySelector<HTMLElement>('path.arc[data-id="r.0.0.0"]')!;
    click(leaf()); click(leaf());
    expect(root.querySelector('.corner[data-id=""]')).not.toBeNull();
    expect(root.querySelector('path.arc[data-id="r.0.0"]')).not.toBeNull(); // parent is the new hub
    expect(root.querySelector('path.arc[data-id="r.0"]')).toBeNull();       // grandparent is outside
    expect(leaf()).not.toBeNull();                                          // the tapped leaf stays in view
  });

  it("tapping the hub zooms out one level at a time, down to the full draw", async () => {
    const root = await mountApp();
    mockBack();
    zoomQuarter(root);                                           // focus r.0.0
    click(qArc(root));                                                // hub tap → out to r.0
    expect(zoomedTo(root)).toBe("Top half");
    expect(root.querySelector('path.arc[data-id="r.0.1"]')).not.toBeNull(); // sibling back in view
    click(root.querySelector<HTMLElement>('path.arc[data-id="r.0"]')!);     // hub again → full draw
    expect(root.querySelector('.corner[data-id=""]')).toBeNull();
    expect(root.querySelector('path.arc[data-id="r"]')).not.toBeNull();
  });

  it("offers 'Zoom in here' for a match deeper than the view, and nothing once the view is there", async () => {
    const root = await mountApp();
    mockBack();
    click(qArc(root)); click(qArc(root));                             // a semifinal, and the half it is in
    expect(zoomedTo(root)).toBe("Top half");
    click(root.querySelector<HTMLElement>('path.arc[data-id="r.0.0.0"]')!); // a match deeper in
    const zoom = root.querySelector<HTMLElement>('.card-actions [data-action="focus"]')!;
    expect(zoom.textContent).toBe("Zoom in here");
    expect(zoom.dataset.id).toBe("r.0.0");                            // the match's own part of the draw
    click(zoom);
    expect(zoomedTo(root)).toMatch(/'s quarter$/);
    // the view is that match's part now: a button here could only eject to the full draw, and the corners
    // and the centre already lead out
    expect(root.querySelector('.card-actions [data-action="focus"]')).toBeNull();
  });

  it("'Zoom in here' goes to the match's own part of the draw even when the view doesn't show it", async () => {
    const root = await mountApp();
    mockBack();
    click(root.querySelector<HTMLElement>('path.arc[data-id="r.1.0.0"]')!); // a first-round match in one quarter…
    click(root.querySelector<HTMLElement>('.corner[data-id="r.0.0"]')!);    // …then zoom another
    expect(root.querySelector('path.arc[data-id="r.1.0.0"]')).toBeNull();   // so its arcs aren't drawn
    expect(root.querySelector<HTMLElement>('.card-actions [data-action="focus"]')!.dataset.id).toBe("r.1.0");
  });

  it("offers no zoom for a match the view is already on, whichever of its players is picked", async () => {
    const root = await mountApp();
    mockBack();
    zoomQuarter(root);
    click(root.querySelector<HTMLElement>('path.arc[data-id="r.0.0.1"]')!);  // the other player of that match
    expect(root.querySelector(".match-card")).not.toBeNull();
    expect(root.querySelector('.corner[data-id=""]')).not.toBeNull();        // still zoomed
    expect(root.querySelector('.card-actions [data-action="focus"]')).toBeNull();
  });

  it("a tap on the final's arc again does nothing: its part of the draw is the whole draw", async () => {
    const root = await mountApp();
    const half = () => root.querySelector<HTMLElement>('path.arc[data-id="r.0"]')!;
    click(half()); click(half());
    expect(root.querySelector(".match-card h2")!.textContent).toBe("Final");
    expect(zoomedTo(root)).toBeUndefined();
  });

  it("the final has no section of its own: no zoom button, and an #r address is no zoom", async () => {
    const root = await mountApp();
    click(root.querySelector<HTMLElement>('path.arc[data-id="r"]')!);
    expect(root.querySelector(".match-card h2")!.textContent).toBe("Final");
    expect(root.querySelector('.card-actions [data-action="focus"]')).toBeNull();
    const push = vi.spyOn(history, "pushState");                      // after the card, which has an entry of its own
    window.dispatchEvent(new PopStateEvent("popstate", { state: { f: "r" } }));
    expect(zoomedTo(root)).toBeUndefined();
    expect(push).not.toHaveBeenCalled();
  });
});

describe("the corners of a zoomed wheel", () => {
  const corners = (root: HTMLElement) =>
    Object.fromEntries([...root.querySelectorAll<HTMLElement>(".corner")].map((c) => [c.classList[1], c.dataset.id]));

  it("lead out to the full draw, out one level, and to the sections either side", async () => {
    installFetchStub({ snap: () => makeSyntheticSnapshot({ tour: "ATP", drawSize: 32, seed: 3 }) });
    const root = await mountApp();
    mockBack();
    const arc = () => root.querySelector<HTMLElement>('path.arc[data-id="r.0.0.0"]')!;
    click(arc()); click(arc());                                       // a quarterfinalist, then their quarter
    expect(corners(root)).toEqual({ tl: "", tr: "r.0", bl: "r.1.1", br: "r.0.1" });
    click(root.querySelector(".corner.br")!);
    expect(corners(root)).toEqual({ tl: "", tr: "r.0", bl: "r.0.0", br: "r.1.0" });
    click(root.querySelector('.corner[data-id=""]')!);
    expect(zoomedTo(root)).toBeUndefined();
    expect(root.querySelector('path.arc[data-id="r"]')).not.toBeNull(); // full draw restored
  });

  it("a half has no level between it and the full draw, so it offers just the one way out", async () => {
    const root = await mountApp();
    const push = vi.spyOn(history, "pushState");
    zoomQuarter(root);                                                // the card, then focus r.0.0 (1 push each)
    click(root.querySelector(".corner.tr")!);                         // out to the half
    expect(zoomedTo(root)).toBe("Top half");
    expect(corners(root)).toEqual({ tl: "", bl: "r.1", br: "r.1" });
    expect(push).toHaveBeenCalledTimes(2);                            // level change replaced, not pushed
  });

  it("keep keyboard focus in place while stepping, and on the wheel when the corner is gone", async () => {
    const root = await mountApp();
    mockBack();
    const press = (sel: string) => { const el = root.querySelector<HTMLElement>(sel)!; el.focus(); click(el); };
    const at = () => (document.activeElement as HTMLElement).className;
    press(".corner.br");                                              // a quarter's name…
    expect(at()).toBe("corner br");                                   // …becomes "next section"
    press(".corner.br");
    expect(at()).toBe("corner br");
    press(".corner.tr");                                              // out to a half, which has no such corner
    expect(document.activeElement).toBe(root.querySelector(".chart"));
  });
});

describe("focus history discipline (V1-simple: one entry per focus session)", () => {
  it("pushes ONE entry on entry, replaces on level change, pops exactly once on clear", async () => {
    const root = await mountApp();
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    const back = mockBack();
    const leaf = () => root.querySelector<HTMLElement>('path.arc[data-id="r.0.0.0"]')!;
    const { match, occupant } = leaf().dataset;
    const card = `/atp/2026/roland-garros?match=${match}&p=${occupant}`;

    click(leaf());                                           // select only — the card is a layer of its own:
    expect(push).toHaveBeenCalledTimes(1);                   // one entry for it, which is not a focus
    expect(push).toHaveBeenLastCalledWith({ d: 1 }, "", card);
    click(leaf());                                           // re-tap → enter focus
    expect(push).toHaveBeenCalledTimes(2);
    // the focus hash rides on the FULL view URL (path + query), not a bare "#…"
    expect(push).toHaveBeenLastCalledWith({ f: "r.0.0", d: 2 }, "", `${card}#r.0.0`);

    click(qArc(root));                                       // hub → out one level (still focused)
    expect(push).toHaveBeenCalledTimes(2);                   // a level CHANGE never adds an entry
    expect(replace).toHaveBeenLastCalledWith({ f: "r.0", d: 2 }, "", `${card}#r.0`);

    click(root.querySelector<HTMLElement>('.corner[data-id=""]')!); // ‹ Full draw
    expect(back).toHaveBeenCalledTimes(1);                   // gave the zoom's entry back…
    window.dispatchEvent(new PopStateEvent("popstate", { state: { d: 1 } })); // …and it lands on the card's
    esc();                                                   // the card goes, and its entry with it
    expect(back).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new PopStateEvent("popstate", { state: null }));
    esc(); esc();                                            // unwind everything else
    expect(back).toHaveBeenCalledTimes(2);                   // …exactly once each — nothing left to pop
  });

  it("a zoom with no card open is still one { f } entry on the bare view", async () => {
    const root = await mountApp();
    const push = vi.spyOn(history, "pushState");
    click(root.querySelector<HTMLElement>('.corner[data-id="r.0.0"]')!);
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenLastCalledWith({ f: "r.0.0" }, "", "/atp/2026/roland-garros#r.0.0");
  });

  it("re-entering focus after a clear PUSHES a fresh entry (ownsEntry reset on clear)", async () => {
    const root = await mountApp();
    const push = vi.spyOn(history, "pushState");
    mockBack();
    zoomQuarter(root);                                       // the card (push #1), then enter focus → push #2
    expect(push).toHaveBeenCalledTimes(2);
    click(root.querySelector<HTMLElement>('.corner[data-id=""]')!); // clear focus (pin + selection survive)
    expect(root.querySelector('.corner[data-id=""]')).toBeNull();
    click(root.querySelector<HTMLElement>('path.arc[data-id="r.0.0.0"]')!); // selection survived → re-tap re-enters focus
    expect(root.querySelector('.corner[data-id=""]')).not.toBeNull();
    expect(push).toHaveBeenCalledTimes(3);                   // a FRESH push, not a replace — the zoom's entry was handed back
  });

  it("a tour switch while focused pushes the un-zoomed view, leaving the zoomed entry behind", async () => {
    const root = await mountApp();
    const back = mockBack();
    zoomQuarter(root);                                  // focused
    expect(location.hash).toBe("#r.0.0");
    const push = vi.spyOn(history, "pushState");
    click(root.querySelector<HTMLElement>('[data-action="tour"][data-tour="ATP"]')!);
    expect(location.hash).toBe("");                          // exited zoom — the hash is gone…
    expect(push).toHaveBeenCalledTimes(1);                   // …via a NEW view entry (Back returns to the zoom)…
    expect(push).toHaveBeenLastCalledWith(null, "", "/atp/2026/roland-garros");
    expect(back).not.toHaveBeenCalled();                     // …never popped (no async back()/pushState race)
    expect(root.querySelector('.corner[data-id=""]')).toBeNull();        // focus cleared with the old draw
  });

  it("a tour switch with a card open pushes the bare view, leaving the card's entry behind (back stays untouched)", async () => {
    const root = await mountApp();
    const back = mockBack();
    click(qArc(root));                                       // select only — never entered focus
    const push = vi.spyOn(history, "pushState");
    click(root.querySelector<HTMLElement>('[data-action="tour"][data-tour="ATP"]')!);
    expect(push).toHaveBeenCalledTimes(1);                   // the card went with the old draw…
    expect(push).toHaveBeenLastCalledWith(null, "", "/atp/2026/roland-garros");
    expect(back).not.toHaveBeenCalled();                     // …via a NEW view entry, never a pop
  });

  it("a tour switch with nothing open does not touch history", async () => {
    const root = await mountApp();
    const back = mockBack();
    const push = vi.spyOn(history, "pushState");
    click(root.querySelector<HTMLElement>('[data-action="tour"][data-tour="ATP"]')!);
    expect(push).not.toHaveBeenCalled();
    expect(back).not.toHaveBeenCalled();                     // nothing owned → no pop
  });

  it("popstate routes through setFocus + draw: Forward re-enters, Back exits, stale ids drop", async () => {
    const root = await mountApp();
    const push = vi.spyOn(history, "pushState");
    window.dispatchEvent(new PopStateEvent("popstate", { state: { f: "r.0" } })); // Forward into focus
    expect(zoomedTo(root)).toBe("Top half");
    expect(push).not.toHaveBeenCalled();                     // adopt the entry, never re-push it
    window.dispatchEvent(new PopStateEvent("popstate", { state: null }));         // Back to base
    expect(root.querySelector('.corner[data-id=""]')).toBeNull();        // focus exits in one step
    window.dispatchEvent(new PopStateEvent("popstate", { state: { f: "r.0.0.0.0" } })); // deeper than the draw
    expect(root.querySelector('.corner[data-id=""]')).toBeNull();        // unresolvable id → no focus
  });
});

describe("startup history scrub (no deep-link restore — the URL must not lie)", () => {
  it("scrubs a pre-existing #focus hash/state so a later clear can never re-enter focus", async () => {
    // simulate reloading (or opening a shared link to) a focused URL
    history.replaceState({ f: "r.0.0" }, "", "/#r.0.0");
    const root = await mountApp();
    expect(location.hash).toBe("");                       // the URL no longer claims a focus…
    expect(history.state).toBeNull();                     // …and the entry carries no stale {f}
    expect(root.querySelector('.corner[data-id=""]')).toBeNull();     // (deep-link restore is deliberately absent)

    // focus then clear with jsdom's REAL (async) history.back(): it lands on the scrubbed
    // entry, whose popstate must normalize to "no focus" — before the scrub, the stale
    // hash/{f} would have silently turned the clear into "zoom back to a stale section"
    zoomQuarter(root);              
    expect(location.hash).toBe("#r.0.0");
    click(root.querySelector<HTMLElement>('.corner[data-id=""]')!);
    await waitFor(() => { if (location.hash) throw new Error("entry not popped yet"); });
    expect(root.querySelector('.corner[data-id=""]')).toBeNull();     // the clear stayed a clear
  });
});

describe("URL routing (shareable deep links)", () => {
  const url = () => location.pathname + location.search;
  /** The draw the header's title names, as its slug: "Roland Garros 2026" is "roland-garros". */
  const slamActive = (root: HTMLElement) =>
    root.querySelector('[data-action="browse"] .nm-full')?.textContent?.replace(/ \d{4}$/, "").toLowerCase().replace(/ /g, "-");

  it("cold-loads the full view from a deep URL (tour/slam + lens + sub) and canonicalizes it", async () => {
    history.replaceState(null, "", "/atp/2026/wimbledon?view=seed&sub=elo");
    const root = await mountApp();
    expect(slamActive(root)).toBe("wimbledon");                                   // path → slam
    expect(root.querySelector(".seed-panel")).not.toBeNull();                     // ?view=seed → seed lens
    expect(root.querySelector('[data-action="seed-sort"][data-sort="elo"].active')).not.toBeNull(); // &sub=elo
    expect(url()).toBe("/atp/2026/wimbledon?view=seed&sub=elo");                  // already canonical → unchanged
  });

  it("cold-loads court time one match at a time from ?sub=match, and drops it under a lens that has no use for it", async () => {
    history.replaceState(null, "", "/atp/2026/wimbledon?sub=match");
    let root = await mountApp();
    expect(root.querySelector('[data-action="time-mode"][data-mode="match"].active')).not.toBeNull();
    expect(root.querySelector(".leaderboard h2")!.textContent).toBe("Longest matches");
    expect(url()).toBe("/atp/2026/wimbledon?sub=match");                          // already canonical → unchanged
    history.replaceState(null, "", "/atp/2026/wimbledon?view=seed&sub=match");
    root = await mountApp();
    expect(root.querySelector('[data-action="seed-sort"][data-sort="seed"].active')).not.toBeNull(); // not mistaken for a sort
    root.querySelector<HTMLElement>('[data-action="colordim"][data-dim="time"]')!.click();
    expect(root.querySelector('[data-action="time-mode"][data-mode="total"].active')).not.toBeNull(); // nor kept for later
    expect(url()).toBe("/atp/2026/wimbledon");
  });

  it("says under the Elo list where the snapshot's ratings come from, and nothing under the seed list", async () => {
    const rated = structuredClone(SNAP);
    Object.values(rated.players)[0].elo = { overall: 2100.5, hard: 2050, clay: 2000, grass: 1950 };
    rated.tournament.eloMeta = { source: "ta-board", asOf: "2026-06-29" };
    installFetchStub({ snap: () => rated });
    history.replaceState(null, "", "/atp/2026/wimbledon?view=seed&sub=elo");
    const root = await mountApp();
    expect(root.querySelector(".seed-panel .sp-src")?.textContent).toBe("Elo · Tennis Abstract, as of 29 Jun");
    click(root.querySelector<HTMLElement>('[data-action="seed-sort"][data-sort="seed"]')!);
    expect(root.querySelector(".seed-panel")).not.toBeNull();
    expect(root.querySelector(".sp-src")).toBeNull();
  });

  it("asks for a fully named draw alongside the manifest, and fetches it only once", async () => {
    history.replaceState(null, "", "/atp/2026/roland-garros");
    const snapCalls = installFetchStub();
    const stub = globalThis.fetch;
    let releaseIndex = () => {};
    const gate = new Promise<void>((r) => { releaseIndex = r; });
    globalThis.fetch = (async (u: string) => { if (u.includes("index.json")) await gate; return stub(u); }) as typeof fetch;
    const mount = mountApp();
    await Promise.resolve();
    expect(snapCalls()).toBe(1);                                                  // in flight before the manifest answers
    releaseIndex();
    await mount;
    expect(snapCalls()).toBe(1);                                                  // …and adopted, not repeated
  });

  it("cold-loads '/' to the current tournament and canonicalizes the URL", async () => {
    history.replaceState(null, "", "/");
    const root = await mountApp();
    expect(slamActive(root)).toBe("roland-garros");                              // pickDefaultSlam (most-recent complete)
    expect(root.querySelector(".leaderboard")).not.toBeNull();                   // default lens (time)
    expect(url()).toBe("/atp/2026/roland-garros");                               // "/" rewritten to the concrete view
  });

  it("falls back to the default for a stale/invalid path and canonicalizes", async () => {
    history.replaceState(null, "", "/atp/1999/wimbledon?view=bogus"); // 1999 not in the manifest; bogus lens
    const root = await mountApp();
    expect(slamActive(root)).toBe("roland-garros");                              // unavailable year → default
    expect(url()).toBe("/atp/2026/roland-garros");                               // junk dropped on canonicalize
  });

  it("falls back to the other tour when the requested tour is absent from the manifest", async () => {
    history.replaceState(null, "", "/wta/2026/wimbledon"); // manifest is ATP-only → no WTA draw exists
    const root = await mountApp();
    expect(slamActive(root)).toBe("wimbledon");                                   // resolveRoute: WTA missing → same draw on ATP
    expect(url()).toBe("/atp/2026/wimbledon");                                    // canonicalized onto the real (ATP) draw
  });

  it("scrubs a cold-load focus hash but keeps the path + query view", async () => {
    history.replaceState({ f: "r.0.0" }, "", "/atp/2026/wimbledon?view=country#r.0.0");
    const root = await mountApp();
    expect(location.hash).toBe("");                                              // zoom is session-only → scrubbed
    expect(root.querySelector('.corner[data-id=""]')).toBeNull();                            // …not restored into focus
    expect(slamActive(root)).toBe("wimbledon");                                  // …but the shared VIEW survives
    expect(root.querySelector(".country-panel")).not.toBeNull();
    expect(url()).toBe("/atp/2026/wimbledon?view=country");
  });

  it("a slam switch pushes a new canonical entry (Back undoes it)", async () => {
    const root = await mountApp();
    const push = vi.spyOn(history, "pushState");
    pickDraw(root, "wimbledon");
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenLastCalledWith(null, "", "/atp/2026/wimbledon");
    expect(slamActive(root)).toBe("wimbledon");
  });

  it("a lens switch pushes ?view=… (Back undoes it)", async () => {
    const root = await mountApp();
    const push = vi.spyOn(history, "pushState");
    setLens(root, "seed");
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenLastCalledWith(null, "", "/atp/2026/roland-garros?view=seed");
  });

  it("re-selecting the active tour (no view change) adds no history entry", async () => {
    const root = await mountApp();
    const push = vi.spyOn(history, "pushState");
    click(root.querySelector<HTMLElement>('[data-action="tour"][data-tour="ATP"]')!);
    expect(push).not.toHaveBeenCalled();                                         // URL unchanged → no redundant entry
  });

  it("popstate restores the whole view from the URL (Back to a prior lens)", async () => {
    const root = await mountApp();
    setLens(root, "seed");                                                       // push ?view=seed
    expect(root.querySelector(".seed-panel")).not.toBeNull();
    // simulate the browser Back to the base entry: it moves location, then fires popstate
    history.replaceState(null, "", "/atp/2026/roland-garros");
    window.dispatchEvent(new PopStateEvent("popstate", { state: null }));
    expect(root.querySelector(".seed-panel")).toBeNull();                        // lens restored to the default…
    expect(root.querySelector(".leaderboard")).not.toBeNull();                   // …the time lens
  });

  it("popstate to a different slam swaps the draw (cached snapshot)", async () => {
    const root = await mountApp();
    pickDraw(root, "wimbledon"); // now on wimbledon
    expect(slamActive(root)).toBe("wimbledon");
    history.replaceState(null, "", "/atp/2026/roland-garros");                   // Back to the original draw
    window.dispatchEvent(new PopStateEvent("popstate", { state: null }));
    expect(slamActive(root)).toBe("roland-garros");
  });

  it("a lens switch made WHILE zoomed survives exiting the zoom (no silent revert)", async () => {
    const root = await mountApp();                          // roland-garros, time lens
    mockBack();
    zoomQuarter(root);                                 // zoom into the quarter r.0.0
    setLens(root, "seed");                                  // recolour the zoomed view → seed (replace, keeps zoom)
    expect(root.querySelector(".seed-panel")).not.toBeNull();
    expect(root.querySelector('.corner[data-id=""]')).not.toBeNull();   // still zoomed
    // exit the zoom via the "Full draw" crumb → setFocus(undefined) (replaceState scrub + back())
    click(root.querySelector<HTMLElement>('.corner[data-id=""]')!);
    // the real browser now lands on the pre-zoom entry, whose URL still encodes the OLD time lens
    history.replaceState(null, "", "/atp/2026/roland-garros");
    window.dispatchEvent(new PopStateEvent("popstate", { state: null }));
    expect(root.querySelector('.corner[data-id=""]')).toBeNull();        // zoom exited…
    expect(root.querySelector(".seed-panel")).not.toBeNull(); // …and the seed lens the user chose stuck
  });

  it("a lens click during the loading window is kept and writes no malformed /atp/0 URL", async () => {
    let release: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    globalThis.fetch = vi.fn(async (u: string | URL | Request) => {
      const s = String(u);
      if (s.includes("index.json")) { await gate; return { ok: true, status: 200, json: async () => INDEX } as Response; }
      const body = s.includes("roland-garros") || s.includes("wimbledon") ? SNAP : null;
      return { ok: body != null, status: body != null ? 200 : 404, json: async () => body } as Response;
    }) as typeof fetch;
    document.body.innerHTML = `<div id="app"></div>`;
    const root = document.getElementById("app")!;
    mounted.push(createApp(root));
    // loading state: the lens buttons render before the manifest resolves (year still 0)
    await waitFor(() => { if (!root.querySelector('[data-action="colordim"][data-dim="seed"]')) throw new Error("controls not up"); });
    expect(root.querySelector(".sunburst path.arc")).toBeNull();   // still loading
    setLens(root, "seed");                                          // click a lens mid-load
    expect(location.pathname.startsWith("/atp/0")).toBe(false);     // no malformed /atp/0/ pushed
    release!();                                                     // let the manifest (then snapshot) resolve
    await waitFor(() => { if (!root.querySelector(".sunburst path.arc")) throw new Error("bracket not up"); });
    expect(root.querySelector(".seed-panel")).not.toBeNull();      // the mid-load lens choice survived
  });
});

describe("ESC ladder (one layer per press, zoom last)", () => {
  it("unwinds tournament browser → card → nation → zoom, in that order", async () => {
    const root = await mountApp();
    mockBack();
    setLens(root, "country");
    zoomQuarter(root);                                                        // nation + match + zoom
    click(root.querySelector<HTMLElement>('[data-action="browse"]')!);

    escIn(); expect(document.querySelector(".tb")).toBeNull();
    expect(root.querySelector(".match-card")).not.toBeNull();
    esc(); expect(root.querySelector(".match-card")).toBeNull();
    expect(root.querySelector(".ct-row.on")).not.toBeNull();
    esc(); expect(root.querySelector(".ct-row.on")).toBeNull();
    expect(zoomedTo(root)).toBeDefined();
    esc(); expect(zoomedTo(root)).toBeUndefined();
  });
});

describe("the corners of the full draw", () => {
  it("are four real buttons that zoom to their quarter, and come back with the full draw", async () => {
    const root = await mountApp();
    mockBack();
    const ids = () => [...root.querySelectorAll<HTMLElement>("button.corner")].map((c) => c.dataset.id);
    expect(ids()).toEqual(["r.0.0", "r.0.1", "r.1.0", "r.1.1"]);
    click(root.querySelector(".corner")!);
    expect(zoomedTo(root)).toMatch(/'s quarter$/);
    esc();                                                             // zoom is the only layer up
    expect(ids()).toEqual(["r.0.0", "r.0.1", "r.1.0", "r.1.1"]);
  });

  it("keep the lit player's own corner bright while the rest dim", async () => {
    const root = await mountApp();
    const corner = [...root.querySelectorAll<HTMLElement>(".corner")].find((l) => l.dataset.occupant)!;
    hover(root.querySelector(`path.arc[data-occupant="${corner.dataset.occupant}"]`)!);
    expect(root.querySelector(".sunburst")!.classList.contains("arc-dim-mode")).toBe(true);
    expect(corner.classList.contains("arc-hl")).toBe(true);
    root.dispatchEvent(new Event("pointerleave"));
    expect(corner.classList.contains("arc-hl")).toBe(false);
  });
});

describe("centre pill while focused", () => {
  it("restores the pill naming the focused occupant (their on-arc hub label is dropped)", async () => {
    const root = await mountApp();                                    // finished slam → decided focus occupant shows on every lens
    mockBack();
    zoomQuarter(root);                                           // focus the quarter
    const occ = qArc(root).dataset.occupant!;                         // focused hub's occupant
    const name = SNAP.players[occ].name.split(" ").slice(-1)[0];
    expect(root.querySelector(".center-id")!.textContent).toContain(name);  // pill restored in focus mode
    // the pill carries the name — the hub must not also label it on-arc (anchors.delete(focusId))
    expect([...root.querySelectorAll(".arc-label")].map((t) => t.textContent)).not.toContain(name);
    esc();                                                            // close the card (zoom stays)
    expect(root.querySelector(".center-id")).not.toBeNull();          // pill still names the occupant…
  });

  it("falls back to the section-title pill when the focused node has no occupant (all-TBD)", async () => {
    // an unplayed draw whose r.0.0 subtree is fully TBD: both round-0 entrants nulled
    const tbd = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3, completedRounds: 0 });
    tbd.matches["0-0"].p1 = null;
    tbd.matches["0-0"].p2 = null;
    installFetchStub({ snap: () => tbd });
    const root = await mountApp();
    setLens(root, "seed");                                               // the all-TBD section-title fallback is Seed-only
    click(root.querySelector<HTMLElement>('.corner[data-id="r.0.0"]')!); // caption-only, still tappable
    const pill = root.querySelector(".center-id.center-sec")!;
    expect(pill).not.toBeNull();
    expect(pill.textContent).toBe("Quarter 1");                        // what its corner said too
    // …but the section-title fallback (no occupant) is Seed-only — Time/Country keep a clean centre
    for (const dim of ["time", "country"]) {
      setLens(root, dim);
      expect(root.querySelector(".center-id"), `section pill hidden on ${dim}`).toBeNull();
    }
  });

  it("shows a DECIDED focused occupant's pill on all three lenses (finished slam)", async () => {
    const root = await mountApp();                                    // default SNAP fully played → focus occupant decided
    mockBack();
    zoomQuarter(root);                                           // focus the quarter
    const name = SNAP.players[qArc(root).dataset.occupant!].name.split(" ").slice(-1)[0];
    for (const dim of ["time", "seed", "country"]) {
      setLens(root, dim);
      const pill = root.querySelector(".center-id");
      expect(pill, `pill on ${dim}`).not.toBeNull();
      expect(pill!.classList.contains("projected"), `decided on ${dim}`).toBe(false);
      expect(pill!.textContent, `name on ${dim}`).toContain(name);
    }
  });

  it("names the SECTION — not a projected favourite — when a focused occupant is undecided (Seed only)", async () => {
    // nothing played → the focused quarter (r.0.0) has a projected-favourite occupant, not a decided
    // one. Predictions are gone from the pill: Seed falls back to the section title instead.
    const live = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3, completedRounds: 0 });
    installFetchStub({ snap: () => live });
    const root = await mountApp();
    mockBack();
    zoomQuarter(root);                                          // focus the unplayed (projected) quarter
    setLens(root, "seed");
    expect(root.querySelector(".center-id.projected")).toBeNull();     // no predicted player, ever
    const pill = root.querySelector(".center-id.center-sec");
    expect(pill).not.toBeNull();                                       // section title instead
    expect(pill!.textContent!.trim()).not.toBe("");
    for (const dim of ["time", "country"]) {
      setLens(root, dim);
      expect(root.querySelector(".center-id"), `centre stays clean on ${dim}`).toBeNull();
    }
  });
});


describe("Help modal (sourced from docs/HELP.md)", () => {
  // The overlay lives in its own host appended to <body> (OUTSIDE #app), so a background redraw
  // can never wipe its scroll/accordion/focus; it is code-split, so opening is async (awaited
  // below via vi.waitFor). Closing is synchronous.
  const sheet = () => document.querySelector<HTMLElement>(".help-sheet");
  const awaitOpen = () => waitFor(() => { if (!sheet()) throw new Error("help sheet not mounted yet"); });

  it("the header ? button opens the dialog; ✕, scrim and Escape each close it", async () => {
    const root = await mountApp();
    const helpBtn = () => root.querySelector<HTMLElement>('.ctrl.help[data-action="toggle-help"]')!;
    expect(helpBtn()).not.toBeNull();
    expect(helpBtn().getAttribute("aria-expanded")).toBe("false"); // trigger reflects closed state at boot
    expect(sheet()).toBeNull();                                    // closed at boot

    click(helpBtn());                                              // open (lazy-loads the help chunk)
    await awaitOpen();
    expect(document.querySelector('.help-sheet[role="dialog"]')).not.toBeNull();
    expect(document.querySelector(".help-sec[open]")).not.toBeNull(); // first section expanded
    expect(helpBtn().getAttribute("aria-expanded")).toBe("true");  // …and the trigger now reads expanded
    expect(root.hasAttribute("inert")).toBe(true);                 // background is inert while the dialog is up

    click(document.querySelector<HTMLElement>(".help-close")!);    // ✕ closes (synchronous)
    expect(sheet()).toBeNull();
    expect(helpBtn().getAttribute("aria-expanded")).toBe("false");
    expect(root.hasAttribute("inert")).toBe(false);                // …and the background is interactive again

    click(helpBtn());                                              // reopen, then scrim-tap closes
    await awaitOpen();
    click(document.querySelector<HTMLElement>(".help-scrim")!);
    expect(sheet()).toBeNull();

    click(helpBtn());                                              // reopen, then Escape closes (top rung)
    await awaitOpen();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(sheet()).toBeNull();
  });

  it("moves focus into the dialog, traps Tab at both ends, and returns focus on close", async () => {
    const root = await mountApp();
    const helpBtn = () => root.querySelector<HTMLElement>('.ctrl.help[data-action="toggle-help"]')!;

    click(helpBtn());
    await awaitOpen();
    const sheetEl = sheet()!;
    expect(document.activeElement).toBe(sheetEl);                 // focus moves into the dialog on open

    // Expand every section so its links join the tab order — jsdom focuses <button>/<a href>
    // reliably, so we assert wrap against those boundaries (the trap also counts <summary>).
    const host = sheetEl.parentElement!;                          // the overlay's host (sibling of #app, under <body>)
    host.querySelectorAll<HTMLDetailsElement>(".help-sec").forEach((d) => (d.open = true));
    const stops = [...host.querySelectorAll<HTMLElement>('button:not([disabled]), summary, a[href]')]
      .filter((el) => { const d = el.closest("details"); return !d || (d as HTMLDetailsElement).open || el.tagName === "SUMMARY"; });
    const first = stops[0], last = stops[stops.length - 1];
    expect(first.classList.contains("help-close")).toBe(true);    // the ✕ is the first stop
    expect(last.tagName).toBe("A");                               // a credit link is the last stop (sections open)

    const tab = (el: Element, shiftKey = false) => {
      const e = new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true });
      el.dispatchEvent(e);
      return e;
    };
    last.focus();
    expect(tab(last).defaultPrevented).toBe(true);                // forward Tab off the last stop…
    expect(document.activeElement).toBe(first);                   // …wraps to the first
    first.focus();
    expect(tab(first, true).defaultPrevented).toBe(true);         // shift+Tab off the first…
    expect(document.activeElement).toBe(last);                    // …wraps to the last

    click(host.querySelector<HTMLElement>(".help-close")!);
    expect(sheet()).toBeNull();
    expect(document.activeElement).toBe(helpBtn());               // focus returns to the trigger on close
  });

  it("does not open over the tournament browser: one dialog at a time, and no state left behind", async () => {
    const root = await mountApp();
    const helpBtn = () => root.querySelector<HTMLElement>('.ctrl.help[data-action="toggle-help"]')!;

    click(root.querySelector<HTMLElement>('[data-action="browse"]')!);
    expect(document.querySelector(".tb")).not.toBeNull();         // the browser is open, the page behind it inert…
    expect(root.hasAttribute("inert")).toBe(true);

    click(helpBtn());                                             // …so a press that reaches Help all the same does nothing
    await new Promise((r) => setTimeout(r, 0));
    await import("./help");
    await new Promise((r) => setTimeout(r, 0));
    expect(sheet()).toBeNull();
    expect(document.querySelector(".tb")).not.toBeNull();
    expect(root.hasAttribute("inert")).toBe(true);

    escIn();                                                      // Escape is the browser's, and the page comes back whole
    expect(document.querySelector(".tb")).toBeNull();
    expect(root.hasAttribute("inert")).toBe(false);
    expect(helpBtn().getAttribute("aria-expanded")).toBe("false"); // Help was never open, and doesn't say it was
  });
});

describe("the tournament browser redraws the header alone", () => {
  const browser = () => document.querySelector(".tb");
  const trigger = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-action="browse"]')!;

  it("opens and closes without rebuilding the wheel", async () => {
    const root = await mountApp();
    const wheel = root.querySelector(".chart svg");
    click(trigger(root));
    expect(browser()).not.toBeNull();
    expect(root.contains(browser())).toBe(false);
    escIn();
    expect(browser()).toBeNull();
    expect(root.querySelector(".chart svg")).toBe(wheel);
  });

  it("a press beside it closes it and nothing else: the page under it is not pressed", async () => {
    const root = await mountApp();
    click(trigger(root));
    click(document.querySelector(".tb-scrim")!);
    expect(browser()).toBeNull();
    expect(root.querySelector(".match-card")).toBeNull();
    click(pickArc(root));                                          // the next one is the page's
    expect(root.querySelector(".match-card")).not.toBeNull();
  });
});

describe("Help when its code can't be loaded", () => {
  it("hands the page back instead of leaving it frozen behind a dialog that never came", async () => {
    vi.doMock("./help", () => { throw new Error("Failed to fetch dynamically imported module"); });
    const root = await mountApp();
    const btn = () => root.querySelector<HTMLElement>('.ctrl.help')!;
    try {
      click(btn());
      expect(root.hasAttribute("inert")).toBe(true);
      await waitFor(() => { if (root.hasAttribute("inert")) throw new Error("still inert"); });
      expect(btn().getAttribute("aria-expanded")).toBe("false");
    } finally { vi.doUnmock("./help"); }
    click(btn());                                                  // a later try fetches it afresh
    await waitFor(() => { if (!document.querySelector(".help-sheet")) throw new Error("not open yet"); });
    click(document.querySelector(".help-close")!);
  });
});

describe("load failure", () => {
  it.each(["/", "/atp/2026/roland-garros"])("shows an error with Retry when nothing can be fetched, and recovers on retry (%s)", async (path) => {
    history.replaceState(null, "", path);
    // every fetch fails → the bootstrap can get neither manifest nor snapshot
    globalThis.fetch = vi.fn(async () => ({ ok: false, status: 500, json: async () => null } as Response)) as typeof fetch;
    document.body.innerHTML = `<div id="app"></div>`;
    const root = document.getElementById("app")!;
    mounted.push(createApp(root));
    await waitFor(() => {
      if (!root.querySelector(".load-error")) throw new Error("error state not rendered yet");
    });
    expect(root.querySelector('.load-error [data-action="retry"]')).toBeTruthy();

    // the network comes back → Retry re-runs the bootstrap and renders the bracket
    installFetchStub();
    click(root.querySelector('[data-action="retry"]')!);
    await waitFor(() => {
      if (!root.querySelector(".sunburst path.arc")) throw new Error("bracket not rendered yet");
    });
    expect(root.querySelector(".load-error")).toBeNull();
  });
});

describe("live polling", () => {
  // Fake-timer base pinned to noon UTC: seeding from real-now would let the app's midnight
  // timer land inside an advanced window when the suite runs within ~91s of 00:00 UTC, swapping
  // the DOM mid-assertion — a daily flake window.
  const NOON = new Date("2026-06-15T12:00:00.000Z");

  it("refetches the live slam every 90s and redraws only when generatedAt changes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: NOON });
    let served: unknown = SNAP;
    const snapCalls = installFetchStub({ index: () => LIVE_INDEX, snap: () => served });
    const root = await mountApp();
    const before = snapCalls();

    // unchanged data: the tick fetches but must not rebuild the DOM
    const marker = root.querySelector(".chart svg")!;
    await vi.advanceTimersByTimeAsync(90_000);
    expect(snapCalls()).toBeGreaterThan(before);
    expect(root.querySelector(".chart svg")).toBe(marker); // same node → nothing swapped

    // changed data: the next tick redraws
    served = {
      ...makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3, completedRounds: 1 }),
      generatedAt: new Date(Date.now() + 60_000).toISOString(),
    };
    await vi.advanceTimersByTimeAsync(90_000);
    await waitFor(() => {
      if (root.querySelector(".chart svg") === marker) throw new Error("not redrawn yet");
    });
  });

  it("does not poll while the tab is hidden", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: NOON });
    const snapCalls = installFetchStub({ index: () => LIVE_INDEX });
    await mountApp();
    setHidden(true);
    const before = snapCalls();
    await vi.advanceTimersByTimeAsync(90_000);
    expect(snapCalls()).toBe(before);
  });

  it("refetches on tab return after the throttle window, not on a quick flip", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: NOON });
    const snapCalls = installFetchStub({ index: () => LIVE_INDEX });
    await mountApp();
    const before = snapCalls();
    const flip = () => {
      setHidden(true);
      document.dispatchEvent(new Event("visibilitychange"));
      setHidden(false);
      document.dispatchEvent(new Event("visibilitychange"));
    };

    // quick flip right after the mount-time fetch: throttled, no refetch
    flip();
    await vi.advanceTimersByTimeAsync(50); // drain the handler's async gate
    expect(snapCalls()).toBe(before);

    // return after half a poll interval (but before the 90s tick): the handler refetches
    await vi.advanceTimersByTimeAsync(46_000);
    flip();
    await waitFor(() => {
      if (snapCalls() <= before) throw new Error("no refetch on tab return yet");
    });
  });
});

describe("live score overlay (/api/live)", () => {
  const NOON2 = new Date("2026-06-15T12:00:00.000Z");
  // One real synthetic match renamed to JOIN_NAMES (only in this describe's snapshot), so the
  // Flashscore join resolves it while the shared SNAP stays untouched for every other test.
  const M = Object.values(SNAP.matches).find((x) => x.p1 && x.p2)!;
  const LIVE_SNAP: Snapshot = {
    ...SNAP,
    matches: { ...SNAP.matches, [M.id]: { ...M, winner: null, status: "scheduled", score: null } }, // still to be won
    players: {
      ...SNAP.players,
      [M.p1!]: { ...SNAP.players[M.p1!], name: JOIN_NAMES[0] },
      [M.p2!]: { ...SNAP.players[M.p2!], name: JOIN_NAMES[1] },
    },
  };

  /** installFetchStub preset for this describe — live manifest + the real-names snapshot, with a
   *  counted /api/live route serving `record` (re-read per request, so tests can mutate it). */
  function installLiveNet(record: () => unknown): () => number {
    let liveCalls = 0;
    installFetchStub({
      index: () => LIVE_INDEX,
      snap: () => LIVE_SNAP,
      live: () => { liveCalls++; return { matches: [record()] }; },
    });
    return () => liveCalls;
  }

  it("a live view's FIRST paint already carries the overlay — the pre-stoppage time is never painted", async () => {
    // Reload during a rain hold: the snapshot still holds SofaScore's ORIGINAL slot (12:30) while
    // the Flashscore record carries the resume slot (15:00). Fetched in series, the bracket painted
    // 12:30 for a whole round-trip and then visibly corrected itself. Nothing may paint 12:30.
    // (TZ is pinned to UTC for tests in vite.config.ts, so these are the literal rendered times.)
    vi.useFakeTimers({ shouldAdvanceTime: true, now: NOON2 });
    const nowSec = Math.floor(NOON2.getTime() / 1000);
    const ORIG = nowSec + 1800, RESUME = nowSec + 3 * 3600;
    installFetchStub({
      index: () => LIVE_INDEX,
      snap: () => ({
        ...LIVE_SNAP,
        matches: {
          ...LIVE_SNAP.matches,
          // undecided, so the arc is projected and actually carries an order-of-play tag
          [M.id]: { ...LIVE_SNAP.matches[M.id], status: "scheduled" as const, winner: null, score: null,
                    scheduledStart: ORIG, scheduledPrecise: true },
        },
      }),
      live: () => ({ matches: [{ ...JOIN_RECORD, stage: 3 as const, interrupted: true as const, resumesAt: RESUME }] }),
    });

    // Observe BODY, not root: that lets the observer be installed before mountApp creates root, so
    // this test keeps using the shared mount helper instead of re-implementing its ready contract.
    const painted: string[] = [];
    const obs = new MutationObserver(() => painted.push(document.body.innerHTML));
    obs.observe(document.body, { childList: true, subtree: true });
    const root = await mountApp();
    obs.disconnect();

    expect(root.innerHTML).toContain("15:00");                        // the resume slot is what shows
    expect(painted.some((h) => h.includes("12:30"))).toBe(false);     // and the original NEVER did
  });

  it("never joins the first overlay onto a view switched to while it was in flight", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: NOON2 });
    const wta = { ...LIVE_INDEX.slams[0], tour: "WTA" as const };
    installFetchStub({ index: () => ({ ...LIVE_INDEX, slams: [...LIVE_INDEX.slams, wta] }), snap: () => ({
      ...LIVE_SNAP, // both draws hold the pair, still to play
      matches: { ...LIVE_SNAP.matches, [M.id]: { ...M, status: "scheduled", winner: null, score: null } },
    }) });
    const stub = globalThis.fetch;
    let release = () => {};
    const held = new Promise<void>((r) => { release = r; });
    globalThis.fetch = (async (u: string) => {
      if (!u.includes("/api/live")) return stub(u);
      if (u.includes("tour=atp")) await held;
      return { ok: true, status: 200, json: async () => ({ matches: u.includes("tour=atp") ? [JOIN_RECORD] : [] }) };
    }) as typeof fetch;
    document.body.innerHTML = `<div id="app"></div>`;
    const root = document.getElementById("app")!;
    mounted.push(createApp(root));
    await vi.advanceTimersByTimeAsync(50);                            // manifest + snapshot in, overlay held
    click(root.querySelector('[data-action="tour"][data-tour="WTA"]')!);
    await vi.advanceTimersByTimeAsync(50);
    release();
    await vi.advanceTimersByTimeAsync(50);
    expect(root.querySelector(".sunburst path.arc")).not.toBeNull();
    expect(root.querySelector(".sunburst path.arc.live")).toBeNull(); // ATP's record stayed off the WTA draw
  });

  it("polls /api/live and brings a changing score to the open match", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: NOON2 });
    const open: Snapshot = { ...LIVE_SNAP, matches: { ...LIVE_SNAP.matches, [M.id]: { ...M, status: "scheduled", winner: null, score: null } } };
    let served: unknown = { ...JOIN_RECORD };
    installFetchStub({ index: () => LIVE_INDEX, snap: () => open, live: () => ({ matches: [served] }) });
    const root = await mountApp();
    click(root.querySelector(`path.arc[data-match="${M.id}"]`)!);
    const sets = () => [...root.querySelectorAll(".mc-score tr")].map((r) => [...r.querySelectorAll(".mc-set")].map((c) => c.textContent).join(" "));
    expect(sets()).toEqual(["6", "4"]);
    served = { ...JOIN_RECORD, sets: [[6, 4], [3, 0]] };
    await vi.advanceTimersByTimeAsync(30_000);
    await waitFor(() => expect(sets()).toEqual(["6 3", "4 0"]));
  });

  it("does not poll /api/live while the tab is hidden", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: NOON2 });
    const liveCalls = installLiveNet(() => JOIN_RECORD);
    await mountApp();
    await vi.advanceTimersByTimeAsync(50);                                              // let the mount-time kick settle
    setHidden(true);
    const before = liveCalls();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(liveCalls()).toBe(before);
  });

  it("does not poll /api/live on a non-live view", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: NOON2 });
    installFetchStub(); // standard (non-live) network → the view is "complete", so the live gate stays shut
    await mountApp();
    await vi.advanceTimersByTimeAsync(30_000);
    const polledLive = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls.some(([u]) => String(u).includes("/api/live"));
    expect(polledLive).toBe(false);
  });

  describe("point-by-point (/api/pbp)", () => {
    /** installLiveNet + an /api/pbp route. `game` is re-read per request; `pbpOk` can kill the route. */
    function installPbpNet(record: () => unknown, game: () => unknown, pbpOk: () => boolean = () => true) {
      const liveCalls = installLiveNet(record);
      const base = globalThis.fetch;
      let pbpCalls = 0;
      globalThis.fetch = vi.fn(async (url: string | URL | Request) => {
        const u = String(url);
        if (u.includes("/api/pbp")) {
          pbpCalls++;
          return { ok: pbpOk(), status: pbpOk() ? 200 : 500, json: async () => game() } as Response;
        }
        return base(url);
      }) as unknown as typeof fetch;
      const counter = (() => pbpCalls) as (() => number) & { live: () => number };
      counter.live = liveCalls;
      return counter;
    }
    const liveArc = (root: HTMLElement) => root.querySelector<HTMLElement>(`path.arc[data-match="${M.id}"]`)!;
    const ptsText = (root: HTMLElement) =>
      [...root.querySelectorAll<HTMLElement>(".mc-pts")].map((el) => el.textContent);

    it("kicks an immediate games refetch when the points reset at a game boundary", async () => {
      // The points path (8s) sees a game end (pair resets to 0-0) long before the games path
      // (15s tick + 10s cache) — without the kick the card shows OLD games beside NEW 0-0 points.
      vi.useFakeTimers({ shouldAdvanceTime: true, now: NOON2 });
      let game: unknown = { home: "0", away: "40" };
      const pbpCalls = installPbpNet(() => ({ ...JOIN_RECORD, srv: 1 }), () => game);
      const root = await mountApp();
      await vi.advanceTimersByTimeAsync(50);
      click(liveArc(root));
      await waitFor(() => { if (ptsText(root)[1] !== "40") throw new Error("points not applied"); });
      const before = pbpCalls.live();
      game = { home: "0", away: "0" };           // game over -> points reset
      await vi.advanceTimersByTimeAsync(8_100);  // one pbp tick, still inside the 15s live tick
      expect(pbpCalls.live()).toBeGreaterThan(before);
    });

    it("selecting the live match kicks an immediate /api/pbp fetch and fills the points in place", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true, now: NOON2 });
      let game: unknown = { home: "30", away: "15" };
      const pbpCalls = installPbpNet(() => ({ ...JOIN_RECORD, srv: 1 }), () => game);
      const root = await mountApp();
      await vi.advanceTimersByTimeAsync(50);
      click(liveArc(root));
      await waitFor(() => { if (pbpCalls() === 0) throw new Error("no immediate pbp kick"); });
      await waitFor(() => { if (ptsText(root)[0] !== "30") throw new Error("points not applied"); });
      expect(ptsText(root)).toEqual(["30", "15"]);            // record home = M.p1 → no flip
      // in-place update: the card's node identity survives the next tick
      const card = root.querySelector(".match-card")!;
      game = { home: "40", away: "15" };
      await vi.advanceTimersByTimeAsync(8_000);
      await waitFor(() => { if (ptsText(root)[0] !== "40") throw new Error("tick not applied"); });
      expect(root.querySelector(".match-card")).toBe(card);
    });

    it("re-tapping the already-selected live arc does not fire an extra immediate /api/pbp call", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true, now: NOON2 });
      const pbpCalls = installPbpNet(() => ({ ...JOIN_RECORD, srv: 1 }), () => ({ home: "30", away: "15" }));
      const root = await mountApp();
      await vi.advanceTimersByTimeAsync(50);
      click(liveArc(root));
      await waitFor(() => { if (pbpCalls() === 0) throw new Error("no immediate pbp kick"); });
      const before = pbpCalls();
      // re-tap the same arc: selectedMatchId is unchanged (this taps the tap-again-to-zoom branch),
      // so it must not force another out-of-cadence fetch — the 8s tick still covers it.
      click(liveArc(root));
      await vi.advanceTimersByTimeAsync(50);
      expect(pbpCalls()).toBe(before);
    });

    it("shows the chip when the point is a set point, in words, on the right player's row", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true, now: NOON2 });
      // an actually-IN-PROGRESS set (JOIN_RECORD's 6-4 is decided → the stale-context guard
      // suppresses chips): at 5-4 p1's 40-30 wins the set 6-4 ⇒ SP for p1 (0 completed sets)
      installPbpNet(() => ({ ...JOIN_RECORD, setsWon: [0, 0], sets: [[5, 4]], srv: 1 }), () => ({ home: "40", away: "30" }));
      const root = await mountApp();
      await vi.advanceTimersByTimeAsync(50);
      click(liveArc(root));
      await waitFor(() => {
        const chip = root.querySelector<HTMLElement>(".mc-chip:not([hidden])");
        if (chip?.textContent !== "set point") throw new Error("no set-point chip");
      });
      expect([...root.querySelectorAll<HTMLElement>(".mc-chip:not([hidden])")].map((c) => c.dataset.side)).toEqual(["p1"]);
    });

    it("does not poll /api/pbp while nothing is selected", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true, now: NOON2 });
      const pbpCalls = installPbpNet(() => JOIN_RECORD, () => ({ home: "0", away: "0" }));
      await mountApp();
      await vi.advanceTimersByTimeAsync(20_000);
      expect(pbpCalls()).toBe(0);
    });

    it("does not poll /api/pbp while the tab is hidden", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true, now: NOON2 });
      const pbpCalls = installPbpNet(() => ({ ...JOIN_RECORD, srv: 1 }), () => ({ home: "30", away: "15" }));
      const root = await mountApp();
      await vi.advanceTimersByTimeAsync(50);
      click(liveArc(root));
      await waitFor(() => { if (pbpCalls() === 0) throw new Error("no immediate pbp kick"); });
      setHidden(true);
      const before = pbpCalls();
      await vi.advanceTimersByTimeAsync(24_000);
      expect(pbpCalls()).toBe(before);
    });

    it("keeps the last shown points when a pbp fetch fails", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true, now: NOON2 });
      let ok = true;
      installPbpNet(() => ({ ...JOIN_RECORD, srv: 1 }), () => ({ home: "30", away: "15" }), () => ok);
      const root = await mountApp();
      await vi.advanceTimersByTimeAsync(50);
      click(liveArc(root));
      await waitFor(() => { if (ptsText(root)[0] !== "30") throw new Error("points not applied"); });
      ok = false;
      await vi.advanceTimersByTimeAsync(9_000);
      expect(ptsText(root)).toEqual(["30", "15"]);
    });

    it("ignores an out-of-order /api/pbp response (an older request resolving after a newer one)", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true, now: NOON2 });
      installLiveNet(() => ({ ...JOIN_RECORD, srv: 1 }));
      const base = globalThis.fetch;
      // /api/pbp requests hang until the test resolves them explicitly, in any order
      const pending: Array<(g: unknown) => void> = [];
      globalThis.fetch = vi.fn(async (url: string | URL | Request) => {
        const u = String(url);
        if (u.includes("/api/pbp")) {
          return new Promise<Response>((resolve) => {
            pending.push((g) => resolve({ ok: true, status: 200, json: async () => g } as Response));
          });
        }
        return base(url);
      }) as unknown as typeof fetch;
      const root = await mountApp();
      await vi.advanceTimersByTimeAsync(50);
      click(liveArc(root));                                     // request #1 (immediate kick) — left hanging
      await waitFor(() => { if (pending.length === 0) throw new Error("no immediate pbp kick"); });
      await vi.advanceTimersByTimeAsync(8_000);                 // request #2 (8s tick) — also hanging
      await waitFor(() => { if (pending.length < 2) throw new Error("no second pbp request"); });
      pending[1]({ home: "40", away: "0" });                    // newer response lands first
      await waitFor(() => { if (ptsText(root)[0] !== "40") throw new Error("newer points not applied"); });
      pending[0]({ home: "30", away: "15" });                   // then the stale one straggles in
      await vi.advanceTimersByTimeAsync(50);
      expect(ptsText(root)).toEqual(["40", "0"]);               // the stale response must not regress the display
    });

    it("re-renders placeholders (not minutes-old points) once the last pbp value is too old, with nothing else redrawing", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true, now: NOON2 });
      let ok = true;
      const served = { ...JOIN_RECORD, setsWon: [0, 0], sets: [[5, 4]], srv: 1 };
      const pbpCalls = installPbpNet(() => served, () => ({ home: "30", away: "15" }), () => ok);
      const root = await mountApp();
      await vi.advanceTimersByTimeAsync(50);
      click(liveArc(root));
      await waitFor(() => { if (ptsText(root)[0] !== "30") throw new Error("points not applied"); });
      const before = pbpCalls(), card = root.querySelector(".match-card");
      ok = false;                                               // upstream pbp dies for good
      await vi.advanceTimersByTimeAsync(40_000);                // ticks keep failing → the last game ages past 30s
      expect(pbpCalls()).toBeGreaterThan(before);
      expect(root.querySelector(".match-card")).toBe(card);     // no score changed, so nothing redrew the card
      expect(ptsText(root)).toEqual(["–", "–"]);                // placeholders are more honest than minutes-old points
    });
  });
});

describe("freshness chip", () => {
  it("refetches the current snapshot when clicked", async () => {
    const snapCalls = installFetchStub({ index: () => LIVE_INDEX });
    const root = await mountApp();
    const before = snapCalls();
    click(root.querySelector('[data-action="refresh"]')!);
    await waitFor(() => {
      if (snapCalls() <= before) throw new Error("no refetch yet");
    });
    await waitFor(() => {
      if (!root.querySelector('[data-action="refresh"]')) throw new Error("chip missing after redraw");
    });
  });

  it("is left off a finished draw, which no longer changes", async () => {
    const root = await mountApp();
    expect(root.querySelector(".status-refresh")).toBeNull();
    expect(root.querySelector(".credits")).not.toBeNull();
  });
});
