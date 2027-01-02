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
   *  button.help "Help": 28px of its 44px can be pressed across, where 44px are needed'. And controls that
   *  take no press at all where they show: 'a.brand "TennisArc home" takes no press at its middle:
   *  header.controls answers there'. */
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
  /** Players written on the wheel by name. (A time is no name: it carries the player the ratings expect
   *  on its arc, and is not counted.) */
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
  /** What is written on the wheel and cannot be seen there: '"Sinner" is not painted: it is not displayed,
   *  or hidden, or fully transparent, or something it is in is', '"Sinner" is not painted: its letters
   *  have no fill, or a fully transparent one', '"Sinner" is painted under the arcs: it comes before them
   *  in the drawing, and what comes later is painted over it'. The rounds' names, the
   *  flags and the pill at the centre are asked as the labels are. Whether its colour can be told from
   *  the arc's is not asked. */
  unseen: string[];
  /** Labels that are no form of the name of the player whose arc they are on: '"Kecmanović" is on an arc
   *  of Nuno Borges, and is no form of that name'. Asked only where the names were given. */
  misnamed: string[];
  /** The largest label of each kind, in pixels on screen; 0 where the wheel has none of that kind. */
  largest: { spokes: number; rings: number };
  /** The pill at the centre of the wheel, which names a finished draw's champion: what it says, and how far
   *  its middle is from the middle of the wheel, in pixels. Null where the wheel has none. */
  pill: { says: string; off: number } | null;
}
export interface FocusReport {
  /** What has the keyboard focus: "BODY" when nothing has, and ending in " HIDDEN" when it can't be seen. */
  on: string;
  /** Whether the control that was pressed is still on screen and can be pressed, and whether it has the focus. */
  there: boolean; back: boolean;
  /** Whether the focus is on the landing place that was asked about. */
  landed: boolean;
  /** Whether what has the focus shows that it has: an outline of its own, or for the wheel the double
   *  line on the arc its keys are on. */
  ring: boolean;
}
export interface LitReport {
  /** What the tip says, or null when it is not showing. */
  tip: string | null;
  /** The players whose path through the wheel is lit, by id, and whether every other arc has stepped back:
   *  is drawn fainter than any arc that is lit (than full strength, when none is). */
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

/** Where the tip is on screen, and whether all of it is on the screen. */
export interface TipBox { left: number; top: number; right: number; bottom: number; height: number; inside: boolean }

export interface Probes {
  /** What a finding calls an element: its tag and classes, "button.row.lb-row". */
  named(e: Element): string;
  /** A control by its name and what it says or is labelled: 'button.icon-btn.card-close "Close match"'. */
  label(e: Element): string;
  /** The middle of an arc on screen: half way round it and half way through its ring. */
  arcMiddle(arc: SVGGeometryElement): { x: number; y: number };
  arcs(): ArcReport;
  /** `of`: a selector for the controls this state of the page is about (the links of the tournament browser, the
   *  search's suggestions), so that a test can see they were among those measured. `corners`: measure the
   *  wheel's corners too, by what takes a press for each. */
  targets(of: string, corners: boolean): TargetReport;
  /** `within`: one part of the page (a card, a single name) to be asked about alone. The names in it are
   *  judged, and held against what else is in it. */
  names(within?: ParentNode): NameReport;
  /** The forms a name box can show, longest first: the whole name, the short one and, where there is a
   *  third, the shorter one. */
  forms(box: HTMLElement): string[];
  /** `within`: one part of the page (the tournament browser) to be swept alone. */
  cutText(within?: ParentNode): string[];
  /** What clips or scrolls sideways and holds something wider than itself, and by how much: "WIDER
   *  div.find-list holds something 60px wider than itself (468px in 408px), and scrolls sideways". The
   *  page, the stage and the side column are asked whatever their overflow, in words of their own. A box
   *  of text that is cut short is not listed here: that is cutText()'s to say, with the text. */
  wider(within?: ParentNode): string[];
  /** How wide a text would be on one line, in the type of the element it is in. */
  lineWidth(inside: Element, text: string): number;
  /** `letters`: whether this browser says where the letters of a label along its ring stand (Chromium
   *  does; WebKit gives the same boxes for them wherever they stand). `names`: the players by id, where the
   *  wheel writes their names, to hold each label against the player whose arc it is on. */
  wheel(ask?: { letters?: boolean; names?: Readonly<Record<string, string>> }): WheelReport;
  /** The part of wheel() that is about the drawing alone: its square, its scale, how far the arcs stop short
   *  of the square, and how many there are. For a test that asks this in every state of the page, and has no
   *  use for a look at every label each time. */
  drawn(): Pick<WheelReport, "px" | "scale" | "short" | "arcs">;
  /** What makes a control the same one after the page is redrawn, as a selector: the region it is in, and
   *  its data-key or, without one, everything it is wired to. This is the app's own rule (identity() and
   *  paint() in src/app.ts), written out again here so that the app can be held to it. */
  sameAs(control: Element): string;
  /** Where the keyboard is, for a control pressed before a redraw (its sameAs) and, where the focus is
   *  promised to something else, a selector for that landing place. */
  focusAfter(same: string, landing: string | null): FocusReport;
  frames(n: number): Promise<void>;
  /** Wait for the page to come to rest after a press: laid out and painted, and a scroll the app has
   *  started over (back up to the wheel when a row is picked), which it is once everything that scrolls has
   *  been in one place for three frames. It is given 15 seconds; a page still on its way then is an error
   *  that says where it had got to. */
  rested(): Promise<void>;
  /** How far the stage and the page are scrolled, in words. With the wheel's box on the page, that is
   *  where the wheel is on the screen. */
  scrolled(): string;
  /** What the wheel shows of the pointer or the pin: the tip, and the lit path. */
  lit(): LitReport;
  /** What a picked row, or the choice taken in a switch, has written in the colour of its own ground:
   *  itself or a span in it, by name. It inverts ink and ground, and all of it has to. */
  inGround(row: Element): string[];
  /** Where the tip is; null when none shows. */
  tipBox(): TipBox | null;
  /** Slide a finger across the wheel: down on the first of these arcs, over each of them in turn, and then
   *  up, or cancelled, as a touch is when the browser makes a scroll of it. */
  slide(arcIds: string[], ends?: "lifts" | "is cancelled"): FingerReport;
  /** Have the browser work the page out again from nothing, and say which elements are then somewhere else
   *  or another size: "the side column is 640px wide (at 90, 784, 1083.4px high), and 804px wide once laid
   *  out afresh (at 8, 784, 684.8px high)". Every element that shows is compared, and the outermost ones
   *  that changed are listed: what is inside one of them moved with it and is not judged. Nothing, on a
   *  page that was laid out as its styles say. Afterwards the page IS laid out as its styles say. */
  afresh(): string[];
  /** The side column as the browser has it now: how wide, to the pixel, and whether it holds a card. Asked
   *  before anything lays the page out again, it tells a column left in a stale layout (README, Known
   *  findings, 7) from one that is as its styles say. */
  sideColumn(): { width: number; card: boolean };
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
   *  visibility: hidden keeps its box and cannot be pressed, a tip faded to nothing is no tip, and what a
   *  closed section of Help holds is not drawn, though Chromium gives it a place all the same. */
  const shown = (e: Element): boolean => e.getClientRects().length > 0 && e.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  const frame = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => done()));
  const frames = async (n: number): Promise<void> => { for (let i = 0; i < n; i++) await frame(); };
  const onScreen = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < innerWidth && y < innerHeight;
  const tenth = (n: number): number => Math.round(n * 10) / 10;
  /** Whether an overflow cuts off what does not fit (the other values that are not "visible" scroll). */
  const clips = (overflow: string): boolean => overflow === "hidden" || overflow === "clip";
  /** A list of findings that one fault in a rule for every row or label would fill: its first twelve say
   *  what the fault is. */
  const firstFew = (all: string[]): string[] => (all.length > 12 ? [...all.slice(0, 12), `and ${all.length - 12} more`] : all);
  const named: Probes["named"] = (e) =>
    `${e.tagName.toLowerCase()}${(e.getAttribute("class") ?? "").trim().split(/\s+/).filter(Boolean).map((c) => `.${c}`).join("")}`;
  const label: Probes["label"] = (e) => `${named(e)} "${(e.getAttribute("aria-label") || e.textContent!.trim()).slice(0, 24)}"`;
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
  /** How high the letters of a line are in the type of an element: the box a browser gives a run of text,
   *  which is the type's own and not the line's (a name box is 1.45 of its type high, its letters about
   *  1.2). `known` keeps what one look at the page has measured, by type: a list has one for all its names. */
  const lettersHigh = (inside: Element, known: Map<string, number>): number => {
    const style = getComputedStyle(inside), type = `${style.fontFamily} ${style.fontWeight} ${style.fontSize}`;
    let high = known.get(type);
    if (high === undefined) {
      const probe = document.createElement("span"), run = document.createRange();
      probe.textContent = "Ág";
      probe.style.cssText = "position:absolute;visibility:hidden;white-space:nowrap";
      inside.append(probe);
      run.selectNodeContents(probe.firstChild!);
      known.set(type, high = run.getBoundingClientRect().height);
      probe.remove();
    }
    return high;
  };

  /** Where a piece of text is on screen: the box of its letters. */
  type Place = { left: number; top: number; right: number; bottom: number };
  /** Where a name box has its name: on its one line, from its left edge, as high as its letters are and
   *  half way down the box (base.css: every form of a name is set on the middle of that line). A box is
   *  as wide as its whole name at most, so its right edge is given as far as the box goes. */
  const nameAt = (box: Element, known: Map<string, number>): Place => {
    const b = box.getBoundingClientRect(), high = Math.min(b.height, lettersHigh(box, known)), top = b.top + (b.height - high) / 2;
    return { left: b.left, top, right: b.right, bottom: top + high };
  };
  /** One look at the page for text that lies outside a box that cuts it off, on any side. A box can be
   *  asked how wide what it holds is, and it counts only what it could scroll to: that misses what is past
   *  its left edge, and whatever is cut from above or from below. So a piece of text is held against every
   *  box that clips it, on the way up the page. A box placed with position: absolute is clipped by the box
   *  it is placed in and by those round that one, a fixed one by the screen alone. Where a box scrolls, the
   *  text has to be within what can be scrolled to, and the boxes round that one are no longer asked: what
   *  they cut is the scroller, not the text.
   *  Gives the way to ask: for a text at `place` in `holder`, every edge it reaches over, as "reaches 21px
   *  over the left edge of button.row, which cuts it off". `own`: whether the holder itself is asked (a name
   *  box cuts its own name by design, and is not). `right`: whether a box that cuts is asked about its right
   *  edge too (a box of text that clips is asked how much it holds instead, and a name has the rule for
   *  its width). */
  const cutOff = (): ((place: Place, holder: Element, own: boolean, right: (box: Element) => boolean) => string[]) => {
    type Fact = { x: string; y: string; position: string; places: boolean; placesFixed: boolean };
    const facts = new Map<Element, Fact>();
    const fact = (e: Element): Fact => {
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
    return (place, holder, own, right) => {
      const over: string[] = [];
      const out = (by: number, edge: string, of: string): void => {
        if (by > 1) over.push(`reaches ${Math.round(by)}px over the ${edge} edge of ${of}`);
      };
      // what is left of the text to see, on the way up: a box that cuts some of it off leaves the boxes
      // round it only the rest to cut
      const at = { ...place };
      let across = true, down = true, via = "static";
      for (let box: Element | null = holder; box && box !== page && (across || down); box = box.parentElement) {
        const f = fact(box);
        if (box !== holder && ((via === "fixed" && !f.placesFixed) || (via === "absolute" && !f.places))) continue;
        via = f.position;
        if (box === holder && !own) continue;
        // (a box that neither cuts nor scrolls what is still asked about has no edge to hold the text against)
        if ((!across || f.x === "visible") && (!down || f.y === "visible")) continue;
        const r = box.getBoundingClientRect(), left = r.left + box.clientLeft, top = r.top + box.clientTop;
        if (across && f.x !== "visible") {
          if (clips(f.x)) {
            const end = left + box.clientWidth, of = `${named(box)}, which cuts it off`;
            out(left - at.left, "left", of);
            if (right(box)) out(at.right - end, "right", of);
            [at.left, at.right] = [Math.max(at.left, left), Math.min(at.right, end)];
          } else {
            const start = left - box.scrollLeft, of = `what ${named(box)} can be scrolled to`;
            out(start - at.left, "left", of);
            out(at.right - (start + box.scrollWidth), "right", of);
            across = false;
          }
        }
        if (down && f.y !== "visible") {
          if (clips(f.y)) {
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
      return over;
    };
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

  const targets: Probes["targets"] = (of, corners) => {
    // The app's own rule (--tap in base.css): 44px under a finger. Under a pointer it is what WCAG 2.5.8
    // asks of any control, 24px. Both are for the width as much as the height: a finger misses a narrow
    // control as easily as a low one.
    const coarse = matchMedia("(pointer: coarse)").matches;
    const least = coarse ? 44 : 24;
    // What is pressed: every button, a section of Help (its <summary>), a search suggestion, a text field,
    // and a link that is a box of its own (the mark that leads home, the way to a match's page on a card).
    // A link in a sentence is left out, as WCAG leaves it out: its size is its line's. An arc is no control
    // of a set size: the first test of behaviour.spec.ts is about pressing one.
    const CONTROLS = 'button, summary, [role="option"], input, a[href]';
    const all = [...document.querySelectorAll<HTMLElement>(CONTROLS)].filter(shown);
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
    // A box of the right size is not enough when something lies over it, or over a part of it. A control's
    // middle has to answer for it, and the square of the least size round its middle has to be its own as
    // well: asked at the middle of each of that square's four sides, two pixels in,
    // since a browser answers for whole pixels and a box may begin part of the way into one. What answers
    // there may be one of the things the app lays over the page on purpose (OVERLAYS, below); nothing else
    // may, be it another control or a part of the page that only lies there.
    const covered = controls.flatMap((e) => {
      const r = e.getBoundingClientRect(), x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2);
      const own = (x: number, y: number): boolean => e.contains(document.elementFromPoint(x, y));
      // its middle first: a control that something lies right over takes no press at all
      if (!onScreen(x, y) || !inSight(e, x, y)) return [];
      if (!own(x, y)) {
        const hit = document.elementFromPoint(x, y)!, control = hit.closest(CONTROLS);
        return overPage(control ?? hit, e, y) ? [] : [`${label(e)} takes no press at its middle: ${control ? label(control) : named(hit)} answers there`];
      }
      const reach = least / 2 - 2;
      for (const [dx, dy] of [[-reach, 0], [reach, 0], [0, -reach], [0, reach]]) {
        // not its own to begin with (a control under the least size is told above), off the screen, or
        // scrolled out of sight
        if (x + dx < r.left || x + dx >= r.right || y + dy < r.top || y + dy >= r.bottom) continue;
        if (!onScreen(x + dx, y + dy) || !inSight(e, x + dx, y + dy)) continue;
        const hit = document.elementFromPoint(x + dx, y + dy);
        if (!hit || e.contains(hit)) continue;
        const control = hit.closest(CONTROLS), other = control ?? hit;
        if (overPage(other, e, y + dy)) continue;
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
      among: measured.filter((e) => e.matches(of)).length,
      inSentence: inSentence.map(seen),
    };
  };

  /** The forms a name box falls back to when the whole name doesn't fit: the short one and, where there is
   *  a third, the shorter one ("" where there is none), with the box that holds those two. */
  const shorterForms = (box: HTMLElement): { less: HTMLElement | null; short: string; shorter: string } => {
    // a name with a third form keeps its two shorter ones on a box of their own, where the short one would be
    const less = box.querySelector<HTMLElement>(":scope > .fit-less");
    return { less, short: (less ?? box).dataset.short ?? "", shorter: less?.dataset.shorter ?? "" };
  };

  const forms: Probes["forms"] = (box) => {
    const { short, shorter } = shorterForms(box);
    return [box.querySelector(".nm-full")!.textContent!, short, shorter].filter(Boolean);
  };

  const names: Probes["names"] = (within = document) => {
    const problems: string[] = [], showing: string[] = [], beside: NameReport["beside"] = [];
    const reaches = cutOff(), typeHigh = new Map<string, number>();
    for (const box of within.querySelectorAll<HTMLElement>(".fit")) {
      if (!shown(box)) continue;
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
      // That was its width, which its own box cuts by design. Nothing round that box may cut the name: at
      // the left, from above, from below, or at the right short of where the form on show ends.
      // (in its height its own box is asked too: one lower than its letters cuts them from above and below)
      const high = lettersHigh(box, typeHigh);
      if (b.height < high - 1) problems.push(`NAME CUT ${where} "${whole ? full.textContent : form}" is ${high.toFixed(1)}px high, in a box of its own ${b.height.toFixed(1)}px high`);
      const at = nameAt(box, typeHigh);
      at.right = at.left + Math.min(b.width, whole ? f.width : needs);
      for (const edge of reaches(at, box, false, () => true)) problems.push(`NAME CUT ${where} "${whole ? full.textContent : form}" ${edge}`);
      // What stands after the name on its line, wherever the name is: everything later in its row that can
      // be seen and is level with it. Its bar and its time in the court-time list, its figures in the seed
      // list, the round in a nation's list; on the match card the seed, the serve mark and the tick, which
      // move with the name, and then every set and the points, which do not. ("unseeded" is in the row
      // too, but under the name, not on its line.) The name may not reach into any of them, and the one it
      // reaches furthest into is the one named.
      const row = box.closest("li, tr") ?? box.closest("button") ?? box;
      /** What is in the row on the name's line, on one side of the name: later in the row, or earlier. */
      const level = (side: number): Element[] => [...row.querySelectorAll("*")].filter((e) => {
        if (!within.contains(e) || !(box.compareDocumentPosition(e) & side) || box.contains(e) || e.contains(box)) return false;
        if (!shown(e) || e.closest(".sr-only")) return false;
        // another name box is held against as the box it is, not by what is in it: the form it does not
        // show is wrapped out of sight there, a line lower, where the next line of the row may be (a Grand
        // Slam's name over its champion's, in the tournament browser)
        const inBox = e.closest(".fit");
        if (inBox && inBox !== e) return false;
        const r = e.getBoundingClientRect();
        // on the same line: more than half of the lower of the two is level with the other
        return r.width > 0 && r.height > 0 && Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top) > Math.min(b.height, r.height) / 2;
      });
      const after = level(Node.DOCUMENT_POSITION_FOLLOWING);
      beside.push({ name: full.textContent!, row: where, after: after.map(named) });
      let into = 0.5, worst: Element | null = null;
      for (const e of after) {
        const reach = b.right - e.getBoundingClientRect().left;
        if (reach > into) [into, worst] = [reach, e];
      }
      if (worst) problems.push(`OVERLAP ${where} "${full.textContent}" runs ${Math.round(into)}px into ${named(worst)}`);
      // And what stands before it on its line, a flag or a rank, may not lie over the name: over any of
      // it, from where it begins to where the form on show ends.
      [into, worst] = [0.5, null];
      for (const e of level(Node.DOCUMENT_POSITION_PRECEDING)) {
        const r = e.getBoundingClientRect(), over = Math.min(r.right, at.right) - Math.max(r.left, at.left);
        if (over > into) [into, worst] = [over, e];
      }
      if (worst) problems.push(`OVERLAP ${where} "${full.textContent}" has ${named(worst)} lying over ${Math.round(into)}px of it`);
    }
    return { boxes: beside.length, problems, shown: showing, beside };
  };

  /** What both probes below are made of: one walk over everything on the page that shows, or over everything
   *  in one part of it (`within`). `text` is whether text is judged too (cutText) or only what is wider than
   *  its box (wider). */
  const boxes = (text: boolean, within: ParentNode = document): string[] => {
    const found = new Set<string>();
    // The boxes whose lines hold text, each with the place its text has on screen. A piece of text
    // belongs to the nearest box round it that is a box of its own: a letter in bold or a seed is part of
    // its line, and what holds the line is judged, whatever else it holds (a flag, a seed, an icon). Text
    // for a screen reader alone is no text here, and the wheel's drawing is wheel.spec.ts's.
    const lines = new Map<Element, Place>();
    const range = document.createRange(), walk = document.createTreeWalker(within === document ? document.body : within as Node, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      let box = node.parentElement!;
      if (!node.nodeValue!.trim() || box.closest(".sr-only, svg")) continue;
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      if (!range.getClientRects().length) continue; // not laid out: in something hidden
      while (box.parentElement && /^(inline|contents)$/.test(getComputedStyle(box).display)) box = box.parentElement;
      if (!shown(box)) continue;
      const had = lines.get(box);
      lines.set(box, had
        ? { left: Math.min(had.left, r.left), top: Math.min(had.top, r.top), right: Math.max(had.right, r.right), bottom: Math.max(had.bottom, r.bottom) }
        : { left: r.left, top: r.top, right: r.right, bottom: r.bottom });
    }
    const clipsX = (style: CSSStyleDeclaration): boolean => clips(style.overflowX);
    // the boxes that cut their own text by design, each by what a finding calls it: the name boxes, and
    // the draw's title
    const cutByDesign = new Map<Element, string>(), typeHigh = new Map<string, number>();
    /** A box of text, as a finding names it. */
    const what = (e: Element): string => `${named(e)}: "${seen(e).slice(0, 30)}"`;
    // the three that are asked whatever their overflow, in words of their own: beside the wheel the side
    // column is what scrolls and under it the stage is (stage.css), and something too wide in one of them
    // makes the page no wider
    const stage = document.querySelector(".stage"), side = document.querySelector(".side");

    for (const el of within.querySelectorAll<HTMLElement>("*")) {
      if (el.closest(".sr-only, svg") || !shown(el)) continue;
      const style = getComputedStyle(el);
      if (el.classList.contains("fit")) {
        // a name box is cut by design when the whole name doesn't fit; its shortest form must not be
        const { less, short, shorter } = shorterForms(el), shortest = less ? shorter : short, needs = text ? lineWidth(el, shortest) : 0;
        if (needs > el.clientWidth + 1) found.add(`CUT ${named(el)}: its shortest form "${shortest}" (${Math.round(needs)}px in ${el.clientWidth}px)`);
        if (text) cutByDesign.set(el, what(el));
        continue;
      }
      // (the draw's title is cut by design too, and has its own rule below)
      if (text && el.classList.contains("dd-now")) cutByDesign.set(el, "the draw's title");
      if (el.closest(".fit, .dd-now")) continue;
      const over = el.scrollWidth - el.clientWidth, room = `(${el.scrollWidth}px in ${el.clientWidth}px)`;
      // A box of text is judged by its text. One that holds text in its own lines is, whatever else it
      // holds; so is one that ends its text in an ellipsis, wherever in it the text is. Cut: it clips
      // sideways, with or without an ellipsis, and holds more than it shows. Spilt: it does not clip, and
      // what it holds runs out of it, over whatever is next to it.
      const ofText = lines.has(el) || (style.textOverflow === "ellipsis" && style.overflowX !== "visible" && !!seen(el));
      if (ofText && text) {
        if (clipsX(style) && over > 1) found.add(`CUT ${what(el)} ${room}`);
        if (style.overflowX === "visible" && style.display !== "inline" && over > 1) found.add(`SPILLS ${what(el)} ${room}`);
      }
      // Nothing that clips or scrolls sideways may hold something wider than itself: what is past its edge
      // is cut off, or the box scrolls sideways. (A box of text that clips has just been judged, as text.)
      if (el === document.documentElement) {
        if (el.scrollWidth > innerWidth) found.add(`PAGE wider than the screen: ${el.scrollWidth} > ${innerWidth}`);
      } else if (el === stage) {
        if (over > 0) found.add(`STAGE scrolls sideways: ${el.scrollWidth} > ${el.clientWidth}`);
      } else if (el === side) {
        if (over > 0) found.add(`SIDE column holds something wider than itself: ${el.scrollWidth} > ${el.clientWidth}`);
      } else if (style.overflowX !== "visible" && over > 1 && !(ofText && clipsX(style))) {
        // (by design, and the two things that are: a block of code in Help scrolls sideways where a line of
        // it is longer than the sheet, because a command is not to be wrapped: `.help-body pre`, help.css;
        // and the tournament browser's rail of years is a line to be scrolled along: `.tb-rail`, browser.css)
        if (el.matches(".help-body pre, .tb-rail") && !clipsX(style)) continue;
        found.add(`WIDER ${named(el)} holds something ${over}px wider than itself ${room}, and ${clipsX(style) ? "cuts it off" : "scrolls sideways"}`);
      }
    }
    if (!text) return [...found];

    // Text that lies outside a box that cuts it off, on any side: each box of text is held against every
    // box that clips it, on the way up the page (cutOff, above). On the right a box of text that clips has
    // been asked how much it holds: once is enough.
    const reaches = cutOff();
    for (const [holder, place] of lines) {
      if (!shown(holder) || holder.closest(".fit, .dd-now")) continue;
      for (const edge of reaches(place, holder, true, (box) => !lines.has(box))) found.add(`CUT ${what(holder)} ${edge}`);
    }
    // A name, and the draw's title, are cut by their own box by design, and only in width. Whatever is
    // round that box may not cut them: at the left, from above or from below.
    for (const [box, called] of cutByDesign)
      for (const edge of reaches(nameAt(box, typeHigh), box, false, () => false)) found.add(`CUT ${called} ${edge}`);
    // The draw's title shows whole or short, as a name does. Its short form has to fit, and the form that
    // is on show has to be whole: the whole one is on the box's one line unless it has wrapped out of sight.
    const title = within.querySelector<HTMLElement>(".dd-now");
    if (title?.clientHeight) {
      const short = title.querySelector<HTMLElement>(".nm-short")!, whole = title.querySelector<HTMLElement>(".nm-full")!;
      const w = whole.getBoundingClientRect(), room = title.clientWidth;
      if (short.scrollWidth > room + 1) found.add(`CUT the draw's title: its short form "${seen(short)}" (${short.scrollWidth}px in ${room}px)`);
      if (w.top - title.getBoundingClientRect().top < 5 && w.width > room + 1)
        found.add(`CUT the draw's title: "${seen(whole)}" is on show and is cut (${Math.round(w.width)}px in ${room}px)`);
    }
    return [...found];
  };

  const wider: Probes["wider"] = (within) => boxes(false, within);
  const cutText: Probes["cutText"] = (within) => boxes(true, within);

  const drawn: Probes["drawn"] = () => {
    const chart = document.querySelector<HTMLElement>(".chart")!, svg = chart.querySelector<SVGSVGElement>(":scope > svg")!;
    // What is drawn: the arcs' own shapes (no outline), on screen. The box and the scale are CSS's doing and
    // would be the same round a wheel drawn at half its radius.
    const box = chart.getBoundingClientRect(), arcs = [...svg.querySelectorAll<SVGGeometryElement>("path.arc")];
    const reach = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    for (const arc of arcs) {
      const b = arc.getBBox(), toScreen = arc.getScreenCTM()!;
      for (const [x, y] of [[b.x, b.y], [b.x + b.width, b.y + b.height]]) {
        const at = new DOMPoint(x, y).matrixTransform(toScreen);
        reach.left = Math.min(reach.left, at.x); reach.right = Math.max(reach.right, at.x);
        reach.top = Math.min(reach.top, at.y); reach.bottom = Math.max(reach.bottom, at.y);
      }
    }
    return {
      px: Math.round(box.width), scale: Math.round((svg.getBoundingClientRect().width / svg.viewBox.baseVal.width) * 1000) / 1000,
      short: {
        left: tenth(reach.left - box.left), top: tenth(reach.top - box.top),
        right: tenth(box.right - reach.right), bottom: tenth(box.bottom - reach.bottom),
      },
      arcs: arcs.length,
    };
  };

  const wheel: Probes["wheel"] = ({ letters: placed = false, names: players } = {}) => {
    const chart = document.querySelector<HTMLElement>(".chart")!, svg = chart.querySelector<SVGSVGElement>(":scope > svg")!;
    const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
    const texts = [...svg.querySelectorAll<SVGTextElement>("text")];
    const spilled: string[] = [], turned: string[] = [], unseen: string[] = [], misnamed: string[] = [];
    let spokes = 0, rings = 0;
    const largest = { spokes: 0, rings: 0 };
    // What is written has to be painted, which a place and a size do not say: a label that is hidden or
    // fully transparent keeps both. And it has to be painted over the arcs. A drawing has no layers but
    // the order it is written in, so a label has to come after the last of them.
    const lastArc = [...svg.querySelectorAll("path.arc, path.arc-hatch")].at(-1);
    /** Letters filled with nothing: no fill, a fill-opacity of 0, or a colour with no strength at all. */
    const noFill = (text: SVGTextElement): boolean => {
      const { fill, fillOpacity } = getComputedStyle(text);
      return fill === "none" || fill === "transparent" || Number(fillOpacity) === 0 || /^rgba\([^)]*,\s*0\)$|\/\s*0\)$/.test(fill);
    };
    const gone = new Set<Element>();
    for (const e of [...texts, ...svg.querySelectorAll("image.arc-flag")]) {
      const said = e instanceof SVGTextElement ? `"${e.textContent}"` : "a flag";
      if (!shown(e)) { gone.add(e); unseen.push(`${said} is not painted: it is not displayed, or hidden, or fully transparent, or something it is in is`); }
      else if (e instanceof SVGTextElement && noFill(e)) unseen.push(`${said} is not painted: its letters have no fill, or a fully transparent one`);
      else if (lastArc && !(lastArc.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING))
        unseen.push(`${said} is painted under the arcs: it comes before them in the drawing, and what comes later is painted over it`);
    }
    // The pill that names the champion lies on the middle of the wheel, over the centre disc.
    const pill = chart.querySelector<HTMLElement>(".center-id"), pillBox = pill?.getBoundingClientRect(), chartBox = chart.getBoundingClientRect();
    if (pill && !shown(pill)) unseen.push(`the pill at the centre ("${seen(pill)}") is not painted: it is not displayed, or hidden, or fully transparent, or something it is in is`);
    /** A name as its letters alone, to see whether a label is made of them: "D-Fokina" of "Alejandro
     *  Davidovich Fokina", "KEC" of "Miomir Kecmanović" (the forms of nameForms in src/derive/player.ts). */
    const lettersOf = (text: string): string[] => [...text.toLowerCase()].filter((c) => /\p{L}/u.test(c));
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
    const inArc = (arc: SVGGeometryElement, at: DOMPoint): boolean =>
      arc.isPointInFill(at) || arc.isPointInFill(new DOMPoint(at.x, at.y + 0.001));
    for (const text of texts) {
      // a round's name stands in the opening at 12 o'clock, over no arc; a label that is not painted has
      // been told above, and has no place to be judged by
      if (!text.classList.contains("arc-label") || gone.has(text)) continue;
      const said = `"${text.textContent}"`, toScreen = text.getScreenCTM()!, whose = text.dataset.occupant;
      const size = parseFloat(getComputedStyle(text).fontSize) * scale;
      // A name is on an arc of its own player: every letter of the label is in that player's name, in the
      // order it is written there. (A time carries the player the ratings expect on its arc, and is no name.)
      const name = whose && !text.classList.contains("arc-sched") ? players?.[whose] : undefined;
      if (name) {
        const from = lettersOf(name);
        let at = 0;
        if (!lettersOf(text.textContent!).every((letter) => (at = from.indexOf(letter, at) + 1) > 0))
          misnamed.push(`${said} is on an arc of ${name}, and is no form of that name`);
      }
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
        largest.rings = Math.max(largest.rings, tenth(size));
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
        // The letters stand half above and half below their line, as those of a straight label do. The line
        // is a piece of a circle round the middle of the wheel. Every letter begins on it, within the pixel
        // a straight label has, in both engines: a shift written on the label itself (a `dy`) moves that.
        // And the middle of each letter's box has to be as far from the middle of the wheel as the line is,
        // where the browser places a letter's box by where the letter stands. WebKit's boxes do not follow
        // `dominant-baseline` (they are 4 to 6px off the line in the app as it is): there the style that
        // sets the letters on their line is asked.
        const start = path.getPointAtLength(0), radius = Math.hypot(start.x, start.y);
        const fromLine = (x: number, y: number): number => Math.abs(Math.hypot(x, y) - radius);
        const astray = Math.max(
          ...drawn.map((i) => { const p = text.getStartPositionOfChar(i); return fromLine(p.x, p.y); }),
          ...(placed ? drawn.map((i) => { const b = text.getExtentOfChar(i); return fromLine(b.x + b.width / 2, b.y + b.height / 2); }) : []),
        );
        if (astray > 1) spilled.push(`${said} along its ring is ${astray.toFixed(1)}px off the line it is set on (${arc.dataset.id})`);
        const baseline = getComputedStyle(text).dominantBaseline;
        if (!placed && baseline !== "central")
          spilled.push(`${said} along its ring is not set with its middle on its line: its dominant-baseline is ${baseline}, not central (${arc.dataset.id})`);
        // Every letter that is drawn has to be over that arc: the point of its line half way between where
        // the letter begins and where it ends.
        const toArc = arc.getScreenCTM()!.inverse().multiply(toScreen);
        const off = drawn.filter((i) => {
          const from = text.getStartPositionOfChar(i), to = text.getEndPositionOfChar(i);
          return !inArc(arc, new DOMPoint((from.x + to.x) / 2, (from.y + to.y) / 2).matrixTransform(toArc));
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
      largest.spokes = Math.max(largest.spokes, tenth(size));
      const box = text.getBBox(), line = box.y + box.height / 2, reach = LETTERS * parseFloat(getComputedStyle(text).fontSize);
      const { arc, under } = arcUnder(box.x + box.width / 2, line);
      if (!arc) spilled.push(`${said} is not over its arc, but over ${under ? named(under) : "nothing"}`);
      else {
        const toArc = arc.getScreenCTM()!.inverse().multiply(toScreen);
        const outside = [["first", box.x + 0.5], ["last", box.x + box.width - 0.5]].flatMap(([letter, x]) =>
          [["top", line - reach], ["middle", line], ["foot", line + reach]]
            .filter(([, y]) => !inArc(arc, new DOMPoint(x as number, y as number).matrixTransform(toArc)))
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
    return {
      ...drawn(), ticks: svg.querySelectorAll("path.arc.tick").length,
      labels: texts.length, spokes, rings, flags: svg.querySelectorAll("image.arc-flag").length,
      named: new Set([...svg.querySelectorAll<SVGElement>("text.arc-label[data-occupant]:not(.arc-sched)")].map((t) => t.dataset.occupant)).size,
      minFont: Math.min(...texts.map((t) => parseFloat(getComputedStyle(t).fontSize) * scale)),
      spilled, turned, misnamed, largest,
      unseen: firstFew(unseen),
      pill: pill && pillBox ? {
        says: seen(pill),
        off: tenth(Math.hypot(pillBox.left + pillBox.width / 2 - (chartBox.left + chartBox.width / 2), pillBox.top + pillBox.height / 2 - (chartBox.top + chartBox.height / 2))),
      } : null,
    };
  };

  const focus = (): string => {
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
    const outlined = (e: Element): boolean => getComputedStyle(e).outlineStyle !== "none" && parseFloat(getComputedStyle(e).outlineWidth) > 0;
    return {
      on: focus(),
      there: [...document.querySelectorAll(same)].some(pressable),
      back: !!el && el.matches(same) && pressable(el),
      landed: !!el && !!landing && el.matches(landing) && shown(el),
      ring: !el ? false : el.matches(".chart")
        ? [...el.querySelectorAll(".arc-focus, .arc-focus-gap")].filter((line) => getComputedStyle(line).display !== "none" && !!line.getAttribute("d")).length === 2
        : outlined(el),
    };
  };

  /** What the tip says, or null when it is not showing. */
  const tipSays = (): string | null => {
    const tip = document.querySelector<HTMLElement>(".tip");
    return tip && !tip.hidden && shown(tip) ? seen(tip) : null;
  };

  const lit: Probes["lit"] = () => {
    const arcs = [...document.querySelectorAll<SVGElement>(".chart path.arc")];
    const on = arcs.filter((arc) => arc.classList.contains("arc-hl")), off = arcs.filter((arc) => !on.includes(arc));
    // Stepped back is what is drawn, not what the app calls it: every arc that is not lit is fainter than
    // any that is. At rest every arc is at full strength (wheel.css), so there nothing has stepped back.
    const strength = (arc: Element): number => Number(getComputedStyle(arc).opacity);
    return {
      tip: tipSays(),
      lit: [...new Set(on.map((arc) => arc.dataset.occupant ?? ""))].sort(),
      dimmed: off.length > 0 && Math.max(...off.map(strength)) < Math.min(1, ...on.map(strength)),
    };
  };

  const inGround: Probes["inGround"] = (row) => {
    const ground = getComputedStyle(row).backgroundColor;
    return [row, ...row.querySelectorAll("span")].filter((e) => getComputedStyle(e).color === ground).map(named);
  };

  const tipBox: Probes["tipBox"] = () => {
    if (tipSays() === null) return null;
    const { left, top, right, bottom, height } = document.querySelector(".tip")!.getBoundingClientRect();
    return { left, top, right, bottom, height, inside: left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight };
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
    let at = arcMiddle(path[0]);
    send("pointerdown", at);
    const over = path.map((arc) => {
      at = arcMiddle(arc);
      send("pointermove", at);
      const now = lit(), r = tipBox();
      return {
        arc: arc.dataset.id!, whose: arc.dataset.occupant ?? "", at: { x: tenth(at.x), y: tenth(at.y) }, ...now,
        above: r && tenth(at.y - r.bottom), top: r && tenth(r.top), high: r && tenth(r.height),
        across: r && r.left <= at.x && at.x <= r.right, inside: r && r.inside,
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

  /** Everything a press can leave scrolling: the stage, the page, the side column. */
  const scrollers = (): Element[] => [document.querySelector(".stage")!, document.documentElement, document.querySelector(".side")!];

  const rested: Probes["rested"] = async () => {
    const place = (): string => scrollers().map((e) => `${e.scrollLeft}, ${e.scrollTop}`).join("; ");
    const until = performance.now() + 15_000;
    // Three frames, not two: WebKit holds a scroll where it is for a frame before it begins to move it, so
    // two frames in one place are also how a scroll starts. (And by then the press is laid out and painted.)
    for (let last = place(), still = 0; still < 3;) {
      await frame();
      const now = place();
      still = now === last ? still + 1 : 0;
      last = now;
      if (still < 3 && performance.now() > until)
        throw new Error(`the page never came to rest: 15 seconds after the last press it was still scrolling (the stage, the page and the side column were at ${now})`);
    }
  };

  const scrolled: Probes["scrolled"] = () => {
    const stage = document.querySelector(".stage")!;
    return `the stage at ${stage.scrollLeft}, ${stage.scrollTop} and the page at ${scrollX}, ${scrollY}`;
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
  const inSight = (e: Element, x: number, y: number): boolean => {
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

  /** Whether one element lies over another on purpose, at a height `y` of the screen: it is in one of the
   *  things the app lays over the page, and the other is not in there with it. They are named, each with
   *  what it is placed by: the lens bar, which stays put while its list scrolls under it (sticky); the
   *  tournament browser, the search and Help, each with the scrim behind it (fixed). Anything else
   *  that lies over a control is reported, however it is placed: one that is meant to has to be added here.
   *  The lens bar is over the page only as far as its list has been scrolled under it. Its own place among
   *  what scrolls is at the top of what the side column holds (or under whatever stands before it there),
   *  and there nothing else may be: so it is let through from the foot of that place down, and with nothing
   *  scrolled that is nowhere. */
  const OVERLAYS = ".lens, .tb, .tb-scrim, .find, .find-scrim, .help-sheet, .help-scrim";
  const overPage = (over: Element, under: Element, y: number): boolean => {
    const layer = over.closest(OVERLAYS);
    if (!layer || layer.contains(under)) return false;
    if (!layer.matches(".lens")) return true;
    const holder = layer.parentElement!, before = layer.previousElementSibling;
    // (the side column scrolls where it is beside the wheel; where it is under the wheel it moves with the stage)
    const top = before ? before.getBoundingClientRect().bottom
      : holder.getBoundingClientRect().top + holder.clientTop + parseFloat(getComputedStyle(holder).paddingTop) - holder.scrollTop;
    // And only where the bar can be: at its place in the flow, or stuck at the top of what scrolls it once
    // that place has been scrolled past (stage.css), and nowhere lower. One that is lower was moved there,
    // and lies over the top of its list whatever has been scrolled. What scrolls it is the nearest box
    // round it that scrolls, or the page.
    const bar = layer.getBoundingClientRect();
    const isPage = (e: Element): boolean => e === document.body || e === document.documentElement;
    let port: Element | null = holder;
    for (; port && !isPage(port); port = port.parentElement) {
      const { display, overflowY } = getComputedStyle(port);
      if (display !== "contents" && overflowY !== "visible" && overflowY !== "clip") break;
    }
    // (it sticks inside the padding of what scrolls it)
    const stuck = (port && !isPage(port) ? port.getBoundingClientRect().top + port.clientTop + parseFloat(getComputedStyle(port).paddingTop) : 0)
      + (parseFloat(getComputedStyle(layer).top) || 0);
    if (bar.top > Math.max(top, stuck) + 1) return false;
    // (half a pixel: where the bar stops and where its list starts are the same place, give or take a rounding)
    return y >= top + bar.height - 0.5;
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

  const sideColumn: Probes["sideColumn"] = () => {
    const side = document.querySelector(".side")!;
    return { width: Math.round(side.getBoundingClientRect().width), card: !!side.querySelector(':scope > [data-region="card"] > *') };
  };

  const afresh: Probes["afresh"] = () => {
    // Every element of the page, with its place and size where it shows.
    const all = [...document.body.querySelectorAll("*")];
    const boxes = (): (number[] | null)[] => all.map((e) => {
      if (!shown(e)) return null;
      const r = e.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height].map(tenth);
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
    const wide = (box: number[] | null): string => (box ? `${box[2]}px wide` : "not showing");
    const at = (box: number[] | null): string => (box ? ` (at ${box[0]}, ${box[1]}, ${box[3]}px high)` : "");
    // the outermost ones: whatever is inside an element that changed has moved with it
    const outermost = all.flatMap((e, i) => {
      if (!changed.has(e)) return [];
      for (let up = e.parentElement; up; up = up.parentElement) if (changed.has(up)) return [];
      return [`${called(e)} is ${wide(before[i])}${at(before[i])}, and ${wide(after[i])} once laid out afresh${at(after[i])}`];
    });
    return firstFew(outermost);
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
      setTimeout(() => { watch.disconnect(); fail(new Error(`pressing ${selector} redrew nothing`)); }, 15_000);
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

  window.e2e = {
    named, label, arcMiddle, arcs, targets, names, forms, cutText, wider, lineWidth, wheel, drawn,
    sameAs, focusAfter, frames, rested, scrolled, lit, inGround, tipBox, slide, afresh, sideColumn, wheelBack, toEnd, redrawn,
  };
}
