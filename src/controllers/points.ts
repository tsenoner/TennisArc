// Point-by-point: while a LIVE match is selected, poll its current game and write the values into its
// card IN PLACE — never draw(): a point tick must not wipe panel scroll/focus or rebuild the wheel.
import { fetchPbp } from "../live";
import { bestOfSets, tierOf, type CurrentGame, type Match } from "../model";
import { bestOfForTour, CHIP_LABEL, deriveContext, pointState } from "../points";
import { NO_POINTS } from "../render/match";
import { currentSnap, isLiveView, shownMatch, type AppState } from "./state";
import { whileVisible } from "./timers";

const POLL_MS = 8_000;
// Beyond this a shown value is stale (a permanently failing /api/pbp must not freeze minutes-old
// points under a live badge) — placeholders are more honest than old points.
const MAX_AGE_MS = 30_000;

/** A live match the Flashscore overlay has joined, so its point feed can be polled. */
type JoinedMatch = Match & Required<Pick<Match, "flash">>;

export interface PointTicker {
  tick(): Promise<void>;
  /** Bring the card's points up to date: after a redraw, or once they have grown too old to show. */
  apply(): void;
}

export function createPointTicker(
  { root, state, signal, onGameEnd }: { root: HTMLElement; state: AppState; signal: AbortSignal; onGameEnd: () => void },
): PointTicker {
  let last: { flashId: string; game: CurrentGame; at: number } | null = null;
  let requests = 0; // stamps each tick — only the most recently started one may write

  /** The selected match with its live patch merged — undefined unless it is live, undecided and joined. */
  const target = (): JoinedMatch | undefined => {
    const m = state.selected && isLiveView(state) ? shownMatch(state, state.selected.matchId) : undefined;
    return m?.status === "live" && !m.winner && m.flash ? (m as JoinedMatch) : undefined;
  };

  /** The format of the draw on screen: the sets a match runs to, and the points of a deciding-set tiebreak
   *  (ten at a Grand Slam, seven at every other event). The tour's slam format until the draw has loaded. */
  const format = (): { bestOf: 3 | 5; finalSetTiebreak: 7 | 10 } => {
    const snap = currentSnap(state);
    return snap ? { bestOf: bestOfSets(snap), finalSetTiebreak: tierOf(snap.tournament) === "slam" ? 10 : 7 }
      : { bestOf: bestOfForTour(state.tour), finalSetTiebreak: 10 };
  };

  /** Write the current game into the card: the last known one while it is fresh, else the placeholders. */
  const apply = (m = target()): void => {
    const card = root.querySelector<HTMLElement>(".match-card");
    if (!card || !m) return;
    const known = last?.flashId === m.flash.id && Date.now() - last.at <= MAX_AGE_MS ? last.game : null;
    const pts = !known ? { p1: NO_POINTS, p2: NO_POINTS }
      : m.flash.homeIsP1 ? { p1: known.home, p2: known.away } : { p1: known.away, p2: known.home };
    const point = known &&
      pointState({ pts, serving: m.serving, ...deriveContext(m.score), ...format() });
    for (const side of ["p1", "p2"] as const) {
      const el = card.querySelector(`.mc-pts[data-side="${side}"]`);
      if (el) el.textContent = pts[side];
      const chip = card.querySelector<HTMLElement>(`.mc-chip[data-side="${side}"]`);
      if (!chip) continue;
      const mine = point?.side === side ? point : null;
      chip.hidden = !mine;
      chip.textContent = mine ? CHIP_LABEL[mine.chip] : "";
    }
  };

  const tick = async (): Promise<void> => {
    const flashId = target()?.flash.id;
    if (!flashId) return;
    const request = ++requests;
    const game = await fetchPbp(flashId);
    if (request !== requests) return;          // superseded
    if (!game) { apply(); return; }            // failed: the last values stay until they are too old
    const m = target();
    if (m?.flash.id !== flashId) return;       // selection changed mid-fetch
    // A points RESET (non-zero pair → 0-0 on the same match) marks a game boundary. The games
    // score rides the slower /api/live path (15s tick + 10s edge cache), so kick it now —
    // otherwise the card pairs the OLD games with the NEW game's 0-0 for up to ~25s
    // ("2-4 0·0" while the court says 2-5). Fires once per boundary by construction: the next
    // tick's previous pair is already 0-0.
    const love = (g: CurrentGame) => g.home === "0" && g.away === "0";
    const gameEnded = last?.flashId === flashId && !love(last.game) && love(game);
    last = { flashId, game, at: Date.now() };
    apply(m);
    if (gameEnded) onGameEnd();
  };

  whileVisible(POLL_MS, signal, () => void tick());
  return { tick, apply: () => apply() };
}
