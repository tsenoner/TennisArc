// What the suite measures inside the page. `installProbes` runs in the browser before the app's own scripts
// (app.ts adds it as an init script) and leaves the measurements on `window.e2e`, so a test asks for one with
// `page.evaluate(() => window.e2e.names())`. It is sent to the page as source text: it must not use
// anything from outside its own body.

export interface ArcReport {
  /** Arcs on the wheel, and how many of them had their middle on screen to be tried. */
  arcs: number; probed: number;
  /** Arcs whose own middle is under something else: "r.0.1: a corner". */
  missed: string[];
  /** Points just inside an arc's outline that a corner's press target covers. */
  cornered: number;
}
export interface TargetReport {
  /** Whether the page thinks it is touched, and the smallest a control may then be, each way. */
  coarse: boolean; least: number; checked: number;
  /** Controls narrower or lower than that: 'button.card-close "Close match" 30x44'. */
  small: string[];
  /** How many of the controls measured are the ones that were asked about. */
  among: number;
}
export interface NameReport {
  boxes: number; problems: string[];
  /** What each box shows, in the order of the page: "Davidovich Fokina", or "D-Fokina" where that is all
   *  the line holds. */
  shown: string[];
  /** Every box, in the order of the page: the name, its row, and everything after the name on its line
   *  there, which is what the name was held against: ["span.seed", "td.mc-set.won", "td.mc-set"]. A name
   *  with nothing after it was held against nothing, and cannot have been seen to run into anything. */
  beside: { name: string; row: string; after: string[] }[];
}
export interface WheelReport {
  /** The side of the wheel's square on screen, and screen pixels per unit of its drawing (1 when px-true). */
  px: number; scale: number;
  /** How far what is drawn stops short of that square on each side, in pixels on screen: the arcs' own shapes,
   *  without their outlines. Negative where an arc is drawn past the square. */
  short: { left: number; top: number; right: number; bottom: number };
  arcs: number; ticks: number; labels: number;
  /** The labels among them that are written straight: outwards along a spoke, or across the centre disc. */
  spokes: number;
  /** Players written on the wheel by name. */
  named: number;
  /** The smallest label, in pixels on screen. */
  minFont: number;
  /** Labels longer than the room they were given: "Auger-Aliassime 71>64" for one written along its ring,
   *  "Kecmanović runs out of its arc (r.0.0.0.0.0.0.1)" for one written along a spoke. */
  spilled: string[];
}
export interface FocusReport {
  /** What has the keyboard focus, as focus() says it. */
  on: string;
  /** Whether the control that was pressed is still on screen and can be pressed, and whether it has the focus. */
  there: boolean; back: boolean;
  /** Whether the focus is on the landing place that was asked about. */
  landed: boolean;
}
export interface LitReport {
  /** What the tip says, or null when it is not showing. */
  tip: string | null;
  /** The players whose path through the wheel is lit, by id, and whether every other arc has stepped back. */
  lit: string[]; dimmed: boolean;
}
export interface FingerReport {
  /** At each arc the finger was slid over, in turn: the arc and whose it is, what the wheel showed, how
   *  far the tip's lower edge was above the finger, whether the tip stood across the finger (not beside
   *  it), and whether all of it was on the screen. Without a tip the last three are null. */
  over: (LitReport & { arc: string; whose: string; above: number | null; across: boolean | null; inside: boolean | null })[];
  /** What the wheel showed once the finger had lifted. */
  lifted: LitReport;
}
export interface ScrollReport {
  scroller: string;
  /** Where it was scrolled to before the press, where it is after the redraw, and how far it can go now. */
  before: number; after: number; max: number;
}

export interface Probes {
  /** The middle of an arc on screen: half way round it and half way through its ring. */
  arcMiddle(arc: SVGGeometryElement): { x: number; y: number };
  arcs(): ArcReport;
  /** `of`: a selector for the controls this state of the page is about (the rows of the draw menu, the
   *  search's suggestions), so that a test can see they were among those measured. */
  targets(of?: string): TargetReport;
  /** `within`: one part of the page (a card, a single name) to be asked about alone. The names in it are
   *  judged, and held against what else is in it. */
  names(within?: ParentNode): NameReport;
  cutText(): string[];
  /** How wide a text would be on one line, in the type of the element it is in. */
  lineWidth(inside: Element, text: string): number;
  wheel(): WheelReport;
  /** What has the keyboard focus: "BODY" when nothing has, and ending in " HIDDEN" when it can't be seen. */
  focus(): string;
  /** What makes a control the same one after the page is redrawn, as a selector: the region it is in, and
   *  its data-key or, without one, everything it is wired to. This is the app's own rule (identity() and
   *  paint() in src/app.ts), written out again here so that the app can be held to it. */
  sameAs(control: Element): string;
  /** Where the keyboard is, for a control pressed before a redraw (its sameAs) and, where the focus is
   *  promised to something else, a selector for that landing place. */
  focusAfter(same: string, landing: string | null): FocusReport;
  frames(n: number): Promise<void>;
  /** What the wheel shows of the pointer or the pin: the tip, and the lit path. */
  lit(): LitReport;
  /** Slide a finger across the wheel: down on the first of these arcs, over each of them in turn, and up. */
  slide(arcIds: string[]): FingerReport;
  /** Have the browser work the page out again from nothing, and say which of its parts are then somewhere
   *  else or another size: "the side column is 640px wide (at 90, 784, 1083.4px high), and 804px wide once
   *  laid out afresh (at 8, 784, 684.8px high)". Nothing, on a page that was laid out as its styles say. A
   *  part inside one that changed is not listed: it moved with it. */
  afresh(): Promise<string[]>;
  /** Scroll whatever scrolls to its end, press the first control on screen that matches, wait for the page
   *  to be redrawn and say where the scroll position was and is. Null when nothing scrolls. */
  pressAtEnd(selector: string): Promise<ScrollReport | null>;
}

declare global {
  interface Window { e2e: Probes; }
}

export function installProbes(): void {
  const shown = (e: Element): boolean => e.getClientRects().length > 0;
  const frame = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => done()));
  const frames = async (n: number): Promise<void> => { for (let i = 0; i < n; i++) await frame(); };
  const onScreen = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < innerWidth && y < innerHeight;
  const named = (e: Element): string =>
    `${e.tagName.toLowerCase()}${(e.getAttribute("class") ?? "").trim().split(/\s+/).filter(Boolean).map((c) => `.${c}`).join("")}`;
  /** An element's text as it is seen: without what is written for a screen reader alone, on one line. */
  const seen = (e: Element): string => {
    let text = "";
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) if (!node.parentElement!.closest(".sr-only")) text += node.nodeValue;
    return text.replace(/\s+/g, " ").trim();
  };
  /** How wide a text would be on one line, in the type of the element it is in. */
  const lineWidth = (inside: Element, text: string): number => {
    const probe = document.createElement("span");
    probe.textContent = text;
    probe.style.cssText = "position:absolute;visibility:hidden;white-space:nowrap";
    inside.append(probe);
    const width = probe.getBoundingClientRect().width;
    probe.remove();
    return width;
  };

  const arcMiddle: Probes["arcMiddle"] = (arc) => {
    // Points all round the outline, in the wheel's own coordinates (its centre is 0,0). Their directions
    // from the centre average out to the arc's mid-angle, and their distances span its ring.
    const n = 48, length = arc.getTotalLength();
    let dx = 0, dy = 0, inner = Infinity, outer = 0;
    for (let i = 0; i < n; i++) {
      const p = arc.getPointAtLength((length * (i + 0.5)) / n), r = Math.hypot(p.x, p.y);
      if (r > 0) { dx += p.x / r; dy += p.y / r; }
      inner = Math.min(inner, r); outer = Math.max(outer, r);
    }
    const lean = Math.hypot(dx, dy);
    // a full circle (the disc in the middle) leans nowhere: its middle is the wheel's
    const r = lean / n < 0.05 ? 0 : (inner + outer) / 2;
    const at = new DOMPoint(r ? (r * dx) / lean : 0, r ? (r * dy) / lean : 0).matrixTransform(arc.getScreenCTM()!);
    return { x: at.x, y: at.y };
  };

  const arcs: Probes["arcs"] = () => {
    const all = [...document.querySelectorAll<SVGPathElement>(".chart path.arc")];
    const missed: string[] = [];
    let probed = 0, cornered = 0;
    for (const arc of all) {
      const { x, y } = arcMiddle(arc);
      if (onScreen(x, y)) {
        probed++;
        const top = document.elementFromPoint(x, y);
        if (top !== arc) missed.push(`${arc.dataset.id}: ${!top ? "nothing" : top.closest(".corner") ? "a corner" : named(top)}`);
      }
      // just inside its outline, where a corner's press target would reach it first
      const toScreen = arc.getScreenCTM()!, length = arc.getTotalLength();
      for (let i = 0; i < 6; i++) {
        const p = arc.getPointAtLength((length * (i + 0.5)) / 6);
        const at = new DOMPoint(p.x * 0.985, p.y * 0.985).matrixTransform(toScreen);
        if (onScreen(at.x, at.y) && document.elementFromPoint(at.x, at.y)?.closest(".corner")) cornered++;
      }
    }
    return { arcs: all.length, probed, missed, cornered };
  };

  const targets: Probes["targets"] = (of) => {
    // The app's own rule (--tap in base.css): 44px under a finger. Under a pointer it is what WCAG 2.5.8
    // asks of any control, 24px. Both are for the width as much as the height: a finger misses a narrow
    // control as easily as a low one.
    const coarse = matchMedia("(pointer: coarse)").matches;
    const least = coarse ? 44 : 24;
    // What is pressed: every button, a section of Help (its <summary>), a search suggestion, a text field,
    // and a link that is a box of its own (the mark that leads home, the way to a match's page on a card).
    // A link in a sentence is left out, as WCAG leaves it out: its size is its line's. So is a corner of
    // the wheel: what is pressed there is its ::before, cut along the wheel's rim, not the box this would
    // measure. An arc is no control of a set size: the first test of behaviour.spec.ts is about pressing one.
    const controls = [...document.querySelectorAll<HTMLElement>('button, summary, [role="option"], input, a[href]')]
      .filter((e) => shown(e) && !e.closest(".corner") && !(e.matches("a") && getComputedStyle(e).display === "inline"));
    const small = controls.flatMap((e) => {
      const r = e.getBoundingClientRect();
      const name = (e.getAttribute("aria-label") || e.textContent!.trim()).slice(0, 24);
      return r.height < least || r.width < least ? [`${named(e)} "${name}" ${Math.round(r.width)}x${Math.round(r.height)}`] : [];
    });
    return { coarse, least, checked: controls.length, small, among: of ? controls.filter((e) => e.matches(of)).length : 0 };
  };

  /** The forms a name box falls back to when the whole name doesn't fit: the short one and, where there is
   *  a third, the shorter one ("" where there is none), with the box that holds those two. */
  const shorterForms = (box: HTMLElement): { less: HTMLElement | null; short: string; shorter: string } => {
    // a name with a third form keeps its two shorter ones on a box of their own, where the short one would be
    const less = box.querySelector<HTMLElement>(":scope > .fit-less");
    return { less, short: (less ?? box).dataset.short ?? "", shorter: less?.dataset.shorter ?? "" };
  };

  const names: Probes["names"] = (within = document) => {
    const problems: string[] = [], showing: string[] = [], beside: NameReport["beside"] = [];
    let boxes = 0;
    for (const box of within.querySelectorAll<HTMLElement>(".fit")) {
      if (!shown(box)) continue;
      boxes++;
      const full = box.querySelector<HTMLElement>(".nm-full")!;
      const { less, short, shorter } = shorterForms(box);
      const b = box.getBoundingClientRect(), f = full.getBoundingClientRect();
      const where = named(box.closest("button, li, tr") ?? box);
      // the whole name is on the box's one line; when it doesn't fit there it wraps out of sight
      const whole = f.top - b.top < 5;
      if (whole && box.clientWidth - f.width > 1.5) problems.push(`BOTH FORMS ${where} "${short}" beside "${full.textContent}"`);
      const room = (needs: number, has: number = box.clientWidth): string => `(${Math.round(needs)}px in ${Math.round(has)}px)`;
      if (whole && f.width > box.clientWidth + 1) problems.push(`WHOLE NAME CUT ${where} "${full.textContent}" ${room(f.width)}`);
      // which of the shorter forms shows when the whole name doesn't, and the room it has
      let form = short, has = box.clientWidth;
      if (less && !whole) {
        // the shorter one has no width while the short one shows, and the line to itself when it doesn't
        const taken = parseFloat(getComputedStyle(less, "::before").width), line = less.getBoundingClientRect().width;
        if (taken <= 1.5) has = line;
        else {
          [form, has] = [shorter, taken];
          const needs = lineWidth(box, short);
          if (needs <= line - taken + 1) problems.push(`BOTH FORMS ${where} "${shorter}" beside "${short}"`);
          if (needs < box.clientWidth - 1.5) problems.push(`SHORTER THAN IT HAS TO BE ${where} "${shorter}" for "${short}" ${room(needs)}`);
        }
      }
      showing.push(whole ? full.textContent! : form);
      // the form that shows has to be whole: after the last one there is only an ellipsis
      const needs = whole ? 0 : lineWidth(box, form);
      if (needs > has + 1) problems.push(`SHORT NAME CUT ${where} "${form}" ${room(needs, has)}`);
      // What stands after the name on its line, wherever the name is: everything later in its row that can
      // be seen and is level with it. Its bar and its time in the court-time list, its figures in the seed
      // list, the round in a nation's list; on the match card the seed, the serve mark and the tick, which
      // move with the name, and then every set and the points, which do not. ("unseeded" is in the row
      // too, but under the name, not on its line.) The name may not reach into any of them, and the one it
      // reaches furthest into is the one named.
      const row = box.closest("li, tr") ?? box.closest("button") ?? box;
      const after = [...row.querySelectorAll("*")].filter((e) => {
        if (!within.contains(e) || !(box.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING) || box.contains(e)) return false;
        if (!shown(e) || e.closest(".sr-only")) return false;
        const r = e.getBoundingClientRect();
        // on the same line: more than half of the lower of the two is level with the other
        return r.width > 0 && r.height > 0 && Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top) > Math.min(b.height, r.height) / 2;
      });
      beside.push({ name: full.textContent!, row: where, after: after.map(named) });
      let into = 0.5, worst: Element | null = null;
      for (const e of after) {
        const reach = b.right - e.getBoundingClientRect().left;
        if (reach > into) [into, worst] = [reach, e];
      }
      if (worst) problems.push(`OVERLAP ${where} "${full.textContent}" runs ${Math.round(into)}px into ${named(worst)}`);
    }
    return { boxes, problems, shown: showing, beside };
  };

  const cutText: Probes["cutText"] = () => {
    const found = new Set<string>();
    // everything on the page: the app, and what sits beside it there (Help, the search)
    for (const el of document.body.querySelectorAll<HTMLElement>("*")) {
      if (!shown(el) || el.closest(".sr-only, svg")) continue;
      const style = getComputedStyle(el);
      if (el.classList.contains("fit")) {
        // a name box is cut by design when the whole name doesn't fit; its shortest form must not be
        const { less, short, shorter } = shorterForms(el), shortest = less ? shorter : short;
        if (lineWidth(el, shortest) > el.clientWidth + 1) found.add(`${named(el)}: "${shortest}"`);
        continue;
      }
      if (el.closest(".fit, .dd-now")) continue;
      // A box that ends its text in an ellipsis is judged whatever else it holds: a flag, a seed, a
      // letter in bold. The opponent on a player's road and a search suggestion are boxes like that.
      // Any other box is judged by its own text alone: one with elements in it is judged through them.
      const clips = el.childElementCount
        ? style.textOverflow === "ellipsis" && style.overflowX !== "visible"
        : style.textOverflow === "ellipsis" || style.overflowX === "hidden";
      if (el.childElementCount && !clips) continue;
      const text = seen(el);
      if (!text) continue;
      const what = `${named(el)}: "${text.slice(0, 30)}"`;
      if (clips && el.scrollWidth > el.clientWidth + 1) found.add(`CUT ${what} (${el.scrollWidth}px in ${el.clientWidth}px)`);
      if (el.childElementCount) continue;
      if (style.overflowX === "visible" && style.display !== "inline" && el.scrollWidth > el.clientWidth + 2) found.add(`SPILLS ${what}`);
    }
    if (document.documentElement.scrollWidth > innerWidth + 1) found.add(`PAGE wider than the screen: ${document.documentElement.scrollWidth} > ${innerWidth}`);
    const stage = document.querySelector(".stage");
    if (stage && stage.scrollWidth > stage.clientWidth + 1) found.add(`STAGE scrolls sideways: ${stage.scrollWidth} > ${stage.clientWidth}`);
    // beside the wheel the side column is what scrolls (stage.css): something too wide in it makes neither
    // the page nor the stage any wider
    const side = document.querySelector(".side");
    if (side && side.scrollWidth > side.clientWidth + 1) found.add(`SIDE column holds something wider than itself: ${side.scrollWidth} > ${side.clientWidth}`);
    const title = document.querySelector<HTMLElement>(".dd-now");
    if (title?.clientHeight && title.querySelector(".nm-short")!.scrollWidth > title.clientWidth + 1) found.add("CUT the draw's title");
    return [...found];
  };

  const wheel: Probes["wheel"] = () => {
    const chart = document.querySelector<HTMLElement>(".chart")!, svg = chart.querySelector<SVGSVGElement>(":scope > svg")!;
    const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
    const texts = [...svg.querySelectorAll<SVGTextElement>("text")];
    const spilled: string[] = [];
    let spokes = 0;
    for (const text of texts) {
      // a label along its ring is set on a path of exactly the room it has: letters past the end are not drawn
      const along = text.querySelector("textPath")?.getAttribute("href");
      const path = along ? svg.querySelector<SVGPathElement>(along) : null;
      if (path) {
        const room = path.getTotalLength(), needs = text.getComputedTextLength();
        if (needs > room + 0.5) spilled.push(`${text.textContent} ${needs.toFixed(1)}>${room.toFixed(1)}`);
        continue;
      }
      // a round's name stands in the opening at 12 o'clock, over no arc
      if (!text.classList.contains("arc-label") || along) continue;
      // Any other label is written straight, from its middle: outwards along a spoke through the middle of
      // its arc, or across the centre disc (arc-label.ts). Nothing cuts it, so one that is too long lies over
      // the next ring. Its arc is the one under its middle, and its two ends have to be over that arc too: the
      // points half a pixel in from each end, the same half pixel a label along its ring is allowed. Whether
      // an end is over the arc is asked of the arc's own shape, because the thick outline of a match in play
      // next to it takes a press two pixels into its neighbours.
      spokes++;
      const box = text.getBBox(), toScreen = text.getScreenCTM()!, across = box.y + box.height / 2;
      const middle = new DOMPoint(box.x + box.width / 2, across).matrixTransform(toScreen);
      const under = document.elementFromPoint(middle.x, middle.y), whose = text.dataset.occupant;
      // (a label that says whose arc it is on has to be on an arc of theirs: the final's time in the centre says nobody's)
      const arc = under instanceof SVGGeometryElement && under.matches("path.arc") && (!whose || under.dataset.occupant === whose) ? under : null;
      const toArc = arc?.getScreenCTM()!.inverse().multiply(toScreen);
      const inside = (x: number): boolean => arc!.isPointInFill(new DOMPoint(x, across).matrixTransform(toArc));
      if (!arc) spilled.push(`${text.textContent} is not over its arc, but over ${under ? named(under) : "nothing"}`);
      else if (!inside(box.x + 0.5) || !inside(box.x + box.width - 0.5)) spilled.push(`${text.textContent} runs out of its arc (${arc.dataset.id})`);
    }
    // What is drawn: the arcs' own shapes (no outline), on screen. The box and the scale above are CSS's
    // doing and would be the same round a wheel drawn at half its radius.
    const box = chart.getBoundingClientRect(), drawn = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    for (const arc of svg.querySelectorAll<SVGGeometryElement>("path.arc")) {
      const b = arc.getBBox(), toScreen = arc.getScreenCTM()!;
      for (const [x, y] of [[b.x, b.y], [b.x + b.width, b.y + b.height]]) {
        const at = new DOMPoint(x, y).matrixTransform(toScreen);
        drawn.left = Math.min(drawn.left, at.x); drawn.right = Math.max(drawn.right, at.x);
        drawn.top = Math.min(drawn.top, at.y); drawn.bottom = Math.max(drawn.bottom, at.y);
      }
    }
    const tenth = (n: number): number => Math.round(n * 10) / 10;
    return {
      px: Math.round(box.width), scale: Math.round(scale * 1000) / 1000,
      short: {
        left: tenth(drawn.left - box.left), top: tenth(drawn.top - box.top),
        right: tenth(box.right - drawn.right), bottom: tenth(box.bottom - drawn.bottom),
      },
      arcs: svg.querySelectorAll("path.arc").length, ticks: svg.querySelectorAll("path.arc.tick").length,
      labels: texts.length, spokes,
      named: new Set([...svg.querySelectorAll<SVGElement>("text.arc-label[data-occupant]")].map((t) => t.dataset.occupant)).size,
      minFont: Math.min(...texts.map((t) => parseFloat(getComputedStyle(t).fontSize) * scale)),
      spilled,
    };
  };

  const focus: Probes["focus"] = () => {
    const el = document.activeElement;
    return !el || el === document.body ? "BODY" : named(el) + (shown(el) ? "" : " HIDDEN");
  };

  const sameAs: Probes["sameAs"] = (control) => {
    const wired = control.hasAttribute("data-key") ? [control.getAttributeNode("data-key")!]
      : [...control.attributes].filter((a) => /^(data-|href$)/.test(a.name));
    const region = control.closest("[data-region]")?.getAttribute("data-region");
    return `${region ? `[data-region="${region}"] ` : ""}${wired.map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join("") || named(control)}`;
  };

  const focusAfter: Probes["focusAfter"] = (same, landing) => {
    const el = document.activeElement;
    const pressable = (e: Element): boolean => shown(e) && !e.hasAttribute("disabled");
    return {
      on: focus(),
      there: [...document.querySelectorAll(same)].some(pressable),
      back: !!el && el.matches(same) && pressable(el),
      landed: !!el && !!landing && el.matches(landing) && shown(el),
    };
  };

  const lit: Probes["lit"] = () => {
    const tip = document.querySelector<HTMLElement>(".tip");
    return {
      tip: tip && !tip.hidden && shown(tip) ? seen(tip) : null,
      lit: [...new Set([...document.querySelectorAll<SVGElement>(".chart path.arc.arc-hl")].map((arc) => arc.dataset.occupant ?? ""))].sort(),
      dimmed: !!document.querySelector(".sunburst.arc-dim-mode"),
    };
  };

  const slide: Probes["slide"] = (arcIds) => {
    const path = arcIds.map((id) => document.querySelector<SVGGeometryElement>(`.chart path.arc[data-id="${id}"]`)!);
    // A finger is a pointer of its own kind, and while it is down the browser sends every one of its events
    // to the element it came down on, wherever it has got to since: so here they all go to the first arc,
    // with the place the finger is at. The app has to find what is under it from that place.
    const send = (type: string, at: { x: number; y: number }): void => {
      path[0].dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, composed: true, pointerId: 7, pointerType: "touch", isPrimary: true,
        clientX: at.x, clientY: at.y, width: 24, height: 24, buttons: type === "pointerup" ? 0 : 1,
      }));
    };
    let at = arcMiddle(path[0]);
    send("pointerdown", at);
    const over = path.map((arc) => {
      at = arcMiddle(arc);
      send("pointermove", at);
      const now = lit(), r = now.tip === null ? null : document.querySelector(".tip")!.getBoundingClientRect();
      return {
        arc: arc.dataset.id!, whose: arc.dataset.occupant ?? "", ...now,
        above: r && Math.round((at.y - r.bottom) * 10) / 10,
        across: r && r.left <= at.x && at.x <= r.right,
        inside: r && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
      };
    });
    send("pointerup", at);
    return { over, lifted: lit() };
  };

  const afresh: Probes["afresh"] = async () => {
    // the parts of the page, each with the part it is in
    const PARTS: [what: string, selector: string, inside: string | null][] = [
      ["the header", '[data-region="header"]', null], ["the stage", ".stage", null],
      ["the wheel", ".chart", "the stage"], ["the side column", ".side", "the stage"],
      ["the card", '[data-region="card"]', "the side column"], ["the list", '[data-region="list"]', "the side column"],
    ];
    const boxes = (): Map<string, number[]> => new Map(PARTS.map(([what, selector]) => {
      const r = document.querySelector(selector)!.getBoundingClientRect();
      return [what, [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10)];
    }));
    const before = boxes();
    // A rule that gives every element something new, which nothing reads: each one's style has to be worked
    // out again, from every rule there is, and the page laid out by the result. Then the rule is taken away
    // and the same happens once more. A style that was right is the same style again, so on a page that was
    // laid out as its styles say, nothing moves: no size changes, nothing is redrawn, the focus and what is
    // scrolled stay where they are. What does move had been left as it was before the page last changed.
    const again = document.createElement("style");
    again.textContent = "*{--e2e-afresh:1}";
    for (const act of [() => document.head.append(again), () => again.remove()]) {
      act();
      void document.body.offsetHeight; // worked out now, not at the next frame
      await frame();
    }
    await frame();
    const after = boxes(), moved = new Set<string>();
    const said = ([x, y, width, height]: number[]): [string, string] => [`${width}px wide`, `(at ${x}, ${y}, ${height}px high)`];
    return PARTS.flatMap(([what, , inside]) => {
      const was = before.get(what)!, is = after.get(what)!;
      if (was.join() === is.join()) return [];
      moved.add(what);
      if (inside && moved.has(inside)) return [];
      return [`${what} is ${said(was).join(" ")}, and ${said(is)[0]} once laid out afresh ${said(is)[1]}`];
    });
  };

  const pressAtEnd: Probes["pressAtEnd"] = async (selector) => {
    // What a visitor can scroll: the side column beside the wheel, the stage under it on a tall screen, or
    // the page itself in a window too small to lock (stage.css). A locked page has overflow: hidden, and
    // scrolling it from a script would be a state nobody can reach.
    const scrolls = (e: Element | null): e is HTMLElement => !!e && e.scrollHeight > e.clientHeight + 40 &&
      /auto|scroll/.test(getComputedStyle(e).overflowY.replace(/^visible$/, e === document.scrollingElement ? "auto" : "visible"));
    const scroller = [document.querySelector(".side"), document.querySelector(".stage"), document.scrollingElement].find(scrolls);
    if (!scroller) return null;
    // a scroll an earlier press started (back up to the wheel) has to have come to rest first
    for (let last = NaN, still = 0, i = 0; still < 3 && i < 600; i++) {
      await frame();
      still = scroller.scrollTop === last ? still + 1 : 0;
      last = scroller.scrollTop;
    }
    scroller.scrollTop = 1e6;
    const before = scroller.scrollTop;
    const control = [...document.querySelectorAll<HTMLElement>(selector)].find(shown);
    if (!control) throw new Error(`nothing on screen to press: ${selector}`);
    // the redraw: the app putting new markup into one of its regions
    const redrawn = new Promise<void>((done, fail) => {
      const seen = new MutationObserver(() => { seen.disconnect(); done(); });
      seen.observe(document.querySelector("#app")!, { childList: true, subtree: true });
      setTimeout(() => { seen.disconnect(); fail(new Error(`pressing ${selector} redrew nothing`)); }, 5000);
    });
    control.click();
    await redrawn;
    await frames(2); // laid out and painted: a browser that is going to move the scroll position has by now
    return {
      scroller: named(scroller), before, after: scroller.scrollTop,
      max: scroller.scrollHeight - scroller.clientHeight,
    };
  };

  window.e2e = { arcMiddle, arcs, targets, names, cutText, lineWidth, wheel, focus, sameAs, focusAfter, frames, lit, slide, afresh, pressAtEnd };
}
