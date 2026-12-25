// The header's draw picker on narrow screens, as an ARIA menu.
import type { AppState } from "./state";

export interface SlamMenu {
  /** Open the menu, or close it if it is open. Focus goes in with it, or back to its trigger. */
  toggle(): void;
  /** Close it and hand focus back to its trigger. */
  dismiss(): void;
  focusTrigger(): void;
}

export function createSlamMenu(
  { root, state, signal, drawHeader }: { root: HTMLElement; state: AppState; signal: AbortSignal; drawHeader: () => void },
): SlamMenu {
  const items = () =>
    [...root.querySelectorAll<HTMLElement>('.dd-pop [role^="menuitem"]:not([disabled])')];
  const focusTrigger = (): void => root.querySelector<HTMLElement>('[data-action="toggle-menu"]')?.focus();
  const show = (open: boolean): void => { state.slamMenuOpen = open; drawHeader(); };

  const dismiss = (): void => {
    if (!state.slamMenuOpen) return;
    show(false);
    focusTrigger();
  };

  // Outside-tap closes an open menu — and nothing else: the click that follows the press is swallowed, so
  // it can't also select the arc or button under it. The next press re-arms.
  let swallow = false;
  document.addEventListener("pointerdown", (e) => {
    swallow = state.slamMenuOpen && !(e.target as HTMLElement).closest(".dd");
    if (swallow) show(false);
  }, { signal });
  document.addEventListener("click", (e) => {
    if (swallow) { e.stopPropagation(); e.preventDefault(); }
    swallow = false;
  }, { capture: true, signal });

  // ARIA menu pattern: Arrow/Home/End rove between items; Tab closes the menu and returns focus to
  // its trigger so it isn't lost when the tree re-renders.
  window.addEventListener("keydown", (e) => {
    swallow = false; // the press that armed it never became a click
    if (!state.slamMenuOpen) return;
    if (e.key === "Tab") { e.preventDefault(); dismiss(); return; }
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const next = {
      Home: 0,
      End: all.length - 1,
      ArrowDown: (at + 1) % all.length,
      ArrowUp: (at - 1 + all.length) % all.length,
    }[e.key];
    if (next === undefined || !all.length) return;
    e.preventDefault();
    all[next]?.focus();
  }, { signal });

  return {
    toggle() {
      if (state.slamMenuOpen) dismiss();
      else { show(true); (root.querySelector<HTMLElement>('.dd-pop [aria-checked="true"]') ?? items()[0])?.focus(); }
    },
    dismiss,
    focusTrigger,
  };
}
