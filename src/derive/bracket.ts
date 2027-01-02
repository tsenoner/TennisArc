// The draw as a tree: who occupies each arc, how its sections are named, who owns each quarter.
import type { Match, Player, Round, Snapshot } from "../model";
import { isBye, winnerId } from "../model";
import { projectFavorite, surname, surnameOf } from "./player";
import { eliminatedSet } from "./standings";

export interface SunNode {
  id: string;                 // unique path id, e.g. "r", "r.0", "r.0.1" (for focus/zoom)
  matchId: string;            // the match that fills this node (leaf → its round-0 match)
  opens: string;              // the match it stands for on the wheel: the one its player plays in this ring's
                              // round, so the ring called R16 opens last-16 matches. An open slot has only its
                              // own, and so has a winner the next match doesn't list yet
  occupant: string | null;    // playerId (decided winner or projected); null = unknown (both feeders TBD)
  projected: boolean;         // occupant is a projection, not a decided result
  live: boolean;              // this node's match is in progress (provisional time accruing, no winner yet)
  suspended: boolean;         // this node's match is paused mid-play (rain/bad light/curfew)
  depth: number;              // 0 = champion (centre)
  /** The empty side of a bye: a line of the sheet nobody was drawn on. It holds the id of the player who goes
   *  through beside it. Never a player's own arc, never a slot still to be filled. */
  bye?: string;
  children: SunNode[];
}

/** The node with this path id ("r.0.1"), or undefined when the draw has no such section. */
export function nodeAt(root: SunNode, id: string): SunNode | undefined {
  const [head, ...steps] = id.split(".");
  let node: SunNode | undefined = head === root.id ? root : undefined;
  for (const step of steps) node = node?.children[Number(step)];
  return node;
}

/** The enclosing section's id; "" for the root. */
export const parentId = (id: string): string => id.split(".").slice(0, -1).join(".");

/** The section `step` places round the wheel at the same depth, wrapping: ids are binary paths, so this is
 *  just counting. "r.0.1" → "r.1.0". */
export function siblingId(id: string, step: 1 | -1): string {
  const bits = id.split(".").slice(1).join("");
  const size = 2 ** bits.length;
  const next = (parseInt(bits, 2) + step + size) % size;
  return ["r", ...next.toString(2).padStart(bits.length, "0")].join(".");
}

/** The id of the node a match decides, or "" when the draw has no such match. */
export function matchNodeId(root: SunNode, matchId: string): string {
  if (root.matchId === matchId) return root.id;
  for (const c of root.children) {
    const found = matchNodeId(c, matchId);
    if (found) return found;
  }
  return "";
}

/** The section that contains `id` at `depth`; `id` itself when it is no deeper. */
export const ancestorId = (id: string, depth: number): string => id.split(".").slice(0, depth + 1).join(".");

/** The section to zoom into for a match: everyone who could reach it. An early round's few players would make
 *  a wheel of three arcs, so it shows at least the eight around them, or the quarter in a small draw. */
export const sectionOf = (s: Snapshot, root: SunNode, matchId: string): string =>
  ancestorId(matchNodeId(root, matchId), Math.max(2, s.rounds.length - 3));

/** Whether an arc is one of a bye's two lines: the empty one, or the first-round arc of the player beside it.
 *  Both stand for the bye (`opens`), which is no match: a press picks the player, and nothing is pending. */
export const opensBye = (s: Snapshot, arc: Pick<SunNode, "opens"> | undefined): boolean => {
  const m = arc && s.matches[arc.opens];
  return !!m && isBye(m);
};

/** Build the champion-centred sunburst tree from the flat match list. */
export function buildSunburst(s: Snapshot): SunNode {
  // Group every match under the one it feeds, so each node finds its children without a scan.
  const feeders = new Map<string | null, Match[]>();
  for (const m of Object.values(s.matches)) {
    const siblings = feeders.get(m.nextMatchId);
    if (siblings) siblings.push(m); else feeders.set(m.nextMatchId, [m]);
  }
  const final = feeders.get(null)?.[0];
  if (!final) throw new Error("no final match (nextMatchId === null) in snapshot");

  const leaf = (m: Match, side: "p1" | "p2", depth: number, id: string): SunNode => {
    const node: SunNode = { id, matchId: m.id, opens: m.id, occupant: m[side], projected: false, live: false, suspended: false, depth, children: [] };
    // a bye's empty line: not an open slot, and it says beside whom it lies
    const through = isBye(m) && !m[side] ? winnerId(m) : null;
    return through ? { ...node, bye: through } : node;
  };
  const build = (m: Match, depth: number, id: string): SunNode => {
    const fed = feeders.get(m.id)?.sort((a, b) => a.slot - b.slot);
    const children = fed
      ? fed.map((f, i) => build(f, depth + 1, `${id}.${i}`))
      : [leaf(m, "p1", depth + 1, `${id}.0`), leaf(m, "p2", depth + 1, `${id}.1`)];
    // a result can be known before the next match lists its winner: until then the arc keeps the match it won
    for (const c of children) if (!c.projected && (c.occupant === m.p1 || c.occupant === m.p2)) c.opens = m.id;
    const decided = winnerId(m);
    // `live` requires no decided result yet (SunNode.live = "in progress, no winner"): a data-lag
    // match — winner already set while status still reads "live" — must NOT be both decided and
    // live, or render would draw it named + heat-filled AND hatched/breathing (and possibly .out).
    // Same decided-wins-over-status rule as isUndecidedInPlay (model.ts); the per-status equality
    // here is deliberate — live and suspended get distinct visual tiers.
    const undecided = decided === null;
    return {
      id, matchId: m.id, opens: m.id,
      // undecided → the favourite of the two feeders' own occupants (themselves decided or projected)
      occupant: decided ?? projectFavorite(
        s.players, children[0].occupant, children[1] ? children[1].occupant : m.p2, s.tournament.surface),
      projected: undecided,
      live: undecided && m.status === "live", suspended: undecided && m.status === "suspended",
      depth, children,
    };
  };
  return build(final, 0, "r");
}

/**
 * The set of node ids that should carry their occupant's single label: a node is an
 * anchor when its occupant is decided here and did not also win the next round —
 * i.e. the parent is the root, is projected, or is won by someone else. This labels
 * each player exactly once, on the furthest ring they actually reached.
 */
export function labelAnchors(root: SunNode): Set<string> {
  const out = new Set<string>();
  const walk = (n: SunNode, parent: SunNode | null) => {
    if (!n.projected && n.occupant && (!parent || parent.projected || parent.occupant !== n.occupant)) {
      out.add(n.id);
    }
    for (const c of n.children) walk(c, n);
  };
  walk(root, null);
  return out;
}

/** Short round label from a player's furthest-reached round index. */
export function roundAbbrev(reached: number, rounds: Round[]): string {
  if (reached >= rounds.length) return "Champion";
  const name = rounds[reached]?.name ?? `R${reached}`;
  return name
    .replace(/^Round of\s*/i, "R")
    .replace(/^Quarterfinal.*/i, "QF")
    .replace(/^Semifinal.*/i, "SF")
    .replace(/^Final$/i, "F");
}

/** What to call a section: `title` in full ("Sinner's quarter"), `short` where room is tight ("Sinner"). */
export interface SectionName { title: string; short: string; }

export interface QuarterOwner extends SectionName {
  nodeId: string;            // the quarter's node id: r.0.0 (TR), r.0.1 (BR), r.1.0 (BL), r.1.1 (TL)
  playerId: string | null;   // drawn top seed; null = every slot in the quarter is still TBD
  country: string;           // the owner's, "" when unknown
  seed: number | null;       // the owner's seed (null when the quarter holds no seeds at all)
  out: boolean;              // owner already eliminated — they KEEP the quarter, the label just dims
}

/**
 * The "owner" of each quarter, draw-sheet style: the DRAWN top seed — minimum non-null
 * seed across the quarter's leaf entrants, ties broken by better ranking — falling back
 * to the best-ranked entrant when the quarter has no seeds, and to nobody when every
 * slot is TBD. The owner survives elimination ("Sinner's quarter" outlives Sinner's
 * exit; `out` flags it so the label can dim). Empty when the draw has no quarter
 * structure: fewer than 3 rounds, or the depth-2 layer isn't exactly 4 nodes.
 */
export function quarterOwners(s: Snapshot, root: SunNode): QuarterOwner[] {
  if (s.rounds.length < 3) return [];
  const quarters = root.children.flatMap((c) => c.children);
  if (quarters.length !== 4) return [];
  const out = eliminatedSet(s);
  return quarters.map((q, i) => {
    // Leaves carry the round-0 entrants directly (buildSunburst), so eliminated players
    // are still enumerated and a null occupant is a TBD slot, never a lost one.
    const entrants: Player[] = [];
    const walk = (n: SunNode): void => {
      if (n.children.length) { n.children.forEach(walk); return; }
      const p = n.occupant ? s.players[n.occupant] : undefined;
      if (p) entrants.push(p);
    };
    walk(q);
    let owner: Player | null = null;
    for (const p of entrants) {
      if (!owner) { owner = p; continue; }
      const sp = p.seed ?? Infinity, so = owner.seed ?? Infinity;
      if (sp < so || (sp === so && (p.ranking ?? Infinity) < (owner.ranking ?? Infinity))) owner = p;
    }
    const short = owner ? surname(owner) : `Quarter ${i + 1}`;
    return {
      nodeId: q.id,
      title: owner ? `${short}'s quarter` : short, short,
      playerId: owner?.id ?? null,
      country: owner?.country ?? "",
      seed: owner?.seed ?? null,
      out: owner != null && out.has(owner.id),
    };
  });
}

/**
 * Human name for a focusable section of the draw, in draw-sheet language: depth 1 is the
 * sheet's "Top half"/"Bottom half" (r.0 / r.1), a quarter is named for its drawn-top-seed
 * owner (see quarterOwners; the name survives the owner's exit), and anything else falls
 * back to its own round ("R16 section"). Unknown ids → "".
 */
export function sectionName(s: Snapshot, root: SunNode, id: string): SectionName {
  const same = (name: string): SectionName => ({ title: name, short: name });
  if (id === root.id) return same("Full draw");
  const node = nodeAt(root, id);
  if (!node) return same("");
  if (node.depth === 1) return same(node.id === `${root.id}.0` ? "Top half" : "Bottom half");
  const last = surnameOf(s, node.occupant);
  if (!node.children.length) return same(last);       // a single slot (hand-crafted id): just the player
  const quarter = node.depth === 2 ? quarterOwners(s, root).find((q) => q.nodeId === node.id) : undefined;
  if (quarter) return quarter;
  const ri = s.rounds.length - 1 - node.depth;        // the node's own match round
  return same(ri >= 0 ? `${roundAbbrev(ri, s.rounds)} section` : last);
}
