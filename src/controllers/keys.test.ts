// @vitest-environment jsdom
// The wheel by keyboard and screen reader, through createApp() on a synthetic draw. Every expectation is
// read off the fixture or off the wheel's own DOM: which arc opens which match is the wheel's business.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createApp } from "../app";
import { surnameOf } from "../derive/player";
import { installDomShims } from "../fixtures/dom";
import { makeSyntheticSnapshot } from "../fixtures/synthetic";
import type { Match, SlamIndex, Snapshot } from "../model";
import { landing, liveNews, moveTo, plainText, WHEEL_LABEL } from "./keys";

const DONE = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3 });
/** The same draw with the final still to play. One seeded stream feeds both, so the earlier rounds agree. */
const beforeFinal = (): Snapshot => makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3, completedRounds: 2 });
const slam = (name: string, status: "complete" | "live") => ({
  tour: "ATP" as const, year: 2026, slam: name, name, surface: "Clay", status,
  generatedAt: "2026-06-07T00:00:00.000Z", drawSize: 8,
});
const indexOf = (status: "complete" | "live"): SlamIndex =>
  ({ schemaVersion: 1, generatedAt: "2026-06-07T00:00:00.000Z", slams: [slam("roland-garros", status), slam("wimbledon", "complete")] });

let served: Record<string, Snapshot>;
let index: SlamIndex;
const mounted: Array<() => void> = [];
beforeEach(() => {
  installDomShims();
  served = { "roland-garros": DONE, wimbledon: { ...DONE, tournament: { ...DONE.tournament, slam: "wimbledon", name: "Wimbledon" } } };
  index = indexOf("complete");
  globalThis.fetch = (async (url: unknown) => {
    const u = String(url);
    const body = u.includes("/api/live") ? { matches: [] } : u.includes("index.json") ? index
      : served[/-([a-z-]+)\.json/.exec(u)?.[1] ?? ""] ?? null;
    return { ok: body != null, status: body != null ? 200 : 404, json: async () => structuredClone(body) };
  }) as unknown as typeof fetch;
});
afterEach(async () => {
  for (const dispose of mounted) dispose();
  mounted.length = 0;
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  document.body.innerHTML = "";
  history.replaceState(null, "", "/");
});

const waitFor = (check: () => void) => vi.waitFor(check, { timeout: 2000, interval: 1 });
let root: HTMLElement;
async function mountApp(): Promise<void> {
  history.replaceState(null, "", "/atp/2026/roland-garros");
  document.body.innerHTML = `<div id="app"></div>`;
  root = document.getElementById("app")!;
  mounted.push(createApp(root));
  await waitFor(() => { if (!root.querySelector(".chart path.arc")) throw new Error("no wheel yet"); });
}
const chart = () => root.querySelector<HTMLElement>(".chart")!;
const arc = (id: string) => root.querySelector<HTMLElement>(`.chart path.arc[data-id="${id}"]`)!;
const key = (k: string, on: Element = chart(), more: KeyboardEventInit = {}) =>
  on.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...more }));
const click = (el: Element) => el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
/** The id of the arc the keyboard outline is drawn round. */
const active = (): string | undefined => {
  const d = root.querySelector(".chart .arc-focus")!.getAttribute("d");
  return [...root.querySelectorAll<HTMLElement>(".chart path.arc")].find((a) => a.getAttribute("d") === d)?.dataset.id;
};
const status = () => root.querySelector(".arc-status")!.textContent!;
const news = () => root.querySelector(".live-news")!;
const card = () => root.querySelector('[data-region="card"]')!.innerHTML;
const ids = (list: string[]) => new Map(list.map((id) => [id, true]));
const FULL = ids(["r", "r.0", "r.1", "r.0.0", "r.0.1", "r.1.0", "r.1.1"]);

describe("moving between arcs", () => {
  it("goes round a ring and wraps, one ring in to the parent, one ring out to the first child", () => {
    expect(moveTo(FULL, "r.0.1", "ArrowRight")).toBe("r.1.0");
    expect(moveTo(FULL, "r.1.1", "ArrowRight")).toBe("r.0.0");
    expect(moveTo(FULL, "r.0.0", "ArrowLeft")).toBe("r.1.1");
    expect(moveTo(FULL, "r.1.0", "ArrowUp")).toBe("r.1");
    expect(moveTo(FULL, "r.1", "ArrowDown")).toBe("r.1.0");
    expect(moveTo(FULL, "r.1.1", "Home")).toBe("r");
  });
  it("stays put with nowhere to go, and leaves every other key alone", () => {
    expect(moveTo(FULL, "r", "ArrowUp")).toBe("r");
    expect(moveTo(FULL, "r", "ArrowRight")).toBe("r");
    expect(moveTo(FULL, "r.0.1", "ArrowDown")).toBe("r.0.1");
    expect(moveTo(FULL, "r.0", "Escape")).toBeUndefined();
    expect(moveTo(FULL, "r.0", "a")).toBeUndefined();
  });
  it("on a zoomed wheel, Home is the section's own arc and Up stops there", () => {
    const zoomed = ids(["r.1", "r.1.0", "r.1.1"]);
    expect(moveTo(zoomed, "r.1.1", "Home")).toBe("r.1");
    expect(moveTo(zoomed, "r.1", "ArrowUp")).toBe("r.1");
    expect(moveTo(zoomed, "r.1.0", "ArrowLeft")).toBe("r.1.1");
  });
  it("after a redraw keeps the arc, else its nearest ancestor still drawn, else the centre", () => {
    expect(landing(FULL, "r.0.1")).toBe("r.0.1");
    expect(landing(ids(["r", "r.0", "r.1"]), "r.0.1.1")).toBe("r.0");
    expect(landing(ids(["r.1", "r.1.0", "r.1.1"]), "r.0.1")).toBe("r.1");
    expect(landing(ids([]), "r.0")).toBe("");
  });
});

describe("the wheel by keyboard", () => {
  it("is one tab stop with a name that says how to use it, and none while there is no draw", async () => {
    const loading = mountApp();
    expect(chart().tabIndex).toBe(-1);
    expect(chart().hasAttribute("aria-label")).toBe(false);
    await loading;
    expect(chart().tabIndex).toBe(0);
    expect(chart().getAttribute("aria-label")).toBe(WHEEL_LABEL);
    expect(chart().getAttribute("role")).toBe("application");
    expect(root.querySelectorAll(".chart path[tabindex], .chart svg [tabindex]").length).toBe(0);
  });

  it("starts at the centre and follows the arrow keys", async () => {
    await mountApp();
    chart().focus();
    expect(active()).toBe("r");
    const went = (k: string) => { key(k); return active(); };
    expect(went("ArrowDown")).toBe("r.0");
    expect(went("ArrowRight")).toBe("r.1");
    expect(went("ArrowRight")).toBe("r.0");
    expect(went("ArrowLeft")).toBe("r.1");
    expect(went("ArrowDown")).toBe("r.1.0");
    expect(went("ArrowLeft")).toBe("r.0.1");
    expect(went("ArrowUp")).toBe("r.0");
    expect(went("Home")).toBe("r");
    expect(went("ArrowUp")).toBe("r");
    expect(document.activeElement).toBe(chart());
  });

  it("keeps an arrow key from scrolling the page, and leaves Escape and Tab to the page", async () => {
    await mountApp();
    chart().focus();
    expect(key("ArrowDown")).toBe(false); // default prevented
    expect(key(" ")).toBe(false);
    expect(key("Escape")).toBe(true);
    expect(key("Tab")).toBe(true);
    expect(key("ArrowRight", chart(), { ctrlKey: true })).toBe(true);
  });

  it("says who the active arc is: set, never queued", async () => {
    await mountApp();
    chart().focus();
    expect(status()).toContain(DONE.players[arc("r").dataset.occupant!].name); // tabbing in says where you are
    key("ArrowDown"); key("ArrowDown"); key("ArrowRight");
    const who = DONE.players[arc(active()!).dataset.occupant!];
    expect(status()).toContain(who.name);
    expect(status()).toContain(`seed ${who.seed}`);
    expect(status()).not.toContain("<");
    expect(root.querySelector(".arc-status")!.childNodes.length).toBe(1); // one text, the latest
    const said = status();
    key("Home"); key("ArrowUp"); // nowhere to go: said again, as a change the screen reader will speak
    expect(status()).not.toBe(said);
    expect(status().trim()).toContain(DONE.players[arc("r").dataset.occupant!].name);
    const region = root.querySelector(".arc-status")!;
    expect(region.getAttribute("role")).toBe("status");
    expect(region.getAttribute("aria-live")).toBe("polite");
  });

  it("Enter and Space press the active arc exactly as a click does, and focus stays on the wheel", async () => {
    await mountApp();
    click(arc("r.1"));
    const byClick = card();
    expect(byClick).not.toBe("");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(card()).toBe("");

    chart().focus();
    key("Home"); key("ArrowDown"); key("ArrowRight");
    expect(active()).toBe("r.1");
    key("Enter");
    expect(card()).toBe(byClick);
    expect(document.activeElement).toBe(chart());
    expect(status()).toMatch(/^Match card opened: .+ against .+, /);
    expect(active()).toBe("r.1");

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    key(" ");
    expect(card()).toBe(byClick);
    key("Enter", chart(), { repeat: true }); // a held key is one press
    expect(root.querySelector(".chart nav")).toBeNull();
  });

  it("a second Enter zooms in as a second click does; the arc stays active and Home is the section's centre", async () => {
    await mountApp();
    chart().focus();
    key("ArrowDown"); key("ArrowDown"); key("Enter"); key("Enter"); // a semifinalist: their semifinal, then its half
    const zoomed = root.querySelector(".chart nav")!.getAttribute("aria-label")!;
    expect(zoomed).toMatch(/^Zoomed to /);
    expect(status()).toBe(zoomed);
    expect(active()).toBe("r.0.0");
    key("ArrowDown"); key("Home");
    expect(active()).toBe("r.0");
    key("Enter"); // the hub: out again
    expect(root.querySelector(".chart nav")).toBeNull();
    expect(status()).toBe("Full draw");
  });

  it("moves to the centre of what is drawn when a zoom leaves the active arc out", async () => {
    await mountApp();
    chart().focus();
    key("ArrowDown"); key("ArrowDown");
    const at = active()!;
    const elsewhere = [...root.querySelectorAll<HTMLElement>('.corner[data-action="focus"]')].find((c) => c.dataset.id && !at.startsWith(c.dataset.id))!;
    const to = elsewhere.dataset.id!;
    click(elsewhere);
    expect(arc(at)).toBeNull();
    expect(active()).toBe(to);
  });

  it("leaves the keys of a control inside the wheel to that control, and carries on from a clicked arc", async () => {
    await mountApp();
    chart().focus();
    key("ArrowRight", root.querySelector(".corner")!);
    expect(active()).toBe("r");
    click(arc("r.0.1"));
    expect(active()).toBe("r.0.1");
    key("ArrowRight");
    expect(active()).toBe("r.1.0");
    expect(chart().classList.contains("keys-on")).toBe(true);
    chart().dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(chart().classList.contains("keys-on")).toBe(false);
  });

  it("does not speak for a pointer: its press focuses the wheel before its click picks an arc", async () => {
    await mountApp();
    arc("r.0").dispatchEvent(new Event("pointerdown", { bubbles: true }));
    chart().focus();
    expect(status()).toBe("");
    chart().blur();
    chart().focus(); // tabbed back to
    expect(status()).not.toBe("");
  });
});

describe("the tip as plain words", () => {
  it("reads each line as a sentence and the seed as a seed", () => {
    expect(plainText(`<b><img alt=""> Ana Li <span class="seed"><span class="sr-only">seed </span>4</span></b><p>Final: beat Roe</p><p>6-2 6-3</p>`))
      .toBe("Ana Li, seed 4. Final: beat Roe. 6-2 6-3");
    expect(plainText(`<b>Ana Li <span class="seed" role="img" aria-label="wild card">WC</span></b><p>Final: beat Roe</p>`))
      .toBe("Ana Li, wild card. Final: beat Roe");
    expect(plainText("")).toBe("");
  });
});

describe("live results", () => {
  const final = (s: Snapshot): Match => s.matches[s.rounds[s.rounds.length - 1].matchIds[0]];
  /** "A beat B 6-2 6-2, final", spelled out from the finished fixture. */
  const result = (): string => {
    const m = final(DONE), won = m.winner!, lost = won === "p1" ? "p2" : "p1";
    return `${surnameOf(DONE, m[won])} beat ${surnameOf(DONE, m[lost])} ${m.score!.map((s) => `${s[won]}-${s[lost]}`).join(" ")}, final`;
  };
  const playing = (score: Match["score"], extra: Partial<Match> = {}): Snapshot => {
    const s = beforeFinal();
    Object.assign(final(s), { status: "live", score }, extra);
    return s;
  };

  it("tells a match that has finished, with its score and round", () => {
    expect(liveNews(beforeFinal(), DONE)).toEqual([result()]);
    expect(liveNews(DONE, DONE)).toEqual([]);
    expect(liveNews(playing([{ p1: 6, p2: 2 }, { p1: 5, p2: 2 }]), DONE)).toEqual([result()]);
  });
  it("tells a set that has ended in a match still being played, and never a game or a point", () => {
    const s = beforeFinal(), m = final(s);
    const [a, b] = [surnameOf(s, m.p1), surnameOf(s, m.p2)];
    const firstSet = playing([{ p1: 6, p2: 4 }, { p1: 0, p2: 0 }]);
    expect(liveNews(playing([{ p1: 5, p2: 4 }]), firstSet)).toEqual([`${a} won the first set 6-4 against ${b}, final`]);
    expect(liveNews(firstSet, playing([{ p1: 6, p2: 4 }, { p1: 2, p2: 1 }]))).toEqual([]);
    expect(liveNews(firstSet, playing([{ p1: 6, p2: 4 }, { p1: 0, p2: 0 }], { live: { set: 2, game: "30-15", server: "p1" } }))).toEqual([]);
    expect(liveNews(playing([{ p1: 6, p2: 4 }, { p1: 5, p2: 6 }]), playing([{ p1: 6, p2: 4 }, { p1: 5, p2: 7 }, { p1: 0, p2: 0 }])))
      .toEqual([`${b} won the second set 7-5 against ${a}, final`]);
  });
  it("says a walkover and a retirement as what they were", () => {
    const over = (status: Match["status"], score: Match["score"]): Snapshot => {
      const s = beforeFinal();
      Object.assign(final(s), { status, winner: "p2", score });
      return s;
    };
    const s = beforeFinal(), m = final(s);
    const [a, b] = [surnameOf(s, m.p1), surnameOf(s, m.p2)];
    expect(liveNews(s, over("walkover", null))).toEqual([`${b} beat ${a} by walkover, final`]);
    expect(liveNews(s, over("retired", [{ p1: 4, p2: 6 }, { p1: 1, p2: 2 }]))).toEqual([`${b} beat ${a} 6-4 2-1 (retired), final`]);
  });

  it("announces a finished match once, and nothing on the first draw", async () => {
    index = indexOf("live");
    served["roland-garros"] = beforeFinal();
    await mountApp();
    expect(news().getAttribute("aria-live")).toBe("polite");
    expect(news().textContent).toBe("");

    const refresh = async (snap: Snapshot, generatedAt: string): Promise<void> => {
      served["roland-garros"] = { ...snap, generatedAt };
      click(root.querySelector('[data-action="refresh"]')!);
      await waitFor(() => { if (!root.querySelector(".status-label")!.textContent!.startsWith("Updated")) throw new Error("still updating"); });
    };
    await refresh(DONE, "2026-06-07T01:00:00.000Z");
    expect(news().textContent).toBe(result());

    news().textContent = "";
    await refresh(DONE, "2026-06-07T02:00:00.000Z"); // the same result, published again
    click(arc("r.0"));                                // and a redraw that brings no data at all
    expect(news().textContent).toBe("");
  });

  it("says nothing when the user switches to another draw", async () => {
    index = indexOf("live");
    served["roland-garros"] = beforeFinal(); // wimbledon is the same draw with its final played
    await mountApp();
    click(root.querySelector('[data-action="browse"]')!); // the draw's title opens the tournament browser, outside the app root
    click(document.querySelector('.tb a[data-tb="draw"][data-slam="wimbledon"]')!);
    await waitFor(() => { if (!document.title.startsWith("Wimbledon")) throw new Error("not switched yet"); });
    expect(news().textContent).toBe("");
  });
});
