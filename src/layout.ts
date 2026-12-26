// Where every arc of the wheel sits, in real pixels. The rings are not equally deep: each gets what its names
// need, so that they can be read at any size.
import type { SunNode } from "./derive/bracket";

/** A piece of the wheel: angles in radians from 12 o'clock, clockwise; radii in px from the centre. */
export interface Box { x0: number; x1: number; y0: number; y1: number; }

export interface LayoutArc extends Box, Pick<SunNode, "id" | "matchId" | "opens" | "occupant" | "projected" | "depth"> {
  live?: boolean;
  suspended?: boolean;
}

export const TAU = 2 * Math.PI;
/** An arc narrower than this can hold no name, so its ring is drawn as a thin band of ticks; and a ring of
 *  names that run outwards needs this much depth to hold most of them. */
const NARROW = 10.5, SPOKE = 40;
/** A ring shallower than this holds no text at all. */
const SHALLOW = 14;
/** Half the width a round's name takes at 12 o'clock. The wheel opens there by this much, so that the names
 *  of the rounds have a place of their own and the draw a visible start. */
export const AXIS = 13;

/** Part of a ring of ticks: colour only, too small to read or to hit. */
export const isTick = (a: Box): boolean => a.y0 > 0 && a.y1 - a.y0 < SHALLOW;

const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));

/** The edges between rings, centre out: `levels` rings, the first being the centre disc. Few, wide arcs carry
 *  their names along the ring and need one line's depth; many, narrow ones carry them outwards along a spoke,
 *  so those rings share what is left. */
export function ringEdges(levels: number, radius: number): number[] {
  const depths: number[] = Array(levels).fill(radius / levels);
  if (radius >= 120 && levels > 1) {
    const tick = clamp(radius * 0.045, 8, 12);
    const spokes: number[] = [];
    let left = radius;
    for (let i = 0; i < levels; i++) {
      const arc = (TAU * radius) / 2 ** i;
      depths[i] = i === 0 ? clamp(radius * 0.13, 28, 52)
        : i <= 3 ? clamp(radius * 0.095, 20, 36)
        : arc < NARROW ? tick : 0;
      if (depths[i]) left -= depths[i]; else spokes.push(i);
    }
    // On a small wheel the outer rings can't all hold names: the outermost give way, as ticks, until the
    // rest can. The last one stays whatever it gets.
    while (spokes.length > 1 && left / spokes.length < SPOKE) { depths[spokes.pop()!] = tick; left -= tick; }
    // a spoke longer than any name is wasted: past that, the inner rings and the centre grow instead
    const spoke = spokes.length ? Math.min(left / spokes.length, 80) : 0;
    for (const i of spokes) depths[i] = spoke;
    left -= spoke * spokes.length;
    const inner = Math.min(4, levels);
    for (let i = 0; i < inner; i++) depths[i] += left / inner;
  }
  const edges = [0];
  for (const d of depths) edges.push(edges[edges.length - 1] + d);
  edges[levels] = radius; // exactly: no float drift past the rim
  return edges;
}

/** Every node's place with `focusId` filling the wheel (the whole draw, when there is no such node). Nodes
 *  outside the focus are flattened onto its edges: that is where they come from, or go, when the zoom moves. */
export function place(root: SunNode, radius: number, focusId?: string): Map<SunNode, Box> {
  const share = new Map<SunNode, [number, number]>(); // each node's part of the circle, as fractions of it
  const leaves = (n: SunNode): number => n.children.reduce((sum, c) => sum + leaves(c), 0) || 1;
  let focus = root, bottom = 0;
  const walk = (n: SunNode, from: number, size: number): void => {
    share.set(n, [from, from + size]);
    if (n.id === focusId) focus = n;
    bottom = Math.max(bottom, n.depth);
    const each = size / leaves(n);
    for (const c of n.children) { const part = each * leaves(c); walk(c, from, part); from += part; }
  };
  walk(root, 0, 1);

  const levels = bottom - focus.depth + 1;
  const edges = ringEdges(levels, radius);
  const [f0, f1] = share.get(focus)!;
  const gap = levels > 1 ? Math.min(0.12, AXIS / edges[Math.min(4, levels - 1)] || 0) : 0;
  const angle = (x: number): number => gap + clamp((x - f0) / (f1 - f0), 0, 1) * (TAU - 2 * gap);
  const edge = (i: number): number => edges[clamp(i, 0, levels)];

  const out = new Map<SunNode, Box>();
  for (const [n, [a, b]] of share) {
    const ring = n.depth - focus.depth;
    out.set(n, { ...(n === focus ? { x0: 0, x1: TAU } : { x0: angle(a), x1: angle(b) }), y0: edge(ring), y1: edge(ring + 1) });
  }
  return out;
}

/** The arcs to draw: the draw, or the focused part of it, filling the circle. */
export function layout(root: SunNode, radius: number, focusId?: string): LayoutArc[] {
  return [...place(root, radius, focusId)]
    .filter(([, b]) => b.x1 > b.x0 + 1e-9 && b.y1 > b.y0 + 1e-9)
    .map(([{ children: _, ...node }, box]) => ({ ...node, ...box }));
}
