// Everything the app fetches on its own clock: the manifest, the snapshot on screen, the live overlay.
import { fetchIndex, fetchSnapshot } from "../api";
import { fetchLive, joinLive, samePatch, type UnjoinedRecord } from "../live";
import { otherTour, type LiveRecord, type Snapshot } from "../model";
import { pickSlam, statusFor } from "../slams";
import { currentSnap, drawKey, isLiveView, type AppState, type DrawRef } from "./state";
import { whileVisible } from "./timers";

const SNAPSHOT_POLL_MS = 90_000;
const OVERLAY_POLL_MS = 15_000;
// Cap on how long a live view's first paint waits for the overlay before painting without it.
const LIVE_FIRST_PAINT_MS = 1200;

export interface DataLoop {
  /** Re-read the manifest (a failure keeps the old one). */
  refreshIndex(): Promise<void>;
  /** Start fetching the draw a URL names, before the manifest has vouched for it: the first load()
   *  adopts the request. A partial name is left for the manifest to complete. */
  prefetch(want: Partial<DrawRef>): void;
  /** Fetch one draw; resolves true when that produced a snapshot. Draws if it is the one on screen. */
  load(d: DrawRef): Promise<boolean>;
  /** Re-read the manifest and the snapshot on screen; resolves true when the snapshot arrived. */
  refresh(): Promise<boolean>;
  /** Re-read the live overlay for the view on screen. */
  loadLive(): Promise<void>;
  /** The first paint of a settled view, live overlay included when it arrives in time. */
  firstPaint(): Promise<void>;
  /** Fetch the other tour's same-or-default slam, so switching to it is instant. */
  warmOtherTour(): void;
  /** Refetch whatever went stale while the tab was hidden. */
  catchUp(): Promise<void>;
}

export function createDataLoop(
  { state, signal, draw }: { state: AppState; signal: AbortSignal; draw: () => void },
): DataLoop {
  let lastIndexMs = 0;
  let lastLoadMs = 0; // last snapshot fetch that actually RETURNED data for the view on screen

  // The live gate must not freeze at its mount-time answer: a tab left open across the manifest's
  // upcoming→live flip would never start polling, and a finished slam would poll forever. Every
  // refresh path re-reads the manifest through here.
  const refreshIndex = async (): Promise<void> => {
    const index = await fetchIndex();
    if (index) { state.index = index; lastIndexMs = Date.now(); }
  };

  // At most one request is held, and the first load() either adopts it or drops it, so an early answer
  // can never stand in for a later fetch.
  let early: { key: string; snap: Promise<Snapshot | null> } | undefined;
  const prefetch = ({ tour, year, slam }: Partial<DrawRef>): void => {
    if (tour && year && slam) early = { key: drawKey({ tour, year, slam }), snap: fetchSnapshot(tour, year, slam) };
  };
  const takeEarly = (key: string): Promise<Snapshot | null> | undefined => {
    const snap = early?.key === key ? early.snap : undefined;
    early = undefined;
    return snap;
  };

  // Single-flight per draw: coincident callers (poll tick, visibility refetch, the chip, Retry, view
  // switches) share one fetch, so two responses for the same view can never resolve out of order and
  // clobber newer data.
  const inflight = new Map<string, Promise<boolean>>();
  /** `deferDraw` suppresses only the SUCCESS redraw — the caller promises to draw itself. The failure
   *  path still draws its Retry state, which has nothing to wait for. Honoured only by the call that
   *  actually STARTS the fetch: a caller joining an in-flight load gets the starter's choice. */
  const load = (d: DrawRef, deferDraw = false): Promise<boolean> => {
    const key = drawKey(d);
    const pending = inflight.get(key);
    if (pending) return pending;
    const p = (async () => {
      const fresh = await (takeEarly(key) ?? fetchSnapshot(d.tour, d.year, d.slam));
      const onScreen = drawKey(state) === key;
      const prev = state.snapshots[key];
      if (!fresh) {
        // only a view with nothing to show degrades to the Retry state — a failed background
        // refresh of an already-rendered draw keeps the (stale) bracket on screen, and an
        // error already on screen must not be rebuilt by every failed poll tick
        if (onScreen && !prev && !state.loadFailed) { state.loadFailed = true; draw(); }
        return false;
      }
      // Never let an older payload replace newer data: api.ts falls back to the stale origin
      // seed on a transient outage, and raw CDN edges can disagree within their TTL — either
      // would flip live scores backwards for a tick.
      const regressed = prev != null && Date.parse(fresh.generatedAt) < Date.parse(prev.generatedAt);
      if (!regressed) state.snapshots[key] = fresh;
      if (state.refreshFailed === key) state.refreshFailed = undefined; // data arrived — the chip's failure note is stale
      if (onScreen) {
        lastLoadMs = Date.now();
        state.loadFailed = false;
        // redraw only when the data actually moved — polling must not wipe panel scroll /
        // in-flight interactions just to repaint identical bytes
        if (!deferDraw && (!prev || (!regressed && prev.generatedAt !== fresh.generatedAt))) draw();
      }
      return true;
    })().finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  };

  /** A feed match that is in play or over and found no match in the draw is a live score the card
   *  never gets (#185), so it is said out loud — the count and the names, once per change and not
   *  once per poll. A `no-pairing` miss is routine for a few minutes (the feed is ahead of a
   *  30-minute snapshot); an `unknown-player` or `ambiguous` one is a name the join cannot read. */
  const reported = new Map<string, string>();
  const reportUnjoined = (key: string, unjoined: UnjoinedRecord[]): void => {
    const sig = unjoined.map((u) => `${u.id}:${u.reason}`).sort().join(",");
    if (sig === (reported.get(key) ?? "")) return;
    reported.set(key, sig);
    if (!unjoined.length) return;
    const live = unjoined.filter((u) => u.stage === 2).length;
    console.warn(
      `[live] ${unjoined.length} feed match(es) found no match in the ${key} draw (${live} in play): ` +
        unjoined.map((u) => `${u.home} – ${u.away} [${u.reason}]`).join("; "),
    );
  };

  /** Join live records onto the draw they were fetched for. Returns whether the screen has to change:
   *  records that land after a view switch are dropped. */
  const storeOverlay = (key: string, records: LiveRecord[]): boolean => {
    const snap = state.snapshots[key];
    if (!snap || key !== drawKey(state)) return false;
    const { patch, unjoined } = joinLive(snap, records, Math.floor(Date.now() / 1000));
    reportUnjoined(key, unjoined);
    if (samePatch(state.livePatch[key] ?? {}, patch)) return false;
    state.livePatch[key] = patch;
    return true;
  };

  const loadLive = async (): Promise<void> => {
    if (!currentSnap(state)) return; // nothing to join against yet
    const key = drawKey(state);
    const records = await fetchLive(state.tour, state.slam);
    if (records && storeOverlay(key, records)) draw();
  };

  // Fetch the live overlay ALONGSIDE the snapshot and fold it into the FIRST paint. The two are
  // independent requests — fetchLive needs no snapshot, only the join does — but running them in
  // series made a reload paint SofaScore's PRE-STOPPAGE time for a whole extra round-trip before
  // the overlay corrected it to the resume slot: a visible flash on every reload during a rain
  // hold. Capped, so a slow or failing /api/live can never hold the bracket hostage — past the
  // cap the snapshot paints alone and the overlay joins as soon as it does arrive.
  const firstPaint = async (): Promise<void> => {
    if (!isLiveView(state)) { await load(state); return; }
    const key = drawKey(state);
    const live = fetchLive(state.tour, state.slam);
    // Armed HERE, beside the fetch it is capping, so it burns down DURING the snapshot round-trip:
    // the worst case is max(snapshot, cap), not snapshot + cap.
    let capTimer = 0;
    const cap = new Promise<null>((r) => { capTimer = window.setTimeout(() => r(null), LIVE_FIRST_PAINT_MS); });
    await load(state, true);
    const records = await Promise.race([live, cap]);
    clearTimeout(capTimer);
    if (records) storeOverlay(key, records);
    draw(); // the deferred snapshot paint, overlay included
    // Cap expired: keep the ORIGINAL request rather than firing a second one at the same endpoint.
    if (!records) void live.then((late) => { if (late && storeOverlay(key, late)) draw(); });
  };

  // Live polling: while the manifest says the viewed slam is in play, refetch on a fixed tick. An idle
  // tick costs one cheap fetch (load() draws only when generatedAt moves). It also re-reads the manifest
  // while the status could still flip (upcoming→live→complete), so the gate opens and closes on its
  // own; archival views never tick anything.
  whileVisible(SNAPSHOT_POLL_MS, signal, () => {
    const status = statusFor(state.index, state);
    if (status !== "live" && status !== "upcoming") return;
    void refreshIndex();
    if (status === "live") void load(state);
  });
  whileVisible(OVERLAY_POLL_MS, signal, () => { if (isLiveView(state)) void loadLive(); });

  return {
    refreshIndex, prefetch, load, loadLive, firstPaint,
    refresh: async () => (await Promise.all([refreshIndex(), load(state)]))[1],
    warmOtherTour() {
      const tour = otherTour(state.tour);
      const slam = state.index && pickSlam(state.index, tour, state.year, state.slam);
      if (slam) void load({ tour, ...slam });
    },
    async catchUp() {
      // Fresh scores, not just fresh labels — but don't hammer the CDN on quick tab flips: half a poll
      // interval since the last fetch that returned data. The manifest goes first, so the live gate
      // reflects a status flip that happened while the tab was away.
      if (Date.now() - lastIndexMs > SNAPSHOT_POLL_MS / 2) await refreshIndex();
      if (!isLiveView(state)) return;
      if (Date.now() - lastLoadMs > SNAPSHOT_POLL_MS / 2) void load(state);
      void loadLive();
    },
  };
}
