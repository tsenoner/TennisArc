// The page before a draw has arrived: the wheel's outline in the wheel's square, and a line saying what is loading.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { initialState } from "./controllers/state";
import { renderPlaceholder } from "./view";

const chart = (path: { tour?: "ATP" | "WTA" } = {}, loadFailed = false): string =>
  renderPlaceholder({ ...initialState(path, "dark"), loadFailed }).regions.chart;
const text = (html: string): string => html.replace(/<[^>]*>/g, "");

describe("the loading state", () => {
  it("names the draw as a fan would, as a status a screen reader announces", () => {
    expect(chart()).toMatch(/^<div class="loading" role="status">/);
    expect(text(chart())).toBe("Loading the men’s draw");
    expect(text(chart({ tour: "WTA" }))).toBe("Loading the women’s draw");
  });

  it("draws the wheel's outline: decorative rings that grow evenly out to the rim, and no svg of its own", () => {
    const rings = chart().match(/<div class="loading-rings" aria-hidden="true">(.*?)<\/div>/)!;
    const radii = [...rings[1].matchAll(/<i style="inset:([\d.]+)%"><\/i>/g)].map((m) => 50 - Number(m[1])); // % of the square
    expect(radii).toHaveLength(8); // the champion's disc and the seven rounds of a 128 draw
    for (const [i, r] of radii.entries()) expect(r).toBeCloseTo(radii[0] * (i + 1), 1);
    expect(radii[7]).toBeCloseTo(49.5, 1); // the wheel's rim: it all but fills its square
    expect(rings[1].replace(/<i style="inset:[\d.]+%"><\/i>/g, "")).toBe(""); // nothing else: nothing to read or tap
    expect(chart()).not.toContain("<svg"); // ".chart svg" always means the wheel
  });

  it("a failed load keeps its message and its way to retry, without the outline", () => {
    const failed = chart({}, true);
    expect(failed).toContain('data-action="retry"');
    expect(failed).not.toContain("loading-rings");
    expect(failed).not.toContain('role="status"');
  });

  it("only ever fades in, once, and not at all when motion is reduced", () => {
    const css = readFileSync(new URL("./styles/stage.css", import.meta.url), "utf8");
    const animated = [...css.matchAll(/animation:[^;]*;/g)].map((m) => m[0]);
    expect(animated).toEqual(["animation: loading-in .6s ease-out both;"]);
    const gate = css.indexOf("@media (prefers-reduced-motion: no-preference) {");
    expect(gate).toBeGreaterThan(-1);
    expect(css.slice(gate, css.indexOf("}\n}", gate))).toContain(animated[0]); // the only animation sits inside the gate
    expect(css).toContain("@keyframes loading-in { from { opacity: 0; } }");
  });
});
