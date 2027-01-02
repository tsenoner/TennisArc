// What the whole-app tests need around createApp(): the browser pieces jsdom lacks, and one match the
// live overlay can join.

/** Install a fresh in-memory localStorage (Node's experimental global shadows jsdom's) and the two APIs
 *  jsdom doesn't have. Returns the storage's contents. */
export function installDomShims(): Map<string, string> {
  const store = new Map<string, string>();
  const ls: Storage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    clear: () => { store.clear(); },
    key: (i) => [...store.keys()][i] ?? null,
    get length() { return store.size; },
  };
  for (const target of [globalThis, window]) {
    Object.defineProperty(target, "localStorage", { value: ls, configurable: true, writable: true });
  }
  // The app only escapes values for use INSIDE a quoted attribute selector (`[data-occupant="…"]`), so
  // backslash-escaping any non-identifier char is enough here.
  globalThis.CSS ??= {} as typeof CSS;
  CSS.escape ??= (s) => s.replace(/[^a-zA-Z0-9_-]/g, (c) => `\\${c}`);
  // The touch-drag highlight hit-tests with this; null makes it fall back to the event's own target.
  document.elementFromPoint ??= () => null;
  return store;
}

/** Set document.hidden. The caller dispatches visibilitychange if its test needs the event. */
export const setHidden = (hidden: boolean): void => {
  Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
};

/** Flashscore's "Surname F." short-name shape, which the live overlay's name-join parses. */
const flashName = (full: string): string => { const t = full.split(" "); return `${t[t.length - 1]} ${t[0][0]}.`; };

/** The overlay join needs REAL names: the synthetic draw's "Player N" all fold to the one token
 *  "player", so no feed name can single one of them out. Tests rename one match's pair to these and serve
 *  JOIN_RECORD as the matching live record. */
export const JOIN_NAMES = ["Novak Djokovic", "Rafael Nadal"] as const;
export const JOIN_RECORD = {
  id: "fs1", stage: 2 as const,
  home: flashName(JOIN_NAMES[0]), away: flashName(JOIN_NAMES[1]),
  setsWon: [1, 0] as [number, number], sets: [[6, 4]] as Array<[number, number]>,
};
