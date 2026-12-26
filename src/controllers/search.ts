// Find a player. Like Help it lives in a host of its own OUTSIDE the app root, so a redraw (a live score
// landing mid-word) can't wipe what is being typed. Inside it is a combobox: focus stays in the field, and
// the arrow keys walk the suggestions under it.
import { findPlayers, NOTHING, optionId, renderOptions, renderSearch, searchStatus, type Found } from "../render/search";
import { shownSnap, type AppState } from "./state";

export interface Search {
  /** Open the search with an empty field and put the caret in it. */
  open(): void;
}

export function createSearch(
  { root, state, signal, drawHeader, show }:
    { root: HTMLElement; state: AppState; signal: AbortSignal; drawHeader: () => void; show: (playerId: string) => void },
): Search {
  const host = document.createElement("div"); // in the page only while the search is open

  let isOpen = false;
  let opener: HTMLElement | null = null; // what had focus when it opened
  let found: Found = NOTHING;
  let active = -1;                       // the suggestion Enter picks; -1 when there is none
  const field = () => host.querySelector<HTMLInputElement>(".find-input")!;
  const list = () => host.querySelector<HTMLElement>(".find-list")!;

  // A phone's keyboard takes half the screen, and so does a short window.
  const limit = (): number =>
    typeof matchMedia === "function" && matchMedia("(pointer: coarse), (max-height: 600px)").matches ? 6 : 8;

  /** Make one suggestion the one Enter picks, and tell the field which. */
  function activate(i: number): void {
    active = i;
    [...list().children].forEach((li, n) => li.setAttribute("aria-selected", String(n === i)));
    const li = list().children[i];
    if (li) field().setAttribute("aria-activedescendant", li.id);
    else field().removeAttribute("aria-activedescendant");
    li?.scrollIntoView?.({ block: "nearest" });
  }

  /** Suggest for what the field holds now, against the draw on screen now. */
  function suggest(): void {
    const snap = shownSnap(state);
    const typed = field().value;
    found = snap ? findPlayers(snap, typed, limit()) : NOTHING;
    const some = found.hits.length > 0;
    list().innerHTML = snap ? renderOptions(found.hits, snap.rounds.length, 0) : "";
    list().hidden = !some;
    field().setAttribute("aria-expanded", String(some));
    host.querySelector(".find-status")!.textContent = snap ? searchStatus(typed, found) : "The draw hasn’t loaded yet";
    activate(some ? 0 : -1);
  }

  function open(): void {
    if (isOpen) return;
    // over the draw picker? put that away first, as Help does
    if (state.slamMenuOpen) { state.slamMenuOpen = false; drawHeader(); }
    const held = document.activeElement;
    opener = held instanceof HTMLElement && root.contains(held) ? held : null;
    isOpen = true;
    // The page behind can't be focused, pressed or read while the search is up; a press on it only closes.
    root.setAttribute("inert", "");
    host.innerHTML = renderSearch();
    document.body.appendChild(host);
    suggest();
    field().focus();
  }

  function close(): void {
    if (!isOpen) return;
    isOpen = false;
    found = NOTHING;
    root.removeAttribute("inert");
    host.remove();
    host.replaceChildren();
    // Back to what opened it. A redraw may have replaced that; the header's button is always there.
    const back = opener?.isConnected ? opener : root.querySelector<HTMLElement>('[data-action="find-player"]');
    opener = null;
    back?.focus({ preventScroll: true });
  }

  function pick(i: number): void {
    const hit = found.hits[i];
    if (!hit) return;
    close();
    show(hit.id);
  }

  signal.addEventListener("abort", close);

  host.addEventListener("input", suggest, { signal });

  host.addEventListener("keydown", (e) => {
    if (!isOpen || e.isComposing) return;
    const count = found.hits.length;
    if (e.key === "Tab") {
      // the dialog's two stops: the field and its ✕
      e.preventDefault();
      (document.activeElement === field() ? host.querySelector<HTMLElement>(".find-close")! : field()).focus();
    } else if (e.target !== field()) {
      return;
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); // the caret stays where it is
      if (count) activate((active + (e.key === "ArrowDown" ? 1 : count - 1)) % count); // round and round
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(active);
    }
  }, { signal });

  host.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    const option = target.closest<HTMLElement>('[role="option"]');
    if (option) pick([...list().children].indexOf(option));
    else if (target.closest('[data-find="close"]')) close(); // the ✕, or anywhere outside
  }, { signal });
  // A press anywhere on the search but in the field (a suggestion, the ✕, the line under them) must not take
  // focus, and a phone's keyboard, from the field: its click still lands.
  host.addEventListener("mousedown", (e) => {
    if (!(e.target as HTMLElement).closest(".find-input")) e.preventDefault();
  }, { signal });
  // One highlight, not two: the suggestion under a mouse is the active one.
  host.addEventListener("pointermove", (e) => {
    const option = e.pointerType === "mouse" ? (e.target as HTMLElement).closest<HTMLElement>('[role="option"]') : null;
    if (option && option.id !== optionId(active)) activate([...list().children].indexOf(option));
  }, { signal });

  // Before anything else sees the key (capture): Escape is the search's while it is open, wherever focus sits,
  // and stops here, or the app's own Escape would go on to put the card away as well. Closed, "/" opens it
  // from anywhere but a text field, and never over Help.
  window.addEventListener("keydown", (e) => {
    if (isOpen) {
      if (e.key === "Escape" && !e.isComposing) { e.preventDefault(); e.stopPropagation(); close(); }
      return;
    }
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || state.helpOpen) return;
    if ((e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable]")) return;
    e.preventDefault(); // or the "/" lands in the field it opens
    open();
  }, { capture: true, signal });

  // Back or Forward may bring another draw, and these suggestions are of the one that was on screen.
  window.addEventListener("popstate", close, { signal });

  return { open };
}
