// The layout is all in the stylesheets, so what can be pinned here is what two of them must agree on, and
// the few numbers the wheel's size hangs on. How it looks is checked in a browser (see the PR).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (name: string) => readFileSync(new URL(`./${name}.css`, import.meta.url), "utf8");
const stage = read("stage"), header = read("header"), base = read("base");
/** The conditions of every @media rule in a stylesheet, one per comma-separated alternative. */
const conditions = (css: string) => [...css.matchAll(/@media ([^{]+)\{/g)].flatMap((m) => m[1].split(",").map((c) => c.trim()));

/** A phone held sideways: the header leaves the top row for the side column. */
const SIDEWAYS = "(orientation: landscape) and (min-width: 640px) and (min-height: 300px) and (max-height: 500px)";

describe("one layout for every screen", () => {
  it("moves the header beside the wheel and stacks its rows under one condition", () => {
    expect(conditions(stage).filter((c) => c === SIDEWAYS)).toHaveLength(1);
    // header.css: the two rows (the draw's title is one control at every width, so nothing folds)
    expect(conditions(header).filter((c) => c === SIDEWAYS)).toHaveLength(1);
  });

  it("stacks on exactly the screens that are not side by side, with no width or height left to neither", () => {
    expect(stage).toContain("@media (orientation: portrait), (max-width: 639.98px), (max-height: 299.98px) {");
    expect(SIDEWAYS).toContain("(orientation: landscape) and (min-width: 640px) and (min-height: 300px)");
  });

  it("locks the page everywhere but in a window too small for the wheel, and keeps the wheel 280px there", () => {
    expect(base).toMatch(/html, body \{[^}]*height: 100%; overflow: hidden;/);
    const unlock = stage.slice(stage.indexOf("too small to lock"));
    expect(unlock).toMatch(/html, body \{ height: auto; overflow: visible; \}/);
    expect(stage).toContain("max(60dvh, 280px)");
  });

  it("gives the side column what the wheel cannot use, between 300 and 440px", () => {
    expect(stage).toMatch(/--side: clamp\(300px, calc\(100vw - var\(--wheel\)[^;]*\), 440px\);/);
    expect(stage).toContain("grid-template-columns: minmax(0, var(--wheel)) var(--side);");
  });

  it("sizes every header control by the touch target, with no narrower exception", () => {
    expect(header).not.toMatch(/\.tools \.icon-btn\s*\{[^}]*width/);
    expect(header).toContain(".tour-seg .ctrl { min-width: var(--tap); }");
    expect(header).toMatch(/\.brand \{ grid-area: brand; min-width: var\(--tap\);/);
  });
});
