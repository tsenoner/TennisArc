// The wheel by keyboard and by ear. The wheel is ONE tab stop; inside it one arc is active, moved with the
// arrow keys and pressed with Enter or Space. A press is a click on that arc, so every rule a click
// follows applies to it. Two polite live regions speak: one names the active arc, the other tells the
// results as they come in.
// It reads the wheel from the DOM (path.arc[data-id]) and never asks how it was laid out. Ids are paths in
// a binary tree: "r" is the centre, "r.0" and "r.1" its two children one ring out. A zoomed wheel draws
// only part of that tree.
import { nodeAt, parentId as parentOf } from "../derive/bracket";
import { scoreLine } from "../derive/insight";
import { surnameOf } from "../derive/player";
import { isInProgress, otherSide, setWinner, type Match, type Snapshot } from "../model";
import { renderTip, type CardModel } from "../render/readout";
import { drawKey } from "./state";

export const WHEEL_LABEL = "Draw. Arrow keys move between players, Enter opens a match.";
const NOBODY = "No player here yet";
const SVG_NS = "http://www.w3.org/2000/svg";
/** Results spoken in full after one update; the rest are counted. A tab that slept through an afternoon
 *  must not come back reading out twenty scores. */
const MAX_NEWS = 3;

/** The arcs on screen, by id. */
type Arcs = ReadonlyMap<string, unknown>;

const ringOf = (id: string): number => id.split(".").length;
/** Clockwise order of two arcs in one ring. */
const byPlace = (a: string, b: string): number => {
  const x = a.split("."), y = b.split(".");
  for (let i = 1; i < x.length; i++) if (x[i] !== y[i]) return Number(x[i]) - Number(y[i]);
  return 0;
};

/** Where to stand after a redraw: on the same arc while it is still drawn, else on its nearest ancestor
 *  that is, else at the centre of what is drawn. "" when nothing is. */
export function landing(arcs: Arcs, id: string): string {
  for (let at = id; at; at = parentOf(at)) if (arcs.has(at)) return at;
  return [...arcs.keys()].sort((a, b) => ringOf(a) - ringOf(b) || byPlace(a, b))[0] ?? "";
}

/** Where a key takes the active arc: Right and Left round its ring (wrapping), Up one ring in, Down one ring
 *  out, Home to the centre. A move with nowhere to go stays put. Undefined for any other key. */
export function moveTo(arcs: Arcs, from: string, key: string): string | undefined {
  const ring = (n: number): string[] => [...arcs.keys()].filter((id) => ringOf(id) === n).sort(byPlace);
  switch (key) {
    case "ArrowRight": case "ArrowLeft": {
      const row = ring(ringOf(from));
      return row[(row.indexOf(from) + (key === "ArrowRight" ? 1 : row.length - 1)) % row.length] ?? from;
    }
    case "ArrowUp": return arcs.has(parentOf(from)) ? parentOf(from) : from;
    case "ArrowDown": return ring(ringOf(from) + 1).find((id) => parentOf(id) === from) ?? from;
    case "Home": return landing(arcs, "");
    default: return undefined;
  }
}

/** The tip's markup as a sentence or two: each line of it, with the seed said as a seed. */
export function plainText(html: string): string {
  const template = document.createElement("template"); // inert: a flag in the tip is not fetched to be read out
  template.innerHTML = html;
  const box = template.content;
  // the tag after a name, as it is said: "seed 4" is its own text, an entry code ("Q") has its words as its name
  for (const tag of box.querySelectorAll(".seed")) tag.textContent = `, ${tag.getAttribute("aria-label") ?? tag.textContent}`;
  const text = (el: Node): string => (el.textContent ?? "").replace(/\s+/g, " ").replace(/ ,/g, ",").trim();
  return (box.children.length ? [...box.children].map(text) : [text(box)]).filter(Boolean).join(". ");
}

const ORDINALS = ["first", "second", "third", "fourth", "fifth"];
/** "Semifinal" → "semifinal": the round closes a sentence here. */
const roundOf = (s: Snapshot, m: Match): string => {
  const name = s.rounds[m.roundIndex]?.name ?? "";
  return name.charAt(0).toLowerCase() + name.slice(1);
};
const drawOf = (s: Snapshot): string => drawKey({ tour: s.tour, year: s.tournament.year, slam: s.tournament.slam });

/** The two players of a match and its round: "Zverev against Khachanov, semifinal". */
function matchName(s: Snapshot, m: Match): string {
  const a = surnameOf(s, m.p1), b = surnameOf(s, m.p2);
  return a || b ? `${a || "a player to be decided"} against ${b || "a player to be decided"}, ${roundOf(s, m)}`
    : `${roundOf(s, m)}, players to be decided`;
}

/** What happened between two snapshots of one draw, most important first: matches that now have a winner
 *  (latest round first), then sets that ended in matches still being played. Games and points never count. */
export function liveNews(before: Snapshot, after: Snapshot): string[] {
  const results: Array<[round: number, text: string]> = [], sets: typeof results = [];
  for (const m of Object.values(after.matches)) {
    const was = before.matches[m.id];
    const name = { p1: surnameOf(after, m.p1), p2: surnameOf(after, m.p2) };
    if (!was || !name.p1 || !name.p2) continue;
    if (m.winner) {
      if (was.winner) continue;
      const how = m.status === "walkover" ? "by walkover" : scoreLine(m.score, m.winner) + (m.status === "retired" ? " (retired)" : "");
      results.push([m.roundIndex, `${name[m.winner]} beat ${name[otherSide(m.winner)]}${how ? ` ${how}` : ""}, ${roundOf(after, m)}`]);
    } else if (isInProgress(m.status) && m.score) {
      // the last set that is over: news only when it was not over before
      const over = m.score.map(setWinner);
      let i = over.length - 1;
      while (i >= 0 && !over[i]) i--;
      const won = over[i];
      if (!won || (was.score?.[i] && setWinner(was.score[i]))) continue;
      sets.push([m.roundIndex, `${name[won]} won the ${ORDINALS[i] ?? `${i + 1}th`} set ${scoreLine(m.score, won).split(" ")[i]} ` +
        `against ${name[otherSide(won)]}, ${roundOf(after, m)}`]);
    }
  }
  const byRound = (list: typeof results): string[] => list.sort((a, b) => b[0] - a[0]).map(([, text]) => text);
  return [...byRound(results), ...byRound(sets)];
}

/** Whether the arc is one of a bye's two lines: its empty one, or the first-round arc of the player beside it. */
const isByeArc = ({ snap, tree }: CardModel, id: string): boolean => {
  const node = nodeAt(tree, id);
  return !!node && (!!node.bye || snap.matches[node.opens]?.status === "bye");
};

export interface Keys {
  /** Adopt a fresh draw (null while none is on screen): keep the active arc where it can stay, and tell
   *  what changed since the draw before it. */
  attach(model: CardModel | null): void;
}

export function createKeys(root: HTMLElement, signal: AbortSignal): Keys {
  const chart = root.querySelector<HTMLElement>(".chart")!; // part of the fixed skeleton

  // ---- what is spoken ---- (in the root but outside every region, so no redraw takes them away)
  const region = (cls: string): HTMLElement => {
    const el = document.createElement("div");
    el.className = `sr-only ${cls}`;
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    root.appendChild(el);
    signal.addEventListener("abort", () => el.remove());
    return el;
  };
  const status = region("arc-status"); // the active arc
  const news = region("live-news");    // results, as they come in
  /** Set, never appended: a held arrow key must not queue a backlog. The same words twice running would
   *  not be spoken a second time, so a repeat differs by a trailing no-break space. */
  const say = (el: HTMLElement, text: string): void => {
    el.textContent = text && text === el.textContent ? `${text}\u00a0` : text;
  };

  let model: CardModel | null = null;
  let svg: Element | null = null;      // the wheel the arcs below were read from
  let arcs = new Map<string, Element>();
  let ring: Element[] = [];            // the active arc's outline: a band, and the gap drawn down its middle
  let active = "";

  const describe = (id: string): string => (model && plainText(renderTip(model, id))) || NOBODY;
  const place = (): void => {
    const d = arcs.get(active)?.getAttribute("d") ?? "";
    for (const p of ring) p.setAttribute("d", d);
  };
  /** The zoomed section as the wheel's corners name it. */
  const zoomName = (): string => chart.querySelector("nav[aria-label]")?.getAttribute("aria-label") ?? "Full draw";

  /** Press the active arc: the same click a pointer makes. Focus stays on the wheel, so say what it did. */
  const press = (): void => {
    const hub = landing(arcs, "");
    arcs.get(active)?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    // the app has redrawn by now, and attach() has run
    if (landing(arcs, "") !== hub) say(status, zoomName());
    else if (model?.match) say(status, `Match card opened: ${matchName(model.snap, model.match)}`);
    // a bye opens no match: the press picked the player it lets through, and their card is what came up
    else if (model?.pinned && isByeArc(model, active))
      say(status, `Bye. Player card opened: ${model.snap.players[model.pinned]?.name ?? ""}`);
  };

  chart.addEventListener("keydown", (e) => {
    // only the wheel's own keys: a corner inside it is a button with a press of its own
    if (e.target !== chart || !arcs.size || e.altKey || e.ctrlKey || e.metaKey) return;
    const pressed = e.key === "Enter" || e.key === " ";
    const next = pressed ? active : moveTo(arcs, active, e.key);
    if (next === undefined) return;
    e.preventDefault(); // an arrow would scroll the page, Space too
    chart.classList.add("keys-on"); // a wheel focused by a click shows its outline from the first key
    if (pressed) { if (!e.repeat) press(); return; }
    active = next;
    place();
    say(status, describe(active));
  }, { signal });
  // Tabbing in: after the wheel's name, say where on it you are. Not for a pointer, whose press focuses the
  // wheel a moment before its click says which arc it meant.
  let byPointer = false;
  chart.addEventListener("focus", () => { if (arcs.size && !byPointer) say(status, describe(active)); }, { signal });
  chart.addEventListener("blur", () => { byPointer = false; chart.classList.remove("keys-on"); }, { signal });
  chart.addEventListener("pointerdown", () => { byPointer = true; chart.classList.remove("keys-on"); }, { signal });
  // An arc picked by pointer is where the keys carry on from.
  chart.addEventListener("click", (e) => {
    const id = (e.target as Element).closest?.("path.arc")?.getAttribute("data-id");
    if (id && arcs.has(id)) { active = id; place(); }
  }, { signal });

  return {
    attach(next) {
      const before = model;
      model = next;
      const drawn = next && chart.querySelector("svg");
      if (drawn !== svg) { // a new wheel: read its arcs, and give it an outline to move
        svg = drawn;
        arcs = new Map([...(svg?.querySelectorAll("path.arc[data-id]") ?? [])].map((p) => [p.getAttribute("data-id")!, p]));
        // beside the arcs it copies its shape from, and after everything else there, so it is drawn on top
        const g = arcs.values().next().value?.parentNode;
        ring = !g ? [] : ["arc-focus", "arc-focus-gap"].map((cls) => {
          const p = document.createElementNS(SVG_NS, "path");
          p.setAttribute("class", cls);
          p.setAttribute("aria-hidden", "true");
          return g.appendChild(p);
        });
      }
      const sameDraw = before != null && next != null && drawOf(before.snap) === drawOf(next.snap);
      active = landing(arcs, sameDraw ? active : "");
      place();

      // A tab stop only while there is a draw to move in: a spinner or a Retry button is not a wheel.
      const on = arcs.size > 0;
      if (on !== (chart.tabIndex === 0)) {
        chart.tabIndex = on ? 0 : -1;
        if (on) { chart.setAttribute("role", "application"); chart.setAttribute("aria-label", WHEEL_LABEL); }
        else { chart.removeAttribute("role"); chart.removeAttribute("aria-label"); }
      }

      // Results: only what changed in the draw already on screen. Never the first draw, never another draw.
      if (!sameDraw) { news.textContent = ""; return; }
      if (before.snap === next.snap) return;
      const heard = liveNews(before.snap, next.snap);
      if (!heard.length) return;
      const more = heard.length - MAX_NEWS;
      say(news, heard.slice(0, MAX_NEWS).join(". ") + (more > 0 ? `. And ${more} more.` : ""));
    },
  };
}
