// Colours that must exist twice — arc fills are SVG attributes and can't read a custom property, and the
// pre-paint script runs before any module — are held together here rather than by "keep in sync" comments.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COUNTRY_HL, HEAT_STOPS, NEUTRAL, SEED_TIER_STOPS } from "./color";
import { CHROME, THEME_KEY } from "./theme";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const base = read("./styles/base.css"), wheel = read("./styles/wheel.css"), html = read("../index.html");

/** The custom properties one selector's block declares. */
function tokens(selector: string): Record<string, string> {
  const block = base.slice(base.indexOf(`${selector} {`)).split("}")[0];
  return Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v]));
}
const themes = { dark: tokens(":root"), light: tokens(':root[data-theme="light"]') };
const hexes = (css: string) => css.match(/#[0-9a-f]{6}/gi);

describe("colours shared by the stylesheets, the wheel and the page shell", () => {
  it.each(["dark", "light"] as const)("%s theme tokens match the wheel's fills and the browser chrome", (t) => {
    expect(themes[t]["--neutral"]).toBe(NEUTRAL[t]);
    expect(themes[t]["--country"]).toBe(COUNTRY_HL[t]);
    expect(themes[t]["--bg"]).toBe(CHROME[t]);
  });

  it("the legend shows the ramps the wheel is painted with", () => {
    const colours = (selector: string) => hexes(wheel.slice(wheel.indexOf(`${selector} {`)).split("}")[0]);
    expect(colours(".legend-grad")).toEqual(HEAT_STOPS);
    expect([1, 2, 3, 4].flatMap((band) => colours(`.legend-band.b${band}`))).toEqual([...SEED_TIER_STOPS]);
  });

  it("index.html's pre-paint script applies the same policy as theme.ts", () => {
    expect(html).toContain(`localStorage.getItem("${THEME_KEY}")`);
    expect(html).toContain(`t === "light" ? "${CHROME.light}" : "${CHROME.dark}"`);
    expect(html).toContain(`<meta name="theme-color" content="${CHROME.dark}" />`);
  });
});
