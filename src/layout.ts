// Where every arc of the wheel sits, in real pixels. The rings are not equally deep: each gets what its names
// need, so that they can be read at any size.
import { nodeAt, type SunNode } from "./derive/bracket";

/** A piece of the wheel: angles in radians from 12 o'clock, clockwise; radii in px from the centre. */
export interface Box { x0: number; x1: number; y0: number; y1: number; }

export interface LayoutArc extends Box, Pick<SunNode, "id" | "matchId" | "opens" | "occupant" | "projected" | "depth" | "bye"> {
  live?: boolean;
  suspended?: boolean;
}

export const TAU = 2 * Math.PI;
/** A ring of names that run outwards needs this much depth to hold most of them. */
const SPOKE = 40;
/** A ring shallower than this holds no text at all: it is a band of ticks. */
const SHALLOW = 14;
/** The centre and the three rings round it: few, wide arcs, whose names run along the ring. */
const INNER = 4;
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
    const tick = clamp(radius * 0.045, 8, SHALLOW - 2);
    const spokes: number[] = [];
    let left = radius;
    for (let i = 0; i < levels; i++) {
      if (i >= INNER) { spokes.push(i); continue; }
      depths[i] = i === 0 ? clamp(radius * 0.13, 28, 52) : clamp(radius * 0.095, 20, 36);
      left -= depths[i];
    }
    // On a small wheel the outer rings can't all hold names: the outermost give way, as ticks, until the
    // rest can. The last one stays whatever it gets.
    while (spokes.length > 1 && left / spokes.length < SPOKE) { depths[spokes.pop()!] = tick; left -= tick; }
    // a spoke longer than any name is wasted: past that, the inner rings and the centre grow instead
    const spoke = spokes.length ? Math.min(left / spokes.length, 80) : 0;
    for (const i of spokes) depths[i] = spoke;
    left -= spoke * spokes.length;
    const inner = Math.min(INNER, levels);
    for (let i = 0; i < inner; i++) depths[i] += left / inner;
  }
  const edges = [0];
  for (const d of depths) edges.push(edges[edges.length - 1] + d);
  edges[levels] = radius; // exactly: no float drift past the rim
  return edges;
}

/** The arcs to draw: the draw, or the part of it under `focusId`, filling the circle. */
export function layout(root: SunNode, radius: number, focusId?: string): LayoutArc[] {
  const focus = (focusId && nodeAt(root, focusId)) || root;
  const leaves = (n: SunNode): number => n.children.reduce((sum, c) => sum + leaves(c), 0) || 1;
  const bottom = (n: SunNode): number => n.children.reduce((deep, c) => Math.max(deep, bottom(c)), n.depth);
  const levels = bottom(focus) - focus.depth + 1;
  const edges = ringEdges(levels, radius);
  // the wheel opens at 12 o'clock by the width of a round's name, measured where the rings of names begin
  const gap = levels > 1 ? Math.min(0.12, AXIS / edges[Math.min(INNER, levels - 1)]) : 0;
  const angle = (share: number): number => gap + share * (TAU - 2 * gap);

  const arcs: LayoutArc[] = [];
  const walk = (n: SunNode, from: number, size: number): void => {
    const { children, ...node } = n;
    const ring = n.depth - focus.depth;
    const box = { ...(n === focus ? { x0: 0, x1: TAU } : { x0: angle(from), x1: angle(from + size) }), y0: edges[ring], y1: edges[ring + 1] };
    if (box.x1 > box.x0 + 1e-9 && box.y1 > box.y0 + 1e-9) arcs.push({ ...node, ...box }); // a wheel with no size has no arcs
    const each = size / leaves(n);
    for (const c of children) { const part = each * leaves(c); walk(c, from, part); from += part; }
  };
  walk(focus, 0, 1);
  return arcs;
}
