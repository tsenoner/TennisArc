export type Theme = "dark" | "light";

export const THEME_KEY = "tennisarc-theme";
/** The page background per theme, for browser chrome that can't read --bg. */
export const CHROME: Record<Theme, string> = { dark: "#0d1014", light: "#f6f4ef" };

type Getter = Pick<Storage, "getItem">;
type Setter = Pick<Storage, "setItem">;

export function nextTheme(t: Theme): Theme {
  return t === "dark" ? "light" : "dark";
}

// Non-browser environments (tests) and legacy engines have no matchMedia — treat as "no
// preference", which falls through to dark below.
// NOTE: index.html carries a tiny inline pre-paint mirror of this policy (same key, same precedence,
// same theme-color hexes) so the first frame is already themed; theme-sync.test.ts holds them together.
const systemPrefersLight = (): boolean =>
  typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: light)").matches;

// A browser that blocks storage throws on touching `localStorage` at all, not just on using it, so the
// global is only ever reached for inside the try.
export function loadTheme(
  storage?: Getter,
  prefersLight: () => boolean = systemPrefersLight,
): Theme {
  let stored: string | null = null;
  try { stored = (storage ?? localStorage).getItem(THEME_KEY); } catch { /* storage blocked: same as no stored choice */ }
  if (stored === "light" || stored === "dark") return stored; // an explicit choice always wins
  return prefersLight() ? "light" : "dark"; // first visit: follow the system, default dark
}

export function saveTheme(t: Theme, storage?: Setter): void {
  try { (storage ?? localStorage).setItem(THEME_KEY, t); } catch { /* blocked or full: the choice lasts until reload */ }
}

export function applyTheme(t: Theme, el: HTMLElement = document.documentElement): void {
  el.dataset.theme = t;
  // Browser/PWA chrome follows --bg (a static manifest theme_color can't track the toggle).
  el.ownerDocument
    ?.querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", CHROME[t]);
}
