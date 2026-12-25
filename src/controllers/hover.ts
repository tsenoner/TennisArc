// What the pointer previews: the float card's subject and the lit path through the wheel. Runs on the
// 60–120Hz pointermove stream, so the steady state (same target as last time) must not allocate.
import type { Match } from "../model";
import { isUndecidedInPlay } from "../model";
import type { NationRow } from "../derive/standings";
import { cardIsIdle, renderFloatCard, type CardModel } from "../render/readout";

/** A player id ("" = nobody), or both contenders of an in-play match. Compared by identity. */
type PathTarget = string | readonly string[];

export interface Hover {
  /** Adopt freshly rendered markup (null while no draw is on screen) and re-light its pinned path. */
  attach(model: CardModel | null): void;
}

export function createHover(root: HTMLElement, signal: AbortSignal): Hover {
  let model: CardModel | null = null;

  // ---- the float card ----
  let shown: string | NationRow | null = null; // whom the card names…
  let shownIdle = false;                       // …and whether it is blanked (an idle flip must repaint too)
  const showCard = (playerId: string | null): void => {
    // A selected match hides the card (.has-match, CSS) — the strip already names both players. Skip
    // the churn on the invisible node; the lit path below still follows the pointer.
    if (!model || model.match) return;
    const subject = playerId ?? model.nation ?? model.defaultId;
    const idle = cardIsIdle(model, playerId);
    if (subject === shown && idle === shownIdle) return;
    const el = root.querySelector(".readout.ro-float");
    if (!el) return;
    shown = subject; shownIdle = idle;
    el.outerHTML = renderFloatCard(model, playerId);
  };

  // ---- the lit path ----
  let litNodes: Element[] = []; // so a move can clear them without re-querying
  let lit: PathTarget | null = null;
  const light = (target: PathTarget): void => {
    if (target === lit) return;
    lit = target;
    for (const n of litNodes) n.classList.remove("arc-hl", "q-hl");
    litNodes = [];
    const sunburst = root.querySelector(".sunburst");
    if (!sunburst) return;
    const ids = typeof target === "string" ? (target ? [target] : []) : target;
    // Each id comes from a data-occupant, read back DECODED (the browser undoes the escapeHtml applied
    // when the arc was written). CSS.escape escapes that decoded value for the selector, so the two
    // escapers act on different layers and need not match byte-for-byte.
    // The lit player's quarter-owner corner label keeps full opacity too (.q-hl): dim-mode fades all
    // four corners with the arcs, but on touch every arc tap pins — without this the lit player's own
    // corner would sit dimmed for most of an interactive session.
    if (ids.length) {
      litNodes = [...root.querySelectorAll(ids.map((id) =>
        `.sunburst path.arc[data-occupant="${CSS.escape(id)}"], .sunburst .q-owner[data-occupant="${CSS.escape(id)}"]`,
      ).join(", "))];
    }
    for (const n of litNodes) n.classList.add(n.classList.contains("q-owner") ? "q-hl" : "arc-hl");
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
    const contested = pinned && m && isUndecidedInPlay(m) && m.p1 && m.p2 && (m.p1 === pinned || m.p2 === pinned);
    pair = contested ? m : null;
    pin = contested ? [m.p1!, m.p2!] : pinned ?? "";
  };

  /** What a hover should light: the hovered player's own path — EXCEPT over the selected pair's own
   *  arcs (panel rows carry no data-match, so they can't false-positive), which keep both contenders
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
    // those, hit-test the node actually under the pointer by COORDINATES. (labels/flags/corners
    // are pointer-events:none, so it lands on the arc <path>; the float card is too.) The e.target
    // fallback covers a null return — point off-viewport, or a test env without elementFromPoint.
    const probe = e.pointerType === "mouse" ? null : document.elementFromPoint(e.clientX, e.clientY);
    const el = (probe ?? (e.target as Element | null))?.closest<HTMLElement>("[data-occupant]") ?? null;
    showCard(el?.dataset.occupant || null);
    light(hoverTarget(el));
  }, { signal });
  root.addEventListener("pointerleave", () => { showCard(null); light(pin); }, { capture: true, signal });

  // Sighted-keyboard focus indicator for the SVG-only quarter handles (WCAG 2.4.7): the
  // sr-only twin's own focus ring is clipped to 1px (invisible), so mirror focus onto the
  // matching corner label (.q-focus, CSS lights its hit-rect + text) by shared data-id. Both
  // events bubble; delegate on root so re-renders never need re-binding. Only the sr-only
  // twins are keyboard-reachable, so a stray match never adds .q-focus to a non-handle.
  const mirrorQuarterFocus = (e: Event): void => {
    const btn = (e.target as HTMLElement).closest?.<HTMLElement>(".q-owner-btn");
    if (!btn) return;
    root.querySelector(`.sunburst .q-owner[data-id="${CSS.escape(btn.dataset.id ?? "")}"]`)
      ?.classList.toggle("q-focus", e.type === "focusin");
  };
  root.addEventListener("focusin", mirrorQuarterFocus, { signal });
  root.addEventListener("focusout", mirrorQuarterFocus, { signal });

  return {
    attach(next) {
      model = next;
      litNodes = []; lit = null; // the swap detached the old nodes
      pin = ""; pair = null;
      if (!model) return;
      shown = model.nation ?? model.defaultId; shownIdle = cardIsIdle(model, null);
      resolvePin(model);
      light(pin);
      if (model.pinned)
        root.querySelector(`[data-hl-path][data-occupant="${CSS.escape(model.pinned)}"]`)?.classList.add("row-pinned");
    },
  };
}
