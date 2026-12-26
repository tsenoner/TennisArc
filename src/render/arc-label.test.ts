import { describe, expect, it } from "vitest";
import { emitArcLabel, fitText, MIN_FONT, type LabelSink } from "./arc-label";
import { nameForms } from "../derive/player";

describe("fitText: a label is readable, whole, or absent", () => {
  it("takes the first form that fits, and sets it no smaller than can be read", () => {
    const forms = nameForms("Davidovich Fokina");
    for (let along = 10; along <= 200; along += 3) {
      for (const across of [8, 11.5, 14, 26, 40]) {
        const fit = fitText(forms, along, across, 15);
        if (!fit) continue;
        expect(fit.size).toBeGreaterThanOrEqual(MIN_FONT);
        expect(fit.size).toBeLessThanOrEqual(15);
        expect(forms).toContainEqual(fit.lines);          // one of the forms, as written: never cut
        expect(fit.lines.join("")).not.toMatch(/…|\.\.\./);
      }
    }
  });
  it("gives the whole name where there is room, then its shorter forms, then nothing", () => {
    const forms = nameForms("Davidovich Fokina");
    expect(fitText(forms, 200, 20, 15)!.lines).toEqual(["Davidovich Fokina"]);
    expect(fitText(forms, 80, 30, 15)!.lines).toEqual(["Davidovich", "Fokina"]);
    expect(fitText(forms, 60, 14, 15)!.lines).toEqual(["D-Fokina"]);
    expect(fitText(forms, 30, 14, 15)!.lines).toEqual(["DAV"]);
    expect(fitText(forms, 12, 14, 15)).toBeNull();
    expect(fitText(forms, 200, 10, 15)).toBeNull();        // too shallow for any text
  });
  it("prefers a narrower face to a shorter form, and normal width when that is comfortable", () => {
    expect(fitText([["Mochizuki"]], 200, 20, 15)!.stretch).toBe(100);
    const tight = fitText([["Mochizuki"], ["MOC"]], 58, 20, 15)!;
    expect(tight.lines).toEqual(["Mochizuki"]);
    expect(tight.stretch).toBeLessThan(100);
  });
  it("skips an empty form", () => {
    expect(fitText([[""], ["ITA"]], 100, 20, 15)!.lines).toEqual(["ITA"]);
    expect(fitText([[""]], 100, 20, 15)).toBeNull();
  });
});

describe("emitArcLabel", () => {
  const sink = (): LabelSink => ({ defs: [], texts: [] });
  it("runs along the ring on a wide arc and outwards on a deep one", () => {
    const wide = sink(), deep = sink();
    emitArcLabel(wide, { id: "r.0", x0: 1, x1: 2, y0: 60, y1: 90 }, [["Sinner"]]);
    emitArcLabel(deep, { id: "r.0", x0: 1, x1: 1.1, y0: 200, y1: 280 }, [["Sinner"]]);
    expect(wide.texts.join("")).toContain("<textPath");
    expect(deep.texts.join("")).toMatch(/<text [^>]*transform="rotate\(/);
    expect(deep.defs).toHaveLength(0);
  });
  it("writes two lines as two texts, and nothing where no form fits", () => {
    const two = sink(), none = sink();
    emitArcLabel(two, { id: "r.0", x0: 1, x1: 1.45, y0: 150, y1: 190 }, [["Davidovich Fokina"], ["Davidovich", "Fokina"]]);
    expect(two.texts).toHaveLength(2);
    emitArcLabel(none, { id: "r.0", x0: 1, x1: 1.02, y0: 150, y1: 160 }, [["Sinner"], ["SIN"]]);
    expect(none.texts).toHaveLength(0);
  });
  it("escapes what it writes", () => {
    const out = sink();
    emitArcLabel(out, { id: "r.0", x0: 1, x1: 2.5, y0: 100, y1: 130 }, [["<b>&"]]);
    expect(out.texts.join("")).toContain("&lt;b&gt;&amp;");
  });
});
