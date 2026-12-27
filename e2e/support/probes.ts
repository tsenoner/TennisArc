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
  /** The labels among them that are written straight (outwards along a spoke, or across the centre disc),
   *  and those written along their ring. The rest are the rounds' names at 12 o'clock. */
  spokes: number; rings: number;
  /** Players shown on the wheel by their flag: the country lens writes no names. */
  flags: number;
  /** Players written on the wheel by name. */
  named: number;
  /** The smallest label, in pixels on screen. */
  minFont: number;
  /** Labels that do not fit where they are written, each with its text and its arc. Along a spoke or across
   *  the centre: '"Kecmanović" runs out of its arc (r.0.0.0.0.0.0.1): of its letters' box (52.3 by 9.0px),
   *  the top at its last letter lies outside'. Along its ring: '"Auger-Aliassime" along its ring is 71.0px
   *  long, on a path of 64.0px', '"Mochizuki" along its ring: 5 of its 9 letters are not drawn (they are past
   *  an end of its path)', and letters that are not over the label's arc. And a straight label whose letters
   *  are not on its line: '"Ruud" is 4.6px off the line it is set on'. */
  spilled: string[];
  /** Labels that cannot be read where they are: written upside down, or from right to left. */
  turned: string[];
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
  /** What clips or scrolls sideways and holds something wider than itself, and by how much: "WIDER
   *  div.find-list holds something 60px wider than itself (468px in 408px), and scrolls sideways". The
   *  page, the stage and the side column are asked whatever their overflow, in words of their own. A box
   *  of text that is cut short is not listed here: that is cutText()'s to say, with the text. */
  wider(): string[];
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

  /** What both probes below are made of: one walk over everything on the page that shows. `text` is
   *  whether text is judged too (cutText) or only what is wider than its box (wider). */
  const boxes = (text: boolean): string[] => {
    const found = new Set<string>();
    // The boxes whose lines hold text, each with the place its text has on screen. A piece of text
    // belongs to the nearest box round it that is a box of its own: a letter in bold or a seed is part of
    // its line, and what holds the line is judged, whatever else it holds (a flag, a seed, an icon). Text
    // for a screen reader alone is no text here, and the wheel's drawing is wheel.spec.ts's.
    const lines = new Map<Element, { left: number; top: number; right: number; bottom: number }>();
    const range = document.createRange(), walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      let box = node.parentElement!;
      if (!node.nodeValue!.trim() || box.closest(".sr-only, svg")) continue;
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      if (!range.getClientRects().length) continue; // not laid out: in something hidden
      while (box.parentElement && /^(inline|contents)$/.test(getComputedStyle(box).display)) box = box.parentElement;
      // (nor is what a closed section of Help holds drawn, but Chromium gives it a place all the same)
      if (box.checkVisibility?.() === false) continue;
      const had = lines.get(box);
      lines.set(box, had
        ? { left: Math.min(had.left, r.left), top: Math.min(had.top, r.top), right: Math.max(had.right, r.right), bottom: Math.max(had.bottom, r.bottom) }
        : { left: r.left, top: r.top, right: r.right, bottom: r.bottom });
    }
    const clipsX = (style: CSSStyleDeclaration): boolean => style.overflowX === "hidden" || style.overflowX === "clip";
    // the three that are asked whatever their overflow, in words of their own: beside the wheel the side
    // column is what scrolls and under it the stage is (stage.css), and something too wide in one of them
    // makes the page no wider
    const stage = document.querySelector(".stage"), side = document.querySelector(".side");

    for (const el of document.querySelectorAll<HTMLElement>("*")) {
      if (!shown(el) || el.closest(".sr-only, svg")) continue;
      const style = getComputedStyle(el);
      if (el.classList.contains("fit")) {
        // a name box is cut by design when the whole name doesn't fit; its shortest form must not be
        const { less, short, shorter } = shorterForms(el), shortest = less ? shorter : short, needs = text ? lineWidth(el, shortest) : 0;
        if (needs > el.clientWidth + 1) found.add(`CUT ${named(el)}: its shortest form "${shortest}" (${Math.round(needs)}px in ${el.clientWidth}px)`);
        continue;
      }
      // (the draw's title is cut by design too, and has its own rule below)
      if (el.closest(".fit, .dd-now")) continue;
      const over = el.scrollWidth - el.clientWidth, room = `(${el.scrollWidth}px in ${el.clientWidth}px)`;
      // A box of text is judged by its text. One that holds text in its own lines is, whatever else it
      // holds; so is one that ends its text in an ellipsis, wherever in it the text is. Cut: it clips
      // sideways, with or without an ellipsis, and holds more than it shows. Spilt: it does not clip, and
      // what it holds runs out of it, over whatever is next to it.
      const ofText = lines.has(el) || (style.textOverflow === "ellipsis" && style.overflowX !== "visible" && !!seen(el));
      if (ofText && text) {
        const what = `${named(el)}: "${seen(el).slice(0, 30)}"`;
        if (clipsX(style) && over > 1) found.add(`CUT ${what} ${room}`);
        if (style.overflowX === "visible" && style.display !== "inline" && over > 1) found.add(`SPILLS ${what} ${room}`);
      }
      // Nothing that clips or scrolls sideways may hold something wider than itself: what is past its edge
      // is cut off, or the box scrolls sideways. (A box of text that clips has just been judged, as text.)
      if (el === document.documentElement) {
        if (el.scrollWidth > innerWidth + 1) found.add(`PAGE wider than the screen: ${el.scrollWidth} > ${innerWidth}`);
      } else if (el === stage) {
        if (over > 1) found.add(`STAGE scrolls sideways: ${el.scrollWidth} > ${el.clientWidth}`);
      } else if (el === side) {
        if (over > 1) found.add(`SIDE column holds something wider than itself: ${el.scrollWidth} > ${el.clientWidth}`);
      } else if (style.overflowX !== "visible" && over > 1 && !(ofText && clipsX(style))) {
        // (by design, and the one thing that is: a block of code in Help scrolls sideways where a line of
        // it is longer than the sheet, because a command is not to be wrapped: `.help-body pre`, help.css)
        if (el.matches(".help-body pre") && !clipsX(style)) continue;
        found.add(`WIDER ${named(el)} holds something ${over}px wider than itself ${room}, and ${clipsX(style) ? "cuts it off" : "scrolls sideways"}`);
      }
    }
    if (!text) return [...found];

    // Text that lies outside a box that cuts it off, on any side. The checks above ask a box how wide
    // what it holds is, and a box counts only what it could scroll to: that misses what is past its left
    // edge, and whatever is cut from above or from below. So here each box of text is held against every
    // box that clips it, on the way up the page. A box placed with position: absolute is clipped by the
    // box it is placed in and by those round that one, a fixed one by the screen alone. Where a box
    // scrolls, the text has to be within what can be scrolled to, and the boxes round that one are no
    // longer asked: what they cut is the scroller, not the text.
    const facts = new Map<Element, { x: string; y: string; position: string; places: boolean; placesFixed: boolean }>();
    const fact = (e: Element): { x: string; y: string; position: string; places: boolean; placesFixed: boolean } => {
      let f = facts.get(e);
      if (!f) {
        const s = getComputedStyle(e);
        const placesFixed = s.transform !== "none" || s.filter !== "none" || s.perspective !== "none" ||
          /paint|layout|strict|content/.test(s.contain) || /transform|filter|perspective/.test(s.willChange);
        facts.set(e, f = { x: s.overflowX, y: s.overflowY, position: s.position, places: placesFixed || s.position !== "static", placesFixed });
      }
      return f;
    };
    const page = document.documentElement;
    for (const [holder, place] of lines) {
      if (!shown(holder) || holder.closest(".fit, .dd-now")) continue;
      const what = `${named(holder)}: "${seen(holder).slice(0, 30)}"`;
      const out = (by: number, edge: string, of: string): void => {
        if (by > 1) found.add(`CUT ${what} reaches ${Math.round(by)}px over the ${edge} edge of ${of}`);
      };
      // what is left of the text to see, on the way up: a box that cuts some of it off leaves the boxes
      // round it only the rest to cut
      const at = { ...place };
      let across = true, down = true, via = "static";
      for (let box: Element | null = holder; box && box !== page && (across || down); box = box.parentElement) {
        const f = fact(box);
        if (box !== holder && ((via === "fixed" && !f.placesFixed) || (via === "absolute" && !f.places))) continue;
        via = f.position;
        const r = box.getBoundingClientRect(), left = r.left + box.clientLeft, top = r.top + box.clientTop;
        if (across && f.x !== "visible") {
          if (f.x === "hidden" || f.x === "clip") {
            const right = left + box.clientWidth, of = `${named(box)}, which cuts it off`;
            out(left - at.left, "left", of);
            // (on the right a box of text that clips is asked how much it holds, above: once is enough)
            if (!lines.has(box)) out(at.right - right, "right", of);
            [at.left, at.right] = [Math.max(at.left, left), Math.min(at.right, right)];
          } else {
            const start = left - box.scrollLeft, of = `what ${named(box)} can be scrolled to`;
            out(start - at.left, "left", of);
            out(at.right - (start + box.scrollWidth), "right", of);
            across = false;
          }
        }
        if (down && f.y !== "visible") {
          if (f.y === "hidden" || f.y === "clip") {
            const bottom = top + box.clientHeight, of = `${named(box)}, which cuts it off`;
            out(top - at.top, "top", of);
            out(at.bottom - bottom, "bottom", of);
            [at.top, at.bottom] = [Math.max(at.top, top), Math.min(at.bottom, bottom)];
          } else {
            const start = top - box.scrollTop, of = `what ${named(box)} can be scrolled to`;
            out(start - at.top, "top", of);
            out(at.bottom - (start + box.scrollHeight), "bottom", of);
            down = false;
          }
        }
      }
      // and the screen: a page that is locked shows what is on it and nothing else (base.css); one that
      // scrolls, as far as it scrolls
      const locked = fact(page).x !== "visible", of = locked ? "the screen" : "what the page can be scrolled to";
      if (across) {
        out((locked ? 0 : -scrollX) - at.left, "left", of);
        out(at.right - (locked ? page.clientWidth : page.scrollWidth - scrollX), "right", of);
      }
      if (down) {
        out((locked ? 0 : -scrollY) - at.top, "top", of);
        out(at.bottom - (locked ? page.clientHeight : page.scrollHeight - scrollY), "bottom", of);
      }
    }
    const title = document.querySelector<HTMLElement>(".dd-now");
    if (title?.clientHeight && title.querySelector(".nm-short")!.scrollWidth > title.clientWidth + 1) found.add("CUT the draw's title");
    return [...found];
  };

  const wider: Probes["wider"] = () => boxes(false);
  const cutText: Probes["cutText"] = () => boxes(true);

  const wheel: Probes["wheel"] = () => {
    const chart = document.querySelector<HTMLElement>(".chart")!, svg = chart.querySelector<SVGSVGElement>(":scope > svg")!;
    const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
    const texts = [...svg.querySelectorAll<SVGTextElement>("text")];
    const spilled: string[] = [], turned: string[] = [];
    let spokes = 0, rings = 0;
    // How much of a line of type counts as its letters, above and below the line through the middle of its
    // box, as a share of the type's size: 0.36 is a capital letter or a digit (they are 0.70 to 0.73 of the
    // size high in the faces the suite draws in, and the labels are set with their middle on the line). The
    // box a browser gives for the line is higher, 1.04 to 1.26 of the size, with room for the tails of g and y
    // and for accents over capitals, and that box does not fit in the app as it is: a label's size is the
    // width of its arc at the label's middle (arc-label.ts), and towards the centre of the wheel an arc gets
    // narrower. The tightest label of all has 0.42 of its size either side of its line at the end nearer
    // the centre (a time in the outermost ring a phone writes on, in the draw not yet played), so tails and
    // accents are not counted.
    const LETTERS = 0.36;
    // Whether a point lies in an arc's own shape. Its shape, because the thick outline of a match in play next
    // to it takes a press two pixels into its neighbours. Chromium says no for some points that are in it:
    // those in a band two millionths of a pixel thin just above the level of a place where two pieces of the
    // curve of an outline meet. The level line through the middle of the centre disc is such a place, the
    // final's time is written along exactly that line, and whether the sums put its end in the band depends
    // on where on the screen the wheel is. So a point found outside is asked about again a thousandth of a
    // pixel lower.
    const within = (arc: SVGGeometryElement, at: DOMPoint): boolean =>
      arc.isPointInFill(at) || arc.isPointInFill(new DOMPoint(at.x, at.y + 0.001));
    for (const text of texts) {
      // a round's name stands in the opening at 12 o'clock, over no arc
      if (!text.classList.contains("arc-label")) continue;
      const said = `"${text.textContent}"`, toScreen = text.getScreenCTM()!, whose = text.dataset.occupant;
      // The arc a label is on is the one under its middle. A label that says whose arc it is on has to be on
      // an arc of theirs (the final's time in the centre says nobody's).
      const arcUnder = (x: number, y: number): { arc: SVGGeometryElement | null; under: Element | null } => {
        const at = new DOMPoint(x, y).matrixTransform(toScreen), under = document.elementFromPoint(at.x, at.y);
        return { arc: under instanceof SVGGeometryElement && under.matches("path.arc") && (!whose || under.dataset.occupant === whose) ? under : null, under };
      };
      const along = text.querySelector("textPath")?.getAttribute("href");
      const path = along ? svg.querySelector<SVGPathElement>(along) : null;
      if (path) {
        // A label along its ring is set on a path of exactly the room it has, from its middle. A letter whose
        // middle is past an end of the path is not drawn at all: Chromium still counts it, with a box of no
        // size, and WebKit counts only the letters it drew.
        rings++;
        const room = path.getTotalLength(), needs = text.getComputedTextLength();
        if (needs > room + 0.5) spilled.push(`${said} along its ring is ${needs.toFixed(1)}px long, on a path of ${room.toFixed(1)}px`);
        const letters = text.textContent!, drawn: number[] = [];
        for (let i = 0; i < text.getNumberOfChars(); i++) {
          const box = text.getExtentOfChar(i);
          if (box.width > 0 || box.height > 0) drawn.push(i);
        }
        if (drawn.length < letters.length)
          spilled.push(`${said} along its ring: ${letters.length - drawn.length} of its ${letters.length} letters are not drawn (they are past an end of its path)`);
        if (!drawn.length) continue;
        const middle = path.getPointAtLength(room / 2), { arc, under } = arcUnder(middle.x, middle.y);
        if (!arc) { spilled.push(`${said} along its ring is not over its arc, but over ${under ? named(under) : "nothing"}`); continue; }
        // Every letter that is drawn has to be over that arc: the point of its line half way between where
        // the letter begins and where it ends. (Whether the letters stand on their line or beside it is seen
        // on the straight labels alone: for a letter on a curve WebKit gives the same box either way.)
        const toArc = arc.getScreenCTM()!.inverse().multiply(toScreen);
        const off = drawn.filter((i) => {
          const from = text.getStartPositionOfChar(i), to = text.getEndPositionOfChar(i);
          return !within(arc, new DOMPoint((from.x + to.x) / 2, (from.y + to.y) / 2).matrixTransform(toArc));
        });
        if (off.length)
          spilled.push(`${said} along its ring: ${off.length} of its ${letters.length} letters are not over its arc (${arc.dataset.id}), "${letters[off[0]]}" (letter ${off[0] + 1}) the first of them`);
        // And it has to read from left to right: on the lower half of the wheel a label runs the other way
        // round its ring for that. Letters stand upright on the line they follow, so one that runs
        // leftwards is upside down as well.
        const first = text.getStartPositionOfChar(drawn[0]), last = text.getEndPositionOfChar(drawn[drawn.length - 1]);
        const from = new DOMPoint(first.x, first.y).matrixTransform(toScreen), to = new DOMPoint(last.x, last.y).matrixTransform(toScreen);
        if (to.x <= from.x)
          turned.push(`${said} along its ring runs from right to left, upside down: its last letter ends ${(from.x - to.x).toFixed(1)}px to the left of where its first begins (${arc.dataset.id})`);
        continue;
      }
      // Any other label is written straight, from its middle: outwards along a spoke through the middle of
      // its arc, or across the centre disc (arc-label.ts). Nothing cuts it, so one that is too long lies over
      // the next ring, and one that is off its line over the arc beside it. So the box of its letters has to
      // be over its arc: its four corners, and the two ends of the line through its middle (an arc bends, and
      // where it bends towards the label the middle of an end is the first of it to leave). The ends are taken
      // half a pixel in, the same half pixel a label along its ring is allowed.
      spokes++;
      const box = text.getBBox(), line = box.y + box.height / 2, reach = LETTERS * parseFloat(getComputedStyle(text).fontSize);
      const { arc, under } = arcUnder(box.x + box.width / 2, line);
      if (!arc) spilled.push(`${said} is not over its arc, but over ${under ? named(under) : "nothing"}`);
      else {
        const toArc = arc.getScreenCTM()!.inverse().multiply(toScreen);
        const outside = [["first", box.x + 0.5], ["last", box.x + box.width - 0.5]].flatMap(([letter, x]) =>
          [["top", line - reach], ["middle", line], ["foot", line + reach]]
            .filter(([, y]) => !within(arc, new DOMPoint(x as number, y as number).matrixTransform(toArc)))
            .map(([part]) => `the ${part} at its ${letter} letter`));
        if (outside.length)
          spilled.push(`${said} runs out of its arc (${arc.dataset.id}): of its letters' box (${box.width.toFixed(1)} by ${(2 * reach).toFixed(1)}px), ${outside.join(", ")} ${outside.length > 1 ? "lie" : "lies"} outside`);
      }
      // Its letters stand half above and half below the line the label is set on, which runs through the
      // middle of its arc (wheel.css: without dominant-baseline they stand on top of that line, a third of
      // their size off the middle, and on a wide arc they are still over it). Chromium rounds a face's
      // heights to whole pixels, which puts the middle of the box up to 0.2px off.
      const set = Number(text.getAttribute("y") ?? 0);
      if (Math.abs(line - set) > 1)
        spilled.push(`${said} is ${Math.abs(line - set).toFixed(1)}px off the line it is set on: the middle of its letters is at ${line.toFixed(1)}, the line at ${set.toFixed(1)}${arc ? ` (${arc.dataset.id})` : ""}`);
      // The app turns a label on the left half of the wheel round, to be read towards the centre: without
      // that it would stand on its head. On the screen a label has to run rightwards, with its letters' tops up.
      if (toScreen.a <= 0 || toScreen.d <= 0)
        turned.push(`${said} is written upside down: it runs at ${Math.round(Math.atan2(toScreen.b, toScreen.a) * 180 / Math.PI)}° on the screen, where 0° is from left to right${arc ? ` (${arc.dataset.id})` : ""}`);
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
      labels: texts.length, spokes, rings, flags: svg.querySelectorAll("image.arc-flag").length,
      named: new Set([...svg.querySelectorAll<SVGElement>("text.arc-label[data-occupant]")].map((t) => t.dataset.occupant)).size,
      minFont: Math.min(...texts.map((t) => parseFloat(getComputedStyle(t).fontSize) * scale)),
      spilled, turned,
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

  window.e2e = { arcMiddle, arcs, targets, names, cutText, wider, lineWidth, wheel, focus, sameAs, focusAfter, frames, lit, slide, afresh, pressAtEnd };
}
