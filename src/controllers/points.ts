// Point-by-point: while a LIVE match is selected, poll its current game and write the values into the
// strip IN PLACE — never draw(): a point tick must not wipe panel scroll/focus or rebuild the wheel.
import { fetchPbp } from "../live";
import type { CurrentGame, Match } from "../model";
import { bestOfForTour, CHIP_LABEL, deriveContext, pointState } from "../points";
import { currentSnap, drawKey, isLiveView, type AppState } from "./state";
import { whileVisible } from "./timers";

const POLL_MS = 8_000;
// Beyond this a shown value is stale (a permanently failing /api/pbp must not freeze minutes-old
// points under a live badge) — placeholders are more honest than old points.
const MAX_AGE_MS = 30_000;

/** A live match the Flashscore overlay has joined, so its point feed can be polled. */
type JoinedMatch = Match & Required<Pick<Match, "flash">>;

export interface PointTicker {
  tick(): Promise<void>;
  /** Re-write the last known values into a freshly rendered strip, so a redraw doesn't blank them. */
  apply(): void;
}

export function createPointTicker(
  { root, state, signal, onGameEnd }: { root: HTMLElement; state: AppState; signal: AbortSignal; onGameEnd: () => void },
): PointTicker {
  let last: { flashId: string; game: CurrentGame; at: number } | null = null;
  let requests = 0; // stamps each tick — only the most recently started one may write

  /** The selected match with its live patch merged — undefined unless it is live and joined. */
  const target = (): JoinedMatch | undefined => {
    const id = state.selectedMatchId;
    const raw = id && isLiveView(state) ? currentSnap(state)?.matches[id] : undefined;
    if (!raw) return undefined;
    const m = { ...raw, ...state.livePatch[drawKey(state)]?.[raw.id] };
    return m.status === "live" && m.flash ? (m as JoinedMatch) : undefined;
  };

  const apply = (m = target()): void => {
    if (!last || m?.flash.id !== last.flashId || Date.now() - last.at > MAX_AGE_MS) return;
    const slot = root.querySelector<HTMLElement>(".ms-game");
    if (!slot) return;
    const { home, away } = last.game;
    const pts = m.flash.homeIsP1 ? { p1: home, p2: away } : { p1: away, p2: home };
    const { tb, chip, chipFor } =
      pointState({ pts, serving: m.serving, ...deriveContext(m.score), bestOf: bestOfForTour(state.tour) });
    for (const side of ["p1", "p2"] as const) {
      const el = slot.querySelector(`.ms-pts[data-side="${side}"]`);
      if (el) el.textContent = pts[side];
    }
    const chipEl = slot.querySelector<HTMLElement>(".ms-chip");
    if (chipEl) {
      chipEl.hidden = chip == null;
      chipEl.textContent = chip ?? "";
      if (chip != null) { // pointState always pairs chip with chipFor
        chipEl.dataset.for = chipFor!;
        chipEl.setAttribute("aria-label", CHIP_LABEL[chip]);
      } else {
        delete chipEl.dataset.for;
        chipEl.removeAttribute("aria-label");
      }
    }
    // The server rotates every two points in a tiebreak — faster than the overlay reports it — so
    // hide the dot. Scoped to the strip: the serve dots live in .ms-mu beside .ms-game.
    for (const dot of slot.closest(".match-strip")?.querySelectorAll<HTMLElement>(".ms-serve") ?? [])
      dot.hidden = tb;
  };

  const tick = async (): Promise<void> => {
    const flashId = target()?.flash.id;
    if (!flashId) return;
    const request = ++requests;
    const game = await fetchPbp(flashId);
    if (!game || request !== requests) return; // failed: keep the last shown values — or superseded
    const m = target();
    if (m?.flash.id !== flashId) return;       // selection changed mid-fetch
    // A points RESET (non-zero pair → 0-0 on the same match) marks a game boundary. The games
    // score rides the slower /api/live path (15s tick + 10s edge cache), so kick it now —
    // otherwise the strip pairs the OLD games with the NEW game's 0-0 for up to ~25s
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
