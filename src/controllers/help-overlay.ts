// The Help modal. A TRUE global overlay, so it lives in its own host node OUTSIDE the app root. Two
// consequences fall out of that: (1) a background redraw (an in-flight load resolving, a popstate)
// rebuilds root but never touches the modal, so its scroll position, expanded accordion sections, and
// keyboard focus all survive; (2) it is fully decoupled from draw()'s snapshot-gated branches, so the
// "?" trigger works the same whether or not a draw has loaded.
import type { AppState } from "./state";

export interface HelpOverlay { set(open: boolean): void; }

export function createHelpOverlay(
  { root, state, signal, drawHeader }:
    { root: HTMLElement; state: AppState; signal: AbortSignal; drawHeader: () => void },
): HelpOverlay {
  const host = document.createElement("div");
  document.body.appendChild(host);
  signal.addEventListener("abort", () => { root.removeAttribute("inert"); host.remove(); });

  // The help module (and its markdown dependency) is code-split — imported only on first open,
  // keeping it off the cold-start critical path for the users who never open Help.
  let module: Promise<typeof import("../help")> | undefined;
  const trigger = () => root.querySelector<HTMLElement>('.ctrl.help[data-action="toggle-help"]');

  const set = (open: boolean): void => {
    state.helpOpen = open;
    // Opening over a top-bar dropdown? Dismiss it first. Otherwise the .dd-pop stays rendered behind
    // the about-to-be-inert background, and its keydown handler stays armed — a stray Tab could then
    // jump focus onto the (inert) trigger and need a 2nd Escape.
    if (open && state.slamMenuOpen) { state.slamMenuOpen = false; drawHeader(); }
    // The background is genuinely inert while the dialog is up: it can't be focused, clicked, or
    // Tab-reached, and assistive tech skips it — so aria-modal is enforced, not merely asserted.
    root.toggleAttribute("inert", open);
    trigger()?.setAttribute("aria-expanded", String(open)); // keep the trigger's state cue honest, no redraw
    if (!open) {
      host.replaceChildren();
      trigger()?.focus();          // return focus to the trigger — never strand it on <body>
      return;
    }
    void (module ??= import("../help")).then(({ renderHelp }) => {
      // Bail if: disposed / closed again before the chunk arrived, or already shown — a rapid
      // open·close·open during the first load queues several .then callbacks on the one memoised
      // promise; the firstChild check keeps the render idempotent (close empties the host).
      if (signal.aborted || !state.helpOpen || host.firstChild) return;
      host.innerHTML = renderHelp();
      host.querySelector<HTMLElement>(".help-sheet")?.focus();
    }).catch(() => {
      // The chunk never came (offline, or a deploy replaced it under an open tab): give the page back,
      // and let the next tap try again.
      module = undefined;
      if (state.helpOpen && !signal.aborted) set(false);
    });
  };

  // The scrim and the ✕ both dismiss; they live in the host, so root's click delegation never sees
  // them — close from here.
  host.addEventListener("click", (e) => {
    if ((e.target as HTMLElement).closest?.('[data-action="toggle-help"]')) set(false);
  }, { signal });

  // Trap Tab inside the open dialog — belt-and-suspenders with the inert background above
  // (covers any engine that doesn't fully honour `inert`). The real tab stops are the ✕, every
  // accordion <summary>, and links in an OPEN section — a collapsed <details> keeps its links in
  // the DOM but OUT of the tab order, so they must be excluded or the wrap mis-targets a hidden
  // link. Re-queried each press so expanding a section is reflected immediately.
  host.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const stops = [...host.querySelectorAll<HTMLElement>('button:not([disabled]), summary, a[href]')]
      .filter((el) => { const d = el.closest("details"); return !d || d.open || el.tagName === "SUMMARY"; });
    if (!stops.length) return;
    const first = stops[0], last = stops[stops.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === host.querySelector(".help-sheet"))) {
      e.preventDefault(); last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault(); first.focus();
    }
  }, { signal });

  return { set };
}
