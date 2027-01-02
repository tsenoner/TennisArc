// The page as one function of state: what the list opens with, and what the foot says about the data.
import { describe, expect, it } from "vitest";
import { ARCHIVED_INDEX, drawKey, initialState, type AppState } from "./controllers/state";
import { QUALIFYING } from "./fixtures/qualifying";
import { makeSyntheticSnapshot } from "./fixtures/synthetic";
import type { Match, SlamStatus, Snapshot } from "./model";
import { renderFooter, renderPlaceholder, renderView } from "./view";

// Tests run in UTC, so the viewer's clock reads the same as the timestamps written here.
const NOW = Date.UTC(2026, 6, 6, 14, 40);
const iso = (ms: number): string => new Date(ms).toISOString();
const MIN = 60_000;

/** The app looking at `snap`, with the manifest saying the draw is `status`. */
function stateFor(snap: Snapshot, status: SlamStatus): AppState {
  const { slam, year, name, surface, drawSize } = snap.tournament;
  return {
    ...initialState({}, "dark"), tour: snap.tour, year, slam,
    index: { schemaVersion: 1, generatedAt: snap.generatedAt, slams: [{ tour: snap.tour, year, slam, name, surface, status, generatedAt: snap.generatedAt, drawSize }] },
  };
}
/** A 16 draw after its first round, with a quarterfinal on court, one held over and one given a slot. */
function midSlam(): Snapshot {
  const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 16, seed: 3, completedRounds: 1 });
  const set = (id: string, over: Partial<Match>) => Object.assign(s.matches[id], over);
  set("1-0", { status: "live", score: [{ p1: 6, p2: 4 }, { p1: 1, p2: 2 }] });
  set("1-1", { status: "suspended", score: [{ p1: 3, p2: 3 }], scheduledStart: NOW / 1000 + 3600 });
  set("1-2", { status: "scheduled", scheduledStart: NOW / 1000 + 7200, scheduledPrecise: true, scheduledCourt: "Court 1" });
  return s;
}
const list = (state: AppState, snap: Snapshot): string => renderView(state, snap, NOW, 700).regions.list;

describe("what the list opens with", () => {
  it("a live draw with no card open: what is on, in order, ahead of the lens ranking", () => {
    const snap = midSlam(), html = list(stateFor(snap, "live"), snap);
    const order = ["On court now</h2>", "Suspended</h2>", "Next</h2>", "Most time on court</h2>"].map((h) => html.indexOf(h));
    expect(order[0]).toBeGreaterThan(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(html.startsWith('<section class="panel on-now on-live">')).toBe(true);
    expect(html.match(/data-action="open-match"/g)).toHaveLength(3);
  });

  it("stays while a card is open, so nothing under it moves", () => {
    const snap = midSlam();
    const match = { ...stateFor(snap, "live"), selected: { matchId: "1-0", nodeId: "" } };
    const player = { ...stateFor(snap, "live"), pinnedId: snap.matches["1-0"].p1! };
    for (const state of [match, player]) {
      const html = list(state, snap);
      expect(html).toContain("on-now");
      expect(html).toContain("Most time on court");
    }
  });

  it("is absent, with no empty heading, when a live draw has nothing on and nothing given a slot", () => {
    const snap = makeSyntheticSnapshot({ tour: "ATP", drawSize: 16, seed: 3, completedRounds: 1 });
    const html = list(stateFor(snap, "live"), snap);
    expect(html).not.toContain("on-now");
    expect(html.match(/<h2>/g)).toHaveLength(1); // the ranking's own
    expect(html.startsWith('<div class="legend">')).toBe(true);
  });

  it("only a live draw says what is on: an upcoming one keeps to the ranking", () => {
    const snap = midSlam();
    expect(list(stateFor(snap, "upcoming"), snap)).not.toContain("on-now");
  });

  it("a draw with qualifying data has its qualifying line after the lead and ahead of the lens, in every lens; one without has none", () => {
    const snap = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3 });
    const state = stateFor(snap, "complete");
    expect(list(state, snap)).not.toContain("toggle-qualifying");
    const fed: Snapshot = { ...snap, qualifying: QUALIFYING.map((m) => ({ ...m, winner: { ...m.winner, id: null }, loser: { ...m.loser, id: null } })) };
    for (const colorDim of ["time", "seed", "country"] as const) {
      const html = list({ ...state, colorDim }, fed);
      const order = ['class="panel champion"', 'data-action="toggle-qualifying" aria-expanded="false"', 'class="legend"'].map((part) => html.indexOf(part));
      expect(order[0]).toBeGreaterThan(-1);
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(html).not.toContain("ql-list");
    }
    const open = list({ ...state, qualifyingOpen: true }, fed);
    expect(open).toContain('data-action="toggle-qualifying" aria-expanded="true"');
    expect(open.match(/class="ql-place"/g)).toHaveLength(2);
    // a live draw keeps what is on court first
    const live = midSlam(), liveHtml = list(stateFor(live, "live"), { ...live, qualifying: fed.qualifying });
    expect(liveHtml.indexOf("on-now")).toBeLessThan(liveHtml.indexOf("toggle-qualifying"));
  });

  it("a finished draw opens with its champion, card or no card, and never says 'still in'", () => {
    const snap = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3 });
    const final = snap.matches[snap.rounds[snap.rounds.length - 1].matchIds[0]];
    const champ = snap.players[final[final.winner!]!];
    const state = stateFor(snap, "complete");
    for (const s of [state, { ...state, selected: { matchId: final.id, nodeId: "r" } }]) {
      const html = list(s, snap);
      expect(html.startsWith('<section class="panel champion">')).toBe(true);
      expect(html).toContain(`data-action="open-match" data-match="${final.id}"`);
      expect(html).toContain(`<b>${champ.name}</b>`);
      expect(html).not.toContain("on-now");
    }
    for (const colorDim of ["time", "seed", "country"] as const)
      expect(list({ ...state, colorDim }, snap)).not.toContain("still in");
    // the same draw while it is still being played does count who is left
    expect(list({ ...stateFor(snap, "live"), colorDim: "seed" }, snap)).toContain("Seeds still in");
  });
});

describe("how fresh the data is", () => {
  const snapAt = (ms: number): Snapshot => ({ ...makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3 }), generatedAt: iso(ms) });
  const label = (html: string): string => /<span class="status-label">([^<]*)<\/span>/.exec(html)?.[1] ?? "";

  it("a live draw gives the time it was updated on the viewer's clock, with the refresh button", () => {
    const snap = snapAt(NOW - 8 * MIN), html = renderFooter(stateFor(snap, "live"), snap, NOW);
    expect(label(html)).toBe("Updated 14:32");
    expect(html).toContain('data-action="refresh"');
    // a time of day, not an age: it reads the same a quarter of an hour on
    expect(label(renderFooter(stateFor(snap, "live"), snap, NOW + 15 * MIN))).toBe("Updated 14:32");
  });

  it("says so plainly once a live draw's data is more than 45 minutes old", () => {
    const snap = snapAt(NOW - 90 * MIN), state = stateFor(snap, "live");
    expect(label(renderFooter(state, snap, NOW))).toBe("Updated 13:10, may be out of date");
    expect(label(renderFooter(state, snap, NOW - 45 * MIN))).toBe("Updated 13:10"); // 45 minutes exactly is still in time
    expect(label(renderFooter(state, snap, NOW - 45 * MIN + 1000))).toBe("Updated 13:10, may be out of date");
    // a draw that has not started has no scores to fall behind
    expect(label(renderFooter(stateFor(snap, "upcoming"), snap, NOW))).toBe("Updated 13:10");
  });

  it("names the day once the update is not today's", () => {
    const snap = snapAt(Date.UTC(2026, 6, 5, 23, 5));
    expect(label(renderFooter(stateFor(snap, "upcoming"), snap, NOW))).toBe("Updated 5 Jul at 23:05");
    expect(label(renderFooter(stateFor(snap, "live"), snap, NOW))).toBe("Updated 5 Jul at 23:05, may be out of date");
  });

  it("beyond two days gives the date alone, with its year once that is another year: never an age", () => {
    const state = (snap: Snapshot) => stateFor(snap, "upcoming");
    const two = snapAt(NOW - 48 * 60 * MIN), older = snapAt(NOW - 48 * 60 * MIN - 1000), lastYear = snapAt(Date.UTC(2025, 11, 30, 9, 15));
    expect(label(renderFooter(state(two), two, NOW))).toBe("Updated 4 Jul at 14:40"); // two days exactly still has its time
    expect(label(renderFooter(state(older), older, NOW))).toBe("Updated 4 Jul");
    expect(label(renderFooter(state(lastYear), lastYear, NOW))).toBe("Updated 30 Dec 2025");
    expect(label(renderFooter(stateFor(older, "live"), older, NOW))).toBe("Updated 4 Jul, may be out of date");
    for (const snap of [two, older, lastYear]) expect(label(renderFooter(state(snap), snap, NOW))).not.toMatch(/\bago\b|\d+\s?h\b/);
  });

  it("a finished draw says 'Final results' and the day they were written, and offers neither an age nor a refresh", () => {
    // 1219 hours back: what used to read "updated 1219h ago"
    const snap = snapAt(NOW - 1219 * 60 * MIN), html = renderFooter(stateFor(snap, "complete"), snap, NOW);
    expect(html).toContain('<p class="status-final">Final results, as of 16 May 2026</p>');
    expect(html).not.toMatch(/\bago\b|1219/);
    const undated = { ...snap, generatedAt: "" };
    expect(renderFooter(stateFor(undated, "complete"), undated, NOW)).toContain('<p class="status-final">Final results</p>');
    expect(html).not.toContain("Updated");
    expect(html).not.toContain("status-refresh");
    expect(html).toContain("Tennis Abstract"); // the credits stay
  });

  it("keeps 'updating…' and 'update failed' ahead of any time, on a finished draw too", () => {
    const snap = snapAt(NOW - 90 * MIN);
    for (const status of ["live", "complete"] as const) {
      const state = stateFor(snap, status);
      expect(label(renderFooter({ ...state, refreshing: drawKey(state) }, snap, NOW))).toBe("updating…");
      expect(label(renderFooter({ ...state, refreshFailed: drawKey(state) }, snap, NOW))).toBe("update failed");
    }
  });

  it("offers the refresh alone when the data carries no usable timestamp", () => {
    const snap = { ...snapAt(NOW), generatedAt: "" };
    expect(label(renderFooter(stateFor(snap, "live"), snap, NOW))).toBe("Refresh");
  });
});

describe("what the foot owns up to", () => {
  const snapAt = (ms: number): Snapshot => ({ ...makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3 }), generatedAt: iso(ms) });
  const note = (html: string): string => /<p class="status-note" role="status">([^<]*)<\/p>/.exec(html)?.[1] ?? "";
  const label = (html: string): string => /<span class="status-label">([^<]*)<\/span>/.exec(html)?.[1] ?? "";
  const snap = snapAt(Date.UTC(2026, 5, 13, 9, 0));

  it("says nothing while the data is the data host's and the live scores answer", () => {
    for (const status of ["upcoming", "live", "complete"] as const) expect(renderFooter(stateFor(snap, status), snap, NOW)).not.toContain("status-note");
  });

  it("an archived draw says what happened and of when the copy is, with the way to try again, finished or not", () => {
    for (const status of ["upcoming", "live", "complete"] as const) {
      const state = stateFor(snap, status);
      for (const what of [ARCHIVED_INDEX, drawKey(state)]) {
        const html = renderFooter({ ...state, archived: new Set([what]) }, snap, NOW);
        expect(note(html)).toBe("Live data is unreachable. This is an archived copy from 13 Jun 2026.");
        expect(label(html)).toBe("Try again");
        expect(html).toContain('data-action="refresh"');
        expect(html).not.toContain("status-final");
        expect(html).not.toContain("Updated");
      }
      // another draw's archived copy says nothing about this one
      expect(renderFooter({ ...state, archived: new Set(["WTA:2026:wimbledon"]) }, snap, NOW)).not.toContain("status-note");
    }
  });

  it("keeps 'updating…' ahead of 'Try again' while the retry is on its way", () => {
    const state = { ...stateFor(snap, "live"), archived: new Set([ARCHIVED_INDEX]) };
    const html = renderFooter({ ...state, refreshing: drawKey(state) }, snap, NOW);
    expect(label(html)).toBe("updating…");
    expect(html).toContain("status-note");
  });

  it("a live draw whose score feed stopped answering says which scores these are, and keeps its time", () => {
    const fresh = snapAt(NOW - 8 * MIN), state = stateFor(fresh, "live"), down = { ...state, liveDown: drawKey(state) };
    const html = renderFooter(down, fresh, NOW);
    expect(note(html)).toBe("Live scores are unavailable. The scores here update every 30 minutes.");
    expect(label(html)).toBe("Updated 14:32");
    // only the draw it is about, and only while it is live
    expect(renderFooter({ ...state, liveDown: "WTA:2026:wimbledon" }, fresh, NOW)).not.toContain("status-note");
    const over = stateFor(fresh, "complete");
    expect(renderFooter({ ...over, liveDown: drawKey(over) }, fresh, NOW)).not.toContain("status-note");
    // the archive notice covers it
    expect(note(renderFooter({ ...down, archived: new Set([ARCHIVED_INDEX]) }, fresh, NOW))).toContain("archived copy");
  });
});

describe("while there is no draw to show", () => {
  it("says the data host is down when the archived list of draws doesn't have the one asked for", () => {
    const failed = { ...initialState({}, "dark"), loadFailed: true };
    expect(renderPlaceholder(failed).regions.chart).toContain("The draw didn’t load. Check your connection, then try again.");
    const html = renderPlaceholder({ ...failed, archived: new Set([ARCHIVED_INDEX]) }).regions.chart;
    expect(html).toContain("Live data is unreachable, and the archived copy doesn’t have this draw.");
    expect(html).toContain('data-action="retry"');
    // a draw the archive does list (the view is resolved) whose file didn't load is the plain failure
    expect(renderPlaceholder({ ...failed, year: 2026, archived: new Set([ARCHIVED_INDEX]) }).regions.chart)
      .toContain("The draw didn’t load. Check your connection, then try again.");
  });

  it("says which draw is loading", () => {
    const { regions } = renderPlaceholder({ ...initialState({}, "dark"), tour: "WTA" });
    expect(regions.chart).toContain("Loading the women’s draw<");
    expect(regions.chart).toContain('role="status"');
    expect(regions.list + regions.foot + regions.card).toBe("");
  });

  it("a failed load says what went wrong and what to do, aloud, with the button to do it", () => {
    const { regions } = renderPlaceholder({ ...initialState({}, "dark"), loadFailed: true });
    expect(regions.chart).toContain('<p role="alert">The draw didn’t load. Check your connection, then try again.</p>');
    expect(regions.chart).toContain('<button class="btn retry" data-action="retry">Try again</button>');
  });
});

describe("court time on the page", () => {
  const text = (html: string): string => html.replace(/<[^>]*>/g, "");
  it("the match card gets the draw's court time: through a played match, before one still to come", () => {
    const snap = makeSyntheticSnapshot({ tour: "ATP", drawSize: 16, seed: 3, completedRounds: 1 });
    const card = (matchId: string): string =>
      text(renderView({ ...stateFor(snap, "live"), selected: { matchId, nodeId: "" } }, snap, NOW, 700).regions.card);
    expect(card("0-0")).toMatch(/On court so far: \S+ [\dhm\u00a0]+ · \S+ [\dhm\u00a0]+/);
    expect(card("1-0")).toMatch(/On court before this match: \S+ [\dhm\u00a0]+ · \S+ [\dhm\u00a0]+/);
    expect(card("2-0")).not.toContain("On court"); // nobody is in it yet
  });
  it("one match at a time: the key, the list and the wheel's colours all follow the mode", () => {
    const snap = makeSyntheticSnapshot({ tour: "ATP", drawSize: 16, seed: 3 });
    const page = (timeMode: AppState["timeMode"]) => renderView({ ...stateFor(snap, "complete"), timeMode }, snap, NOW, 700).regions;
    const [total, match] = [page("total"), page("match")];
    expect(total.list).toContain("Hours on court so far");
    expect(total.list).toContain("Most time on court</h2>");
    expect(match.list).toContain("Length of each match");
    expect(match.list).toContain("Longest matches</h2>");
    expect(match.list).not.toContain("Most time on court");
    expect(match.chart).not.toBe(total.chart);
    // under another lens the mode changes nothing
    const seeds = (timeMode: AppState["timeMode"]) =>
      renderView({ ...stateFor(snap, "complete"), colorDim: "seed", timeMode }, snap, NOW, 700).regions;
    expect(seeds("match")).toEqual(seeds("total"));
  });
});
