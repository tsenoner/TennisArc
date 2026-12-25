import { describe, it, expect } from "vitest";
import { nextTheme, loadTheme, saveTheme, applyTheme } from "./theme";

function fakeStorage(initial: Record<string, string> = {}) {
  const m = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  };
}

describe("theme", () => {
  it("toggles between dark and light", () => {
    expect(nextTheme("dark")).toBe("light");
    expect(nextTheme("light")).toBe("dark");
  });

  it("defaults to dark (absent a system light preference) and round-trips through storage", () => {
    expect(loadTheme(fakeStorage())).toBe("dark");
    const s = fakeStorage();
    saveTheme("light", s);
    expect(loadTheme(s)).toBe("light");
  });

  it("first visit follows the system preference; a stored choice always wins", () => {
    expect(loadTheme(fakeStorage(), () => true)).toBe("light");
    expect(loadTheme(fakeStorage(), () => false)).toBe("dark");
    const dark = fakeStorage();
    saveTheme("dark", dark);
    expect(loadTheme(dark, () => true)).toBe("dark");
    const light = fakeStorage();
    saveTheme("light", light);
    expect(loadTheme(light, () => false)).toBe("light");
  });

  it("survives storage that throws (blocked cookies, a full quota): the choice just isn't kept", () => {
    const deny = () => { throw new DOMException("denied", "SecurityError"); };
    expect(loadTheme({ getItem: deny }, () => true)).toBe("light");
    expect(() => saveTheme("light", { setItem: deny })).not.toThrow();
    const had = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { get: deny, configurable: true });
    try {
      expect(loadTheme(undefined, () => false)).toBe("dark");
      expect(() => saveTheme("dark")).not.toThrow();
    } finally {
      if (had) Object.defineProperty(globalThis, "localStorage", had);
      else delete (globalThis as { localStorage?: unknown }).localStorage;
    }
  });

  it("applies the theme as a data attribute on the given element", () => {
    const el = { dataset: {} as Record<string, string> } as unknown as HTMLElement;
    applyTheme("light", el);
    expect(el.dataset.theme).toBe("light");
  });
});
