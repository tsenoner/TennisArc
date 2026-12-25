// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { type QuarterLabel, renderQuarterCorners, renderZoomCorners } from "./quarters";

const dom = (html: string) => { const el = document.createElement("div"); el.innerHTML = html; return el; };
const place = (el: Element) => el.className.split(" ")[1];

describe("renderQuarterCorners", () => {
  const quarters: QuarterLabel[] = [
    { nodeId: "r.0.0", playerId: "p0", surname: "O'Sinner", country: "ITA", seed: 1, out: true },
    { nodeId: "r.0.1", playerId: "p8", surname: "Alcaraz", country: "ESP", seed: null, out: false },
    { nodeId: "r.1.0", playerId: "p16", surname: "Zverev", country: "GER", seed: 17, out: false },
    { nodeId: "r.1.1", playerId: null, surname: "", country: "", seed: null, out: false },
  ];
  const btns = [...dom(renderQuarterCorners(quarters)).querySelectorAll("button")];

  it("puts each quarter's button where the wheel draws that quarter", () => {
    expect(btns.map((b) => [place(b), b.dataset.id])).toEqual([["tr", "r.0.0"], ["br", "r.0.1"], ["bl", "r.1.0"], ["tl", "r.1.1"]]);
  });
  it("shows the owner's name and seed; an owner who is out dims, and is said to be out", () => {
    expect(btns[0].textContent).toContain("O'Sinner");
    expect(btns[0].textContent).toContain("Seed 1");
    expect(btns[0].classList.contains("is-out")).toBe(true);
    expect(btns[0].getAttribute("aria-label")).toBe("Zoom to O'Sinner's quarter, seed 1, out");
    expect(btns[1].textContent).toBe("Alcaraz");
    expect(btns[1].classList.contains("is-out")).toBe(false);
  });
  it("numbers a quarter nobody owns yet, and still zooms to it", () => {
    expect(btns[3].textContent).toBe("Quarter 4");
    expect(btns[3].dataset.occupant).toBe("");
    expect(btns[3].dataset.action).toBe("focus");
  });
});

describe("renderZoomCorners", () => {
  const link = (id: string, label: string) => ({ id, label });
  it("shortens a section to its owner's name, keeping the full title for assistive tech", () => {
    const el = dom(renderZoomCorners({
      title: "Fritz's quarter", up: link("r.1", "Bottom half"), prev: link("r.0.1", "Auger-Aliassime's quarter"), next: link("r.1.1", "R16 section"),
    }));
    expect(el.querySelector("nav")!.getAttribute("aria-label")).toBe("Zoomed to Fritz's quarter");
    expect(el.querySelector(".bl")!.textContent).toBe("Auger-Aliassime");
    expect(el.querySelector(".bl")!.getAttribute("aria-label")).toBe("Previous: Auger-Aliassime's quarter");
    expect(el.querySelector(".br")!.textContent).toBe("R16 section");
    expect(el.querySelector(".tr")!.getAttribute("aria-label")).toBe("Zoom out to Bottom half");
  });
});
