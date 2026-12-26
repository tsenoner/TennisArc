import { describe, it, expect } from "vitest";
import { makeSyntheticSnapshot } from "./fixtures/synthetic";
import { buildSunburst } from "./derive/bracket";
import { isTick, layout, ringEdges, TAU } from "./layout";

describe("layout", () => {
  it("produces one arc per tree node within the radius", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    const arcs = layout(buildSunburst(s), 100);
    // 8-draw nodes: 1 + 2 + 4 + 8 = 15
    expect(arcs).toHaveLength(15);
    for (const a of arcs) {
      expect(a.x0).toBeGreaterThanOrEqual(0);
      expect(a.x1).toBeLessThanOrEqual(2 * Math.PI + 1e-9);
      expect(a.y1).toBeLessThanOrEqual(100 + 1e-9);
      expect(a.x1).toBeGreaterThanOrEqual(a.x0);
    }
  });

  it("fills the circle but for an opening at 12 o'clock, where the rounds are named", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    const arcs = layout(buildSunburst(s), 100);
    const maxDepth = Math.max(...arcs.map((a) => a.depth));
    const leaves = arcs.filter((a) => a.depth === maxDepth).sort((a, b) => a.x0 - b.x0);
    const gap = leaves[0].x0;
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThanOrEqual(0.12);
    expect(TAU - leaves[leaves.length - 1].x1).toBeCloseTo(gap, 9);   // the same either side
    for (let i = 1; i < leaves.length; i++) expect(leaves[i].x0).toBeCloseTo(leaves[i - 1].x1, 9); // and none between
    expect(leaves[4].x0).toBeCloseTo(Math.PI, 9);                       // the halves still meet at 6 o'clock
  });

  it("focus rescales the focused subtree to fill the circle", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    const root = buildSunburst(s);
    const focusNode = root.children[0]; // a finalist subtree
    expect(focusNode).toBeDefined();
    const arcs = layout(root, 100, focusNode.id);
    const focused = arcs.find((a) => a.id === focusNode.id)!;
    expect(focused.x0).toBeCloseTo(0, 5);
    expect(focused.x1).toBeCloseTo(2 * Math.PI, 5);
  });

  it("focus rescales the focused subtree to fill the full radius", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 32, seed: 1 });
    const root = buildSunburst(s);
    // exercise both a half (r.0) and a quarter (r.0.0) focus
    for (const focus of [root.children[0], root.children[0].children[0]]) {
      expect(focus).toBeDefined();
      const arcs = layout(root, 342, focus.id);
      const focused = arcs.find((a) => a.id === focus.id)!;
      expect(focused.y0).toBeCloseTo(0, 6);
      // the deepest descendants reach the full radius, not 1 - fy0/radius of it…
      expect(Math.max(...arcs.map((a) => a.y1))).toBeCloseTo(342, 6);
      // …and NEVER overshoot it — float error in ky must not leak past the rim (strict bound)
      for (const a of arcs) expect(a.y1).toBeLessThanOrEqual(342);
      // each ring is one band: all its arcs share an inner and an outer edge
      const bands = new Map<number, Set<string>>();
      for (const a of arcs) (bands.get(a.depth) ?? bands.set(a.depth, new Set()).get(a.depth)!).add(`${a.y0.toFixed(6)} ${a.y1.toFixed(6)}`);
      for (const [depth, edges] of bands) expect(edges.size, `ring ${depth}`).toBe(1);
      // …and the rescale really PRUNES the rest of the draw: every surviving arc is the focused
      // node itself or a descendant of it — ancestors (clamped to y0=0) and sibling subtrees
      // (clamped outside [0,τ]) are dropped by the filter, never merely hidden.
      for (const a of arcs) expect(a.id === focus.id || a.id.startsWith(`${focus.id}.`)).toBe(true);
      expect(arcs.some((a) => a.id === focus.id)).toBe(true);                // the hub survives…
      expect(arcs.some((a) => a.id.startsWith(`${focus.id}.`))).toBe(true);  // …with its descendants
    }
  });

  it("unfocused layout is unchanged by the rescale (ky = 1 when fy0 = 0)", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    const root = buildSunburst(s);
    const plain = layout(root, 100);
    // 8-draw → 4 depth bands of 25 each; the rescale must not perturb them
    for (const a of plain) {
      expect(a.y0).toBeCloseTo(a.depth * 25, 6);
      expect(a.y1).toBeCloseTo((a.depth + 1) * 25, 6);
    }
    // focusing the root (fy0 = 0) is identical to no focus at all
    const rootFocused = layout(root, 100, root.id);
    expect(rootFocused).toEqual(plain);
  });

  it("degenerate: zero radius with focus yields no arcs and no non-finite values", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    const root = buildSunburst(s);
    const arcs = layout(root, 0, root.children[0].id);
    expect(arcs).toEqual([]);
  });

  it("degenerate: fy0 within epsilon of the radius is guarded (ky=1) and collapses cleanly", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    const root = buildSunburst(s);
    // pick a max-depth leaf: with radius 1e-9 its inner edge sits < 1e-9 from the rim, tripping
    // the guard. Unguarded, ky = radius/(radius − fy0) would explode toward Infinity → NaN arcs;
    // the guard pins ky=1, and every band is then sub-epsilon and dropped. So the observable
    // contract is a clean, finite, EMPTY result — assert that (the old loop body never ran, since
    // arcs was empty, so it asserted nothing).
    let leaf = root;
    while (leaf.children.length) leaf = leaf.children[0];
    let arcs!: ReturnType<typeof layout>;
    expect(() => { arcs = layout(root, 1e-9, leaf.id); }).not.toThrow();
    expect(arcs).toEqual([]);
  });

  it("falls back to the full view when focusId matches no node", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    const arcs = layout(buildSunburst(s), 100, "does-not-exist");
    expect(arcs).toHaveLength(15);
  });

  it("focusing a subtree shows fewer arcs than the full view", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    const root = buildSunburst(s);
    const focusNode = root.children[0];
    expect(focusNode).toBeDefined();
    const full = layout(root, 100);
    const focused = layout(root, 100, focusNode.id);
    expect(focused.length).toBeLessThan(full.length);
  });
});

describe("ringEdges: how deep each ring is", () => {
  const depths = (levels: number, radius: number) => { const e = ringEdges(levels, radius); return e.slice(1).map((y, i) => y - e[i]); };
  const rim = (i: number, radius: number) => (TAU * radius) / 2 ** i;   // how wide one arc of ring i is at the rim

  it.each([[187, 8], [149, 8], [354, 8], [415, 8], [507, 8], [187, 6], [415, 6], [260, 7]])("radius %i, %i levels: fills the radius exactly, every ring there", (radius, levels) => {
    const e = ringEdges(levels, radius);
    expect(e).toHaveLength(levels + 1);
    expect(e[0]).toBe(0);
    expect(e[levels]).toBeCloseTo(radius, 9);
    for (const d of depths(levels, radius)) expect(d).toBeGreaterThanOrEqual(8);
  });

  it("gives a phone's full draw two rings of names outside the inner three, and ticks beyond", () => {
    const d = depths(8, 187);                       // a 374px wheel
    expect(d.slice(6).every((x) => x < 14)).toBe(true);     // R64 and R128: ticks
    expect(d[4]).toBeGreaterThanOrEqual(40);                // R16…
    expect(d[5]).toBeGreaterThanOrEqual(40);                // …and R32 can hold a name
  });

  it("never spends a ring of names on arcs too narrow to hold one", () => {
    for (const radius of [149, 187, 260, 354, 415, 507]) {
      depths(8, radius).forEach((d, i) => { if (i > 3 && rim(i, radius) < 10.5) expect(d, `ring ${i} at ${radius}`).toBeLessThan(14); });
    }
  });

  it("names every ring on a desktop wheel: no ticks at all", () => {
    for (const radius of [354, 415, 507]) expect(depths(8, radius).every((d) => d >= 14)).toBe(true);
  });

  it("keeps the rings equal on a wheel too small to say anything", () => {
    expect(new Set(depths(4, 100).map((d) => d.toFixed(6))).size).toBe(1);
  });

  it("marks exactly the arcs of thin outer rings as ticks, never the centre", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 128, seed: 1 });
    const arcs = layout(buildSunburst(s), 187);
    expect(arcs.filter(isTick).map((a) => a.depth).sort().filter((d, i, all) => d !== all[i - 1])).toEqual([6, 7]);
    expect(layout(buildSunburst(s), 415).some(isTick)).toBe(false);
  });
});
