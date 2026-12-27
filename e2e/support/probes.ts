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
  /** Controls narrower or lower than that: 'button.card-close "Close match" 30x44'. For a corner of the
   *  wheel, what takes the press is not its box: 'button.corner.tr "Zoom to …" takes a press in a square
   *  of 42px at most (its box is 122x122, cut along the wheel's rim)'. */
  small: string[];
  /** Controls of which another control takes a part: 'button.theme "Switch to light theme" is covered by
   *  button.help "Help": 28px of its 44px can be pressed across, where 44px are needed'. */
  covered: string[];
  /** How many of the controls measured are the ones that were asked about. */
  among: number;
  /** The links that were left out because they are part of a sentence, by what they say. */
  inSentence: string[];
}
export interface NameReport {
  boxes: number; problems: string[];
  /** What each box shows, in the order of the page: "Davidovich Fokina", or "D-Fokina" where that is all
   *  the line holds. */
  shown: string[];
  /** The boxes with something after the name on its line, each as its row and what follows it there:
   *  "button.row.ct-pl span.sp-rd". Only these were looked at for a name running into its neighbour. */
  beside: string[];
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
  /** At each arc the finger was slid over, in turn: the arc and whose it is, where the finger was, what the
   *  wheel showed, how far the tip's lower edge was above the finger, where its upper edge was and how high
   *  it is, whether the tip stood across the finger (not beside it), and whether all of it was on the
   *  screen. Without a tip the last five are null. */
  over: (LitReport & {
    arc: string; whose: string; at: { x: number; y: number };
    above: number | null; top: number | null; high: number | null; across: boolean | null; inside: boolean | null;
  })[];
  /** What the wheel showed once the finger had lifted, or its touch had been cancelled. */
  lifted: LitReport;
}
export interface EndReport {
  scroller: string;
  /** Where it is scrolled to, at its end, and the middle of the control to press there. */
  before: number; x: number; y: number;
}
export interface ScrollReport {
  /** Where the scroller is after the redraw, and how far it can go now. */
  after: number; max: number;
}

export interface Probes {
  /** The middle of an arc on screen: half way round it and half way through its ring. */
  arcMiddle(arc: SVGGeometryElement): { x: number; y: number };
  arcs(): ArcReport;
  /** `of`: a selector for the controls this state of the page is about (the rows of the draw menu, the
   *  search's suggestions), so that a test can see they were among those measured. `corners`: measure the
   *  wheel's corners too, by what takes a press for each. */
  targets(of?: string, corners?: boolean): TargetReport;
  names(): NameReport;
  cutText(): string[];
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
  /** Slide a finger across the wheel: down on the first of these arcs, over each of them in turn, and then
   *  up, or cancelled, as a touch is when the browser makes a scroll of it. */
  slide(arcIds: string[], ends?: "lifts" | "is cancelled"): FingerReport;
  /** Have the browser work the page out again from nothing, and say which elements are then somewhere else
   *  or another size: "the side column is 640px wide (at 90, 784, 1083.4px high), and 804px wide once laid
   *  out afresh (at 8, 784, 684.8px high)". Every element that shows is compared, and the outermost ones
   *  that changed are listed: what is inside one of them moved with it and is not judged. Nothing, on a
   *  page that was laid out as its styles say. Afterwards the page IS laid out as its styles say. */
  afresh(): string[];
  /** Bring the wheel back to where the page opens with it, when the page was scrolled down to its list: what
   *  a visitor does before pressing something on the wheel. Waits for a scroll that is on its way first. */
  wheelBack(): Promise<void>;
  /** Scroll whatever scrolls to its end and get ready for a press there: find the last control that matches
   *  and can be pressed where it is, and start watching for the page to be redrawn. Null when nothing
   *  scrolls. The press is the test's to make, a real one, at the place this gives. */
  toEnd(selector: string): Promise<EndReport | null>;
  /** After that press: wait for the redraw it brings, and say where the scroller is then. */
  redrawn(): Promise<ScrollReport>;
}

declare global {
  interface Window { e2e: Probes; }
}

export function installProbes(): void {
  /** Whether an element can be seen: it has a box, and neither it nor anything it is in is hidden
   *  (visibility) or fully transparent (opacity: 0). A box alone is not enough: a control that is
   *  visibility: hidden keeps its box and cannot be pressed, and a tip faded to nothing is no tip. */
  const shown = (e: Element): boolean => e.getClientRects().length > 0 && e.checkVisibility({ visibilityProperty: true, opacityProperty: true });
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

  const targets: Probes["targets"] = (of, corners = false) => {
    // The app's own rule (--tap in base.css): 44px under a finger. Under a pointer it is what WCAG 2.5.8
    // asks of any control, 24px. Both are for the width as much as the height: a finger misses a narrow
    // control as easily as a low one.
    const coarse = matchMedia("(pointer: coarse)").matches;
    const least = coarse ? 44 : 24;
    const label = (e: Element): string => `${named(e)} "${(e.getAttribute("aria-label") || e.textContent!.trim()).slice(0, 24)}"`;
    // What is pressed: every button, a section of Help (its <summary>), a search suggestion, a text field,
    // and a link that is a box of its own (the mark that leads home, the way to a match's page on a card).
    // A link in a sentence is left out, as WCAG leaves it out: its size is its line's. An arc is no control
    // of a set size: the first test of behaviour.spec.ts is about pressing one.
    const all = [...document.querySelectorAll<HTMLElement>('button, summary, [role="option"], input, a[href]')].filter(shown);
    const inSentence = all.filter((e) => e.matches("a") && getComputedStyle(e).display === "inline");
    // A corner of the wheel is judged by what takes a press for it, not by its box: that is its ::before,
    // cut along the wheel's rim (wheel.css). Where the corners are not asked about they are left out.
    const cornered = all.filter((e) => e.matches(".corner"));
    const controls = all.filter((e) => !inSentence.includes(e) && !cornered.includes(e));
    const small = controls.flatMap((e) => {
      const r = e.getBoundingClientRect();
      return r.height < least || r.width < least ? [`${label(e)} ${Math.round(r.width)}x${Math.round(r.height)}`] : [];
    });
    if (corners) for (const corner of cornered) {
      const r = corner.getBoundingClientRect(), side = pressSquare(corner, least);
      if (side < least) small.push(`${label(corner)} takes a press in a square of ${side}px at most (its box is ${Math.round(r.width)}x${Math.round(r.height)}, cut along the wheel's rim)`);
    }
    // A box of the right size is not enough when something lies over a part of it. For every control that
    // can be pressed at all (its middle answers for it), the square of the least size round its middle
    // has to be its own as well: asked at the middle of each of that square's four sides, two pixels in,
    // since a browser answers for whole pixels and a box may begin part of the way into one. What answers
    // there may be something laid over the page on purpose (overPage, below); nothing else may, be it
    // another control or a part of the page that only lies there.
    const covered = controls.flatMap((e) => {
      const r = e.getBoundingClientRect(), x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2);
      const own = (x: number, y: number): boolean => e.contains(document.elementFromPoint(x, y));
      if (!onScreen(x, y) || !own(x, y)) return [];
      const reach = least / 2 - 2;
      for (const [dx, dy] of [[-reach, 0], [reach, 0], [0, -reach], [0, reach]]) {
        // not its own to begin with (a control under the least size is told above), off the screen, or
        // scrolled out of sight
        if (x + dx < r.left || x + dx >= r.right || y + dy < r.top || y + dy >= r.bottom) continue;
        if (!onScreen(x + dx, y + dy) || !within(e, x + dx, y + dy)) continue;
        const hit = document.elementFromPoint(x + dx, y + dy);
        if (!hit || e.contains(hit)) continue;
        const control = hit.closest('button, summary, [role="option"], input, a[href]'), other = control ?? hit;
        if (overPage(other, e)) continue;
        // how much of it does answer, pixel by pixel along that line through its middle
        const from = Math.round(dx ? r.left : r.top), to = Math.round(dx ? r.right : r.bottom);
        let can = 0;
        for (let at = from; at < to; at++) if (dx ? own(at, y) : own(x, at)) can++;
        return [`${label(e)} is covered by ${control ? label(control) : named(hit)}: ${can}px of its ${to - from}px can be pressed ${dx ? "across" : "up and down"}, where ${least}px are needed`];
      }
      return [];
    });
    const measured = corners ? [...controls, ...cornered] : controls;
    return {
      coarse, least, checked: measured.length, small, covered,
      among: of ? measured.filter((e) => e.matches(of)).length : 0,
      inSentence: inSentence.map(seen),
    };
  };

  const names: Probes["names"] = () => {
    const problems: string[] = [], showing: string[] = [], beside: string[] = [];
    let boxes = 0;
    for (const box of document.querySelectorAll<HTMLElement>(".fit")) {
      if (!shown(box)) continue;
      boxes++;
      const full = box.querySelector<HTMLElement>(".nm-full")!;
      // a name with a third form keeps its two shorter ones on a box of their own, where the short one would be
      const less = box.querySelector<HTMLElement>(":scope > .fit-less");
      const short = (less ?? box).dataset.short ?? "", shorter = less?.dataset.shorter ?? "";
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
        const needs = lineWidth(box, short);
        if (taken <= 1.5) has = line;
        else {
          [form, has] = [shorter, taken];
          if (needs <= line - taken + 1) problems.push(`BOTH FORMS ${where} "${shorter}" beside "${short}"`);
          if (needs < box.clientWidth - 1.5) problems.push(`SHORTER THAN IT HAS TO BE ${where} "${shorter}" for "${short}" ${room(needs)}`);
        }
      }
      showing.push(whole ? full.textContent! : form);
      // the form that shows has to be whole: after the last one there is only an ellipsis
      const needs = whole ? 0 : lineWidth(box, form);
      if (needs > has + 1) problems.push(`SHORT NAME CUT ${where} "${form}" ${room(needs, has)}`);
      // What follows the name on its line, wherever the name is: the next thing in its row that can be seen
      // and stands on the same line. Its bar in the court-time list, its figures in the seed list, the round
      // in a nation's list, the seed, the tick or the first set on the match card. ("unseeded" is in the
      // row too, but under the name, not on its line.)
      const row = box.closest("li, tr") ?? box.closest("button") ?? box;
      const next = [...row.querySelectorAll("*")].find((e) => {
        if (!(box.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING) || box.contains(e) || !shown(e) || e.closest(".sr-only")) return false;
        const r = e.getBoundingClientRect();
        // on the same line: more than half of the lower of the two is level with the other
        return r.width > 0 && r.height > 0 && Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top) > Math.min(b.height, r.height) / 2;
      });
      if (!next) continue;
      beside.push(`${where} ${named(next)}`);
      const into = b.right - next.getBoundingClientRect().left;
      if (into > 0.5) problems.push(`OVERLAP ${where} "${full.textContent}" runs ${Math.round(into)}px into ${named(next)}`);
    }
    return { boxes, problems, shown: showing, beside };
  };

  const cutText: Probes["cutText"] = () => {
    const found = new Set<string>();
    // the app, and whatever sits beside it on the page: Help, the search
    const roots = new Set([document.querySelector("#app"), ...document.body.children]);
    for (const root of roots) {
      for (const el of root?.querySelectorAll<HTMLElement>("*") ?? []) {
        if (!shown(el) || el.closest(".sr-only, svg")) continue;
        const style = getComputedStyle(el);
        if (el.classList.contains("fit")) {
          // a name box is cut by design when the whole name doesn't fit; its shortest form must not be
          const less = el.querySelector<HTMLElement>(":scope > .fit-less");
          const shortest = less ? less.dataset.shorter! : el.dataset.short ?? "";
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

  const slide: Probes["slide"] = (arcIds, ends = "lifts") => {
    const path = arcIds.map((id) => document.querySelector<SVGGeometryElement>(`.chart path.arc[data-id="${id}"]`)!);
    // A finger is a pointer of its own kind, and while it is down the browser sends every one of its events
    // to the element it came down on, wherever it has got to since: so here they all go to the first arc,
    // with the place the finger is at. The app has to find what is under it from that place.
    const send = (type: string, at: { x: number; y: number }): void => {
      path[0].dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, composed: true, pointerId: 7, pointerType: "touch", isPrimary: true,
        clientX: at.x, clientY: at.y, width: 24, height: 24, buttons: type === "pointerdown" || type === "pointermove" ? 1 : 0,
      }));
    };
    const tenth = (n: number): number => Math.round(n * 10) / 10;
    let at = arcMiddle(path[0]);
    send("pointerdown", at);
    const over = path.map((arc) => {
      at = arcMiddle(arc);
      send("pointermove", at);
      const now = lit(), r = now.tip === null ? null : document.querySelector(".tip")!.getBoundingClientRect();
      return {
        arc: arc.dataset.id!, whose: arc.dataset.occupant ?? "", at: { x: tenth(at.x), y: tenth(at.y) }, ...now,
        above: r && tenth(at.y - r.bottom), top: r && tenth(r.top), high: r && tenth(r.height),
        across: r && r.left <= at.x && at.x <= r.right,
        inside: r && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
      };
    });
    // A finger that lifts, or one whose slide the browser has made a scroll of: it takes the touch away
    // from the page with a pointercancel, and no pointerup follows.
    send(ends === "lifts" ? "pointerup" : "pointercancel", at);
    return { over, lifted: lit() };
  };

  /** Wait until nothing that scrolls is on its way any more: a press on a row brings the wheel back into
   *  view with a scroll that takes a while (showWheel in src/app.ts). */
  const atRest = async (scroller: Element): Promise<void> => {
    for (let last = NaN, still = 0, i = 0; still < 3 && i < 600; i++) {
      await frame();
      still = scroller.scrollTop === last ? still + 1 : 0;
      last = scroller.scrollTop;
    }
  };

  /** What the app itself scrolls, and takes its time over: the stage, or the page in a window too small to
   *  lock (stage.css), back up to the wheel when a player is picked in the list (showWheel in src/app.ts). */
  const scrolledByApp = (): Element[] => [document.querySelector(".stage")!, document.documentElement].filter((e) => e.scrollTop > 0);

  const wheelBack: Probes["wheelBack"] = async () => {
    const scrolled = scrolledByApp();
    for (const e of scrolled) {
      await atRest(e); // the app may be on its way back up already
      e.scrollTo({ top: 0, behavior: "instant" });
    }
    if (scrolled.length) await frames(2);
  };

  /** Whether a point is in sight for an element: inside every box that scrolls or cuts what it holds, from
   *  the element up to the page. A row half scrolled out of its list is not covered there, it is out of
   *  sight there. */
  const within = (e: Element, x: number, y: number): boolean => {
    for (let up = e.parentElement; up && up !== document.documentElement; up = up.parentElement) {
      const style = getComputedStyle(up);
      if (style.overflowX === "visible" && style.overflowY === "visible") continue;
      const r = up.getBoundingClientRect();
      // a whole pixel inside: a box that scrolls may end part of the way into a pixel, and the browser
      // answers for the whole pixel with whatever lies beyond the box
      if (x < r.left + 1 || x > r.right - 1 || y < r.top + 1 || y > r.bottom - 1) return false;
    }
    return true;
  };

  /** Whether one element lies over another on purpose: it is in something that stays put while the page
   *  scrolls under it (fixed: the search, Help; sticky: the lens bar over its list) or that is laid over
   *  the page with a z-index of its own (the draw menu), and the other is not in there with it. */
  const overPage = (over: Element, under: Element): boolean => {
    for (let up: Element | null = over; up && !up.contains(under); up = up.parentElement) {
      const style = getComputedStyle(up);
      if (style.position === "fixed" || style.position === "sticky" || (style.position !== "static" && style.zIndex !== "auto")) return true;
    }
    return false;
  };

  /** The side, in whole pixels, of the largest square in which every point answers for a control: what
   *  takes a press for it, whatever its box is. The box is asked point by point, at whole pixels, which is
   *  what a browser answers for: first on a grid of 32 points each way. A square that comes out two steps
   *  of that grid over the least size is as large as a press needs, and its size is given as found; any
   *  other is measured again pixel by pixel, in the part of the box where the largest squares of the
   *  first pass lie. */
  const pressSquare = (control: Element, least: number): number => {
    const box = control.getBoundingClientRect();
    /** Points `step` apart, `cols` by `rows` of them from (left, top): the largest square of them that all
     *  answer, in points a side, and where the squares within one point of it lie, in points. */
    const largest = (left: number, top: number, cols: number, rows: number, step: number) => {
      const side = Array.from({ length: rows + 1 }, () => new Uint16Array(cols + 1));
      let best = 0;
      for (let row = 1; row <= rows; row++) for (let col = 1; col <= cols; col++) {
        const hit = document.elementFromPoint(Math.round(left + (col - 0.5) * step), Math.round(top + (row - 0.5) * step));
        if (!hit || !control.contains(hit)) continue;
        // a square ends here that is one larger than the smallest of those ending above, before and across
        side[row][col] = 1 + Math.min(side[row - 1][col], side[row][col - 1], side[row - 1][col - 1]);
        best = Math.max(best, side[row][col]);
      }
      const near = { left: cols, top: rows, right: 0, bottom: 0 };
      for (let row = 1; row <= rows; row++) for (let col = 1; col <= cols; col++) {
        const n = side[row][col];
        if (!n || n < best - 1) continue;
        near.left = Math.min(near.left, col - n); near.top = Math.min(near.top, row - n);
        near.right = Math.max(near.right, col); near.bottom = Math.max(near.bottom, row);
      }
      return { best, near };
    };
    const step = Math.max(1, Math.min(box.width, box.height) / 32);
    const rough = largest(box.left, box.top, Math.ceil(box.width / step), Math.ceil(box.height / step), step);
    // between the first and the last point of a square of n points there are n - 1 steps
    const atLeast = (rough.best - 1) * step;
    if (atLeast >= least + 2 * step) return Math.floor(atLeast);
    const { near } = rough.best ? rough : { near: { left: 0, top: 0, right: box.width / step, bottom: box.height / step } };
    const left = Math.floor(Math.max(box.left, box.left + (near.left - 1) * step)) - 1, top = Math.floor(Math.max(box.top, box.top + (near.top - 1) * step)) - 1;
    const right = Math.min(box.right, box.left + (near.right + 1) * step), bottom = Math.min(box.bottom, box.top + (near.bottom + 1) * step);
    return largest(left, top, Math.ceil(right - left), Math.ceil(bottom - top), 1).best;
  };

  /** The parts of the page that have a name of their own. */
  const PARTS: [what: string, selector: string][] = [
    ["the header", '[data-region="header"]'], ["the stage", ".stage"], ["the wheel", ".chart"], ["the side column", ".side"],
    ["the lens bar", '[data-region="lens"]'], ["the card", '[data-region="card"]'], ["the list", '[data-region="list"]'],
    ["the foot", '[data-region="foot"]'],
  ];
  /** What a finding calls an element: a part of the page by its name, anything else by its tag and classes,
   *  what it says (or is labelled, or which arc it is) and the part it is in. */
  const called = (e: Element): string => {
    const part = (el: Element): string | undefined => PARTS.find(([, selector]) => el.matches(selector))?.[0];
    const own = part(e);
    if (own) return own;
    const says = (e.getAttribute("aria-label") || (e.matches("path.arc") ? e.getAttribute("data-id") : seen(e)) || "").slice(0, 24);
    let inside = e.parentElement;
    while (inside && !part(inside)) inside = inside.parentElement;
    return `${named(e)}${says ? ` "${says}"` : ""} in ${inside ? part(inside) : "the page"}`;
  };

  const afresh: Probes["afresh"] = () => {
    // Every element of the page, with its place and size where it shows.
    const all = [...document.body.querySelectorAll("*")];
    const boxes = (): (number[] | null)[] => all.map((e) => {
      if (!shown(e)) return null;
      const r = e.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10);
    });
    const before = boxes();
    // A rule that gives every element something new, which nothing reads: each one's style has to be worked
    // out again, from every rule there is, and the page laid out by the result. Then the rule is taken away
    // and the same happens once more. A style that was right is the same style again, so on a page that was
    // laid out as its styles say, nothing moves: no size changes, nothing is redrawn, the focus and what is
    // scrolled stay where they are. What does move had been left as it was before the page last changed.
    // All of it happens in one go, with no frame between the two measurements: an animation, a transition
    // and a scroll that is on its way move on only when a frame is drawn, so nothing that moves by itself
    // can be taken for something that was left behind.
    const again = document.createElement("style");
    again.textContent = "*{--e2e-afresh:1}";
    for (const act of [() => document.head.append(again), () => again.remove()]) {
      act();
      void document.body.offsetHeight; // worked out now, not at the next frame
    }
    const after = boxes();
    const changed = new Set(all.filter((_, i) => String(before[i]) !== String(after[i])));
    const said = (box: number[] | null): [string, string] =>
      box ? [`${box[2]}px wide`, ` (at ${box[0]}, ${box[1]}, ${box[3]}px high)`] : ["not showing", ""];
    // the outermost ones: whatever is inside an element that changed has moved with it
    const outermost = all.flatMap((e, i) => {
      if (!changed.has(e)) return [];
      for (let up = e.parentElement; up; up = up.parentElement) if (changed.has(up)) return [];
      return [`${called(e)} is ${said(before[i]).join("")}, and ${said(after[i])[0]} once laid out afresh${said(after[i])[1]}`];
    });
    // a fault in a rule for every row of a list is one fault: its first rows say what it is
    return outermost.length > 12 ? [...outermost.slice(0, 12), `and ${outermost.length - 12} more`] : outermost;
  };

  /** What a press at the end of a list is waited for: the scroller, and the redraw the press brings. */
  let ended: { scroller: HTMLElement; redraw: Promise<void> } | null = null;

  const toEnd: Probes["toEnd"] = async (selector) => {
    // What a visitor can scroll: the side column beside the wheel, the stage under it on a tall screen, or
    // the page itself in a window too small to lock (stage.css). Each is one when it holds more than its
    // own height and lets that scroll. The page itself does so unless it is locked (overflow: hidden):
    // scrolling a locked page from a script would be a state nobody can reach.
    const scrolls = (e: Element | null): e is HTMLElement => {
      if (!e || e.scrollHeight <= e.clientHeight + 40) return false;
      const overflow = getComputedStyle(e).overflowY;
      return e === document.scrollingElement ? overflow !== "hidden" && overflow !== "clip" : overflow === "auto" || overflow === "scroll";
    };
    const scroller = [document.querySelector(".side"), document.querySelector(".stage"), document.scrollingElement].find(scrolls);
    if (!scroller) return null;
    // a scroll an earlier press started (back up to the wheel) has to have come to rest first
    await atRest(scroller);
    scroller.scrollTop = 1e6;
    const before = scroller.scrollTop;
    // The last of them that a finger can reach where it is now: its middle is on the screen and its own.
    const middle = (e: Element): { x: number; y: number } => {
      const r = e.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    };
    const control = [...document.querySelectorAll<HTMLElement>(selector)].reverse().find((e) => {
      const { x, y } = middle(e);
      return shown(e) && onScreen(x, y) && e.contains(document.elementFromPoint(x, y));
    });
    if (!control) throw new Error(`nothing that can be pressed at the end of ${named(scroller)}: ${selector}`);
    // the redraw: the app putting new markup into one of its regions
    const redraw = new Promise<void>((done, fail) => {
      const watch = new MutationObserver(() => { watch.disconnect(); done(); });
      watch.observe(document.querySelector("#app")!, { childList: true, subtree: true });
      setTimeout(() => { watch.disconnect(); fail(new Error(`pressing ${selector} redrew nothing`)); }, 5000);
    });
    redraw.catch(() => undefined); // told to whoever asks redrawn(), not to the page as an error nobody caught
    ended = { scroller, redraw };
    return { scroller: named(scroller), before, ...middle(control) };
  };

  const redrawn: Probes["redrawn"] = async () => {
    if (!ended) throw new Error("redrawn() without a toEnd() before it");
    const { scroller, redraw } = ended;
    ended = null;
    await redraw;
    await frames(2); // laid out and painted: a browser that is going to move the scroll position has by now
    return { after: scroller.scrollTop, max: scroller.scrollHeight - scroller.clientHeight };
  };

  window.e2e = { arcMiddle, arcs, targets, names, cutText, wheel, focus, sameAs, focusAfter, frames, lit, slide, afresh, wheelBack, toEnd, redrawn };
}
