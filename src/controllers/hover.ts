// What the pointer previews: the tip naming an arc, and the lit path through the wheel. Runs on the
// 60–120Hz pointermove stream, so the steady state (same target as last time) only moves the tip.
import type { Match } from "../model";
import { isInProgress, winnerId } from "../model";
import { renderTip, type CardModel } from "../render/readout";

/** A player id ("" = nobody), or the contenders of a match nobody has won yet. */
type PathTarget = string | readonly string[];
const idsOf = (t: PathTarget): readonly string[] => (typeof t === "string" ? (t ? [t] : []) : t);

export interface Hover {
  /** Adopt a fresh draw (null while none is on screen): outline its match and light what should be lit. */
  attach(model: CardModel | null): void;
}

export function createHover(root: HTMLElement, signal: AbortSignal): Hover {
  const sunburst = root.querySelector<HTMLElement>(".sunburst")!; // part of the fixed skeleton
  let model: CardModel | null = null;
  let under: HTMLElement | null = null; // whatever names a player under the pointer

  // ---- the tip ---- (outside root, so no redraw can take it away mid-hover)
  const tip = document.createElement("div");
  tip.className = "tip";
  tip.hidden = true;
  tip.setAttribute("aria-hidden", "true"); // follows a pointer; the card says the same to everyone
  document.body.appendChild(tip);
  signal.addEventListener("abort", () => tip.remove());

  let tipArc: HTMLElement | null = null;
  let tipW = 0, tipH = 0;
  const hideTip = (): void => { tipArc = null; tip.hidden = true; };
  const fillTip = (arc: HTMLElement): void => {
    tipArc = arc;
    tip.innerHTML = renderTip(model!, arc.dataset.id!);
    tip.hidden = !tip.innerHTML;
    tipW = tip.offsetWidth; tipH = tip.offsetHeight; // measured once per text, not per move
  };
  const showTip = (arc: HTMLElement | null, e: PointerEvent): void => {
    if (!model || !arc) { hideTip(); return; }
    if (arc !== tipArc) fillTip(arc);
    // Beside a mouse; above a finger, which would otherwise cover it. Kept inside the viewport.
    const touch = e.pointerType !== "mouse";
    const gap = touch ? 44 : 14;
    const x = touch ? e.clientX - tipW / 2 : e.clientX + gap + tipW > innerWidth ? e.clientX - gap - tipW : e.clientX + gap;
    const y = touch ? e.clientY - gap - tipH : e.clientY + gap + tipH > innerHeight ? e.clientY - gap - tipH : e.clientY + gap;
    tip.style.transform = `translate(${Math.max(8, Math.min(x, innerWidth - tipW - 8))}px, ${Math.max(8, y)}px)`;
  };

  // ---- the lit path ----
  let lit = "";
  let litNodes: Element[] = []; // so a move can clear them without re-querying
  const light = (target: PathTarget): void => {
    const ids = idsOf(target), key = ids.join();
    // Same path on the same wheel. A redraw may have replaced the wheel, and the marks went with it.
    if (key === lit && (!key || litNodes[0]?.isConnected)) return;
    lit = key;
    for (const n of litNodes) n.classList.remove("arc-hl");
    // Each id comes from a data-occupant, read back DECODED (the browser undoes the escapeHtml applied
    // when the arc was written). CSS.escape escapes that decoded value for the selector, so the two
    // escapers act on different layers and need not match byte-for-byte. The lit player's own corner
    // stays bright too: on touch every arc tap pins, so it would otherwise sit dimmed for good.
    litNodes = !ids.length ? [] : [...sunburst.querySelectorAll(ids.map((id) =>
      `path.arc[data-occupant="${CSS.escape(id)}"], .arc-label[data-occupant="${CSS.escape(id)}"], ` +
      `.corner[data-occupant="${CSS.escape(id)}"]`).join(", "))];
    for (const n of litNodes) n.classList.add("arc-hl");
    sunburst.classList.toggle("arc-dim-mode", litNodes.length > 0);
  };

  // ---- the pin ----
  // What stays lit when nothing is hovered. Normally the pinned player alone — but while the SELECTED
  // match is still being contested its arc's occupant is only the ELO-projected favourite, so both
  // contenders light together and `pair` names the match. So do those of a match still to be played,
  // opened from its arc (which pins nobody: app.ts): both, the one who is known so far, or nobody yet.
  // One opened from a player keeps that player's path, and in the Nations lens it lights nobody: two
  // paths would dim the nations the lens is there to show (an arc press pins nobody there).
  // A decided match keeps the single path: the loser's run is over (hover still previews it).
  let pin: PathTarget = "";
  let pair: Match | null = null;

  /** What a hover should light: the hovered player's own path — EXCEPT over the selected pair's own
   *  arcs (a list row has a data-match or a data-occupant, never both, so none can pass for one), which keep its contenders
   *  lit, however many are known: the pointer sits on that exact arc right after the selecting tap, so
   *  previewing its occupant would instantly bring back the favourite alone. Off-target, the pin stays lit. */
  const hoverTarget = (el: HTMLElement | null): PathTarget => {
    const occupant = el?.dataset.occupant;
    if (!el || !occupant) return pin;
    return pair && el.dataset.match === pair.id ? pin : occupant;
  };

  root.addEventListener("pointermove", (e) => {
    // Resolve the arc under the pointer. A mouse has no implicit pointer capture, so e.target is
    // already the node under the cursor — keep it (no per-move layout flush). Touch and PEN on a
    // touchscreen DO get implicit capture: the browser pins e.target to the pointerdown arc for
    // the whole drag, so the lit path would freeze there instead of following the finger. For
    // those, hit-test the node actually under the pointer by COORDINATES. (labels and flags are
    // pointer-events:none, so it lands on the arc <path>; the tip is too.) The e.target
    // fallback covers a null return — point off-viewport, or a test env without elementFromPoint.
    const probe = e.pointerType === "mouse" ? null : document.elementFromPoint(e.clientX, e.clientY);
    const el = (probe ?? (e.target as Element | null))?.closest<HTMLElement>("[data-occupant]") ?? null;
    under = el;
    showTip(el?.matches("path.arc") ? el : null, e);
    light(hoverTarget(el));
  }, { signal });
  const leave = (): void => { under = null; hideTip(); light(pin); };
  root.addEventListener("pointerleave", leave, { capture: true, signal });
  root.addEventListener("pointercancel", leave, { signal });
  // A lifted finger is done looking; a mouse button coming up is not.
  root.addEventListener("pointerup", (e) => { if (e.pointerType !== "mouse") leave(); }, { signal });

  return {
    attach(next) {
      model = next;
      // a score can change without the wheel changing: the open tip must follow it
      if (tipArc) { if (model && tipArc.isConnected) fillTip(tipArc); else hideTip(); }
      if (under && !under.isConnected) under = null;
      const m = next?.match;
      const theirs = m && winnerId(m) === null &&
        (isInProgress(m.status) ? !!(m.p1 && m.p2) : !next.pinned && next.lens !== "country");
      pair = theirs ? m : null;
      pin = pair ? [pair.p1, pair.p2].filter((id) => id !== null) : next?.pinned ?? "";
      light(hoverTarget(under)); // a score arriving mid-hover leaves the hovered path lit
      const sides = (next?.outline ?? []).map((id) =>
        sunburst.querySelector(`path.arc[data-id="${CSS.escape(id)}"]`)?.getAttribute("d") ?? "");
      sunburst.querySelector(".arc-sel")?.setAttribute("d", sides.join(""));
    },
  };
}
