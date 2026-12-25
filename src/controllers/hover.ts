// What the pointer previews: the tip naming an arc, and the lit path through the wheel. Runs on the
// 60–120Hz pointermove stream, so the steady state (same target as last time) only moves the tip.
import type { Match } from "../model";
import { isUndecidedInPlay } from "../model";
import { renderTip, type CardModel } from "../render/readout";

/** A player id ("" = nobody), or both contenders of an in-play match. Compared by identity. */
type PathTarget = string | readonly string[];

export interface Hover {
  /** Adopt a fresh draw (null while none is on screen) and re-light its pinned path. */
  attach(model: CardModel | null): void;
}

export function createHover(root: HTMLElement, signal: AbortSignal): Hover {
  let model: CardModel | null = null;

  // ---- the tip ---- (outside root, so no redraw can take it away mid-hover)
  const tip = document.createElement("div");
  tip.className = "tip";
  tip.hidden = true;
  tip.setAttribute("aria-hidden", "true"); // follows a pointer; the card says the same to everyone
  document.body.appendChild(tip);
  signal.addEventListener("abort", () => tip.remove());

  let tipArc: Element | null = null;
  let tipW = 0, tipH = 0;
  const hideTip = (): void => { tipArc = null; tip.hidden = true; };
  const showTip = (arc: HTMLElement | null, e: PointerEvent): void => {
    if (!model || !arc) { hideTip(); return; }
    if (arc !== tipArc) {
      tipArc = arc;
      tip.innerHTML = renderTip(model, arc.dataset.occupant || null, arc.dataset.match, arc.classList.contains("projected"));
      tip.hidden = !tip.innerHTML;
      tipW = tip.offsetWidth; tipH = tip.offsetHeight; // measured once per arc, not per move
    }
    // Beside a mouse; above a finger, which would otherwise cover it. Kept inside the viewport.
    const touch = e.pointerType !== "mouse";
    const gap = touch ? 44 : 14;
    const x = touch ? e.clientX - tipW / 2 : e.clientX + gap + tipW > innerWidth ? e.clientX - gap - tipW : e.clientX + gap;
    const y = touch ? e.clientY - gap - tipH : e.clientY + gap + tipH > innerHeight ? e.clientY - gap - tipH : e.clientY + gap;
    tip.style.transform = `translate(${Math.max(8, Math.min(x, innerWidth - tipW - 8))}px, ${Math.max(8, y)}px)`;
  };

  // ---- the lit path ----
  let litNodes: Element[] = []; // so a move can clear them without re-querying
  let lit: PathTarget | null = null;
  const light = (target: PathTarget): void => {
    if (target === lit) return;
    lit = target;
    for (const n of litNodes) n.classList.remove("arc-hl");
    litNodes = [];
    const sunburst = root.querySelector(".sunburst");
    if (!sunburst) return;
    const ids = typeof target === "string" ? (target ? [target] : []) : target;
    // Each id comes from a data-occupant, read back DECODED (the browser undoes the escapeHtml applied
    // when the arc was written). CSS.escape escapes that decoded value for the selector, so the two
    // escapers act on different layers and need not match byte-for-byte. The lit player's own corner
    // stays bright too: on touch every arc tap pins, so it would otherwise sit dimmed for good.
    if (ids.length) {
      litNodes = [...sunburst.querySelectorAll(ids.map((id) =>
        `path.arc[data-occupant="${CSS.escape(id)}"], .corner[data-occupant="${CSS.escape(id)}"]`).join(", "))];
    }
    for (const n of litNodes) n.classList.add("arc-hl");
    sunburst.classList.toggle("arc-dim-mode", litNodes.length > 0);
  };

  // ---- the pin ----
  // What stays lit when nothing is hovered. Normally the pinned player alone — but while the SELECTED
  // match is still being contested the pin sits on the arc's occupant, which is only the ELO-projected
  // favourite, so both contenders light together and `pair` names the match. A decided match keeps the
  // single path: the loser's run is over (hover still previews it).
  let pin: PathTarget = "";
  let pair: Match | null = null;
  const resolvePin = ({ pinned, match: m }: CardModel): void => {
    pair = m && isUndecidedInPlay(m) && m.p1 && m.p2 ? m : null;
    pin = pair ? [pair.p1!, pair.p2!] : pinned ?? "";
  };

  /** What a hover should light: the hovered player's own path — EXCEPT over the selected pair's own
   *  arcs (list rows carry no data-match, so they can't false-positive), which keep both contenders
   *  lit: the pointer sits on that exact arc right after the selecting tap, so previewing its occupant
   *  would instantly collapse the pair to the favourite alone. Off-target, the pin stays lit. */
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
    showTip(el?.matches("path.arc") ? el : null, e);
    light(hoverTarget(el));
  }, { signal });
  const leave = (): void => { hideTip(); light(pin); };
  root.addEventListener("pointerleave", leave, { capture: true, signal });
  root.addEventListener("pointercancel", leave, { signal });
  // A lifted finger is done looking; a mouse button coming up is not.
  root.addEventListener("pointerup", (e) => { if (e.pointerType !== "mouse") leave(); }, { signal });

  return {
    attach(next) {
      light("");           // the wheel may have survived this redraw: clear its marks before re-lighting
      lit = null;
      model = next;
      pin = ""; pair = null;
      if (tipArc && !tipArc.isConnected) hideTip();
      if (!model) return;
      resolvePin(model);
      light(pin);
    },
  };
}
