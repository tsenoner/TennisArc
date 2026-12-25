// The top bar's dropdowns on narrow screens (slam and lens), as ARIA menus.
import type { AppState, Menu } from "./state";

export interface Menus {
  /** Open `menu`, or close it if it is the open one. Focus goes in with it, or back to its trigger. */
  toggle(menu: Menu): void;
  /** Close whatever is open and hand focus back to its trigger. */
  dismiss(): void;
  focusTrigger(menu: Menu): void;
}

export function createMenus(
  { root, state, signal, draw, drawHeader }:
    { root: HTMLElement; state: AppState; signal: AbortSignal; draw: () => void; drawHeader: () => void },
): Menus {
  const items = () =>
    [...root.querySelectorAll<HTMLElement>('.dd-pop [role^="menuitem"]:not([disabled])')];
  const focusTrigger = (menu: Menu): void =>
    root.querySelector<HTMLElement>(`.dd [data-action="toggle-menu"][data-menu="${menu}"]`)?.focus();
  const show = (menu: Menu | undefined): void => { state.openMenu = menu; drawHeader(); };

  const dismiss = (): void => {
    const menu = state.openMenu;
    if (!menu) return;
    show(undefined);
    focusTrigger(menu);
  };

  // Outside-tap closes an open dropdown — and nothing else: the full redraw detaches whatever was
  // pressed, so the click that follows can't also select the arc or button under it.
  document.addEventListener("pointerdown", (e) => {
    if (!state.openMenu || (e.target as HTMLElement).closest(".dd")) return;
    state.openMenu = undefined;
    draw();
  }, { signal });

  // ARIA menu pattern: Arrow/Home/End rove between items; Tab closes the menu and returns focus to
  // its trigger so it isn't lost when the tree re-renders.
  window.addEventListener("keydown", (e) => {
    if (!state.openMenu) return;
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
    toggle(menu) {
      if (state.openMenu === menu) dismiss();
      else { show(menu); items()[0]?.focus(); }
    },
    dismiss,
    focusTrigger,
  };
}
