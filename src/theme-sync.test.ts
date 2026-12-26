// Colours that must exist twice — arc fills are SVG attributes and can't read a custom property, and the
// pre-paint script runs before any module — are held together here rather than by "keep in sync" comments.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COUNTRY_HL, INK, NEUTRAL, SEED_STEPS, TIME_STEPS } from "./color";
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

  it.each(["dark", "light"] as const)("%s theme tokens hold the ramps the wheel is painted with", (t) => {
    expect(TIME_STEPS[t].map((_, i) => themes[t][`--time-${i + 1}`])).toEqual([...TIME_STEPS[t]]);
    expect(SEED_STEPS[t].map((_, i) => themes[t][`--seed-${i + 1}`])).toEqual([...SEED_STEPS[t]]);
  });

  it("the key's swatches are those tokens, one per step, and never a colour of their own", () => {
    const rule = (selector: string) => wheel.slice(wheel.indexOf(`\n${selector} {`)).split("}")[0];
    TIME_STEPS.dark.forEach((_, i) => expect(rule(`.legend-step.t${i + 1}`)).toContain(`background: var(--time-${i + 1});`));
    SEED_STEPS.dark.forEach((_, i) => expect(rule(`.legend-step.s${i + 1}`)).toContain(`background: var(--seed-${i + 1});`));
    expect(rule(".legend-pending")).toContain("background: var(--neutral);");
    expect(hexes(wheel.slice(wheel.indexOf(".legend {")))).toBeNull();
  });

  it("the two inks color.ts chooses between are the wheel's text colours", () => {
    expect(themes.dark["--ink-light"]).toBe(INK.light);
    expect(themes.dark["--ink-dark"]).toBe(INK.dark);
    expect(themes.dark["--arc-text"]).toBe("var(--ink-light)");
    expect(themes.light["--arc-text"]).toBe("var(--ink-dark)");
  });

  it("ball yellow is one token, ringed dark, and never text on the light theme", () => {
    expect(themes.dark["--ball"]).toBe("#d7f23c");
    expect(themes.light["--ball"]).toBeUndefined();              // inherited: the same yellow in both themes
    expect(themes.dark["--ball-ring"]).toBe(INK.dark);
    expect(themes.dark["--live-text"]).toBe("var(--ball)");
    expect(themes.light["--live-text"]).toBe("var(--text)");
    // nothing but the two tokens may name the yellow, and no stylesheet may colour text with it outright
    const sheets = ["base", "card", "header", "help", "panels", "stage", "wheel"].map((f) => read(`./styles/${f}.css`));
    expect(sheets.join("\n").match(/#d7f23c/gi)).toHaveLength(1);
    for (const css of sheets) expect(css).not.toMatch(/[^-]color:\s*var\(--ball\)/);
  });

  it("no arc is faded at rest: only the lit path may lower an arc's opacity", () => {
    const labels = wheel.indexOf("write-once arc labels");
    const stateRules = labels < 0 ? wheel : wheel.slice(0, labels);
    const faded = [...stateRules.matchAll(/([^{}]+)\{([^}]*opacity:[^}]*)\}/g)]
      .map(([, selector]) => selector.replace(/\/\*[\s\S]*?\*\//g, "").trim())
      .filter((selector) => /\.arc\b(?!-)/.test(selector));
    expect(faded.length).toBeGreaterThan(0);
    for (const selector of faded) expect(selector, selector).toMatch(/arc-dim-mode|arc-hl/);
    expect(stateRules).not.toMatch(/infinite/);                   // and state is never an endless animation
  });

  it("index.html's pre-paint script applies the same policy as theme.ts", () => {
    expect(html).toContain(`localStorage.getItem("${THEME_KEY}")`);
    expect(html).toContain(`t === "light" ? "${CHROME.light}" : "${CHROME.dark}"`);
    expect(html).toContain(`<meta name="theme-color" content="${CHROME.dark}" />`);
  });
});
