import { describe, expect, it } from "vitest";
import { type ReadoutInfo, renderCenterId, renderCenterSection, renderNationReadout, renderReadout } from "./readout";

describe("renderReadout", () => {
  const info: ReadoutInfo = {
    name: "Carlos Alcaraz", country: "ESP", ranking: 2, seed: 2,
    eloLabel: "Clay ELO 2107", roundLabel: "4th round", sec: 22320, provisional: false, projected: false,
    age: null, birthday: "", birthdayNear: false,
  };

  it("renders name, rank/seed, country, elo and time", () => {
    const html = renderReadout(info);
    expect(html).toContain("Carlos Alcaraz");
    expect(html).toContain("ESP");
    expect(html).toContain("#2");
    expect(html).toContain("Clay ELO 2107");
    expect(html).toContain("6h12"); // 22320s
  });

  it("renders an empty container for null (no subject)", () => {
    expect(renderReadout(null)).toContain('class="readout"');
  });
});

describe("renderNationReadout", () => {
  it("summarises a nation as flag/code + still-in count (#7)", () => {
    const html = renderNationReadout({ country: "ITA", entrants: 4, stillIn: 1 }, "ro-float");
    expect(html).toContain("ro-nation");
    expect(html).toContain("ro-float");
    expect(html).toContain("ITA");
    expect(html).toContain("1 of 4 still in");
  });

  it("reads 'all out' when nobody is left — and plain 'out' for the modal single-entrant nation", () => {
    expect(renderNationReadout({ country: "SUI", entrants: 2, stillIn: 0 })).toContain("all 2 out");
    const solo = renderNationReadout({ country: "GEO", entrants: 1, stillIn: 0 });
    expect(solo).not.toContain("all 1 out");
    expect(solo).toContain(">out<");
  });
});

describe("renderCenterId", () => {
  it("carries the flag + name; empty name renders nothing", () => {
    const html = renderCenterId("SRB", "Djokovic");
    expect(html).toContain("Djokovic");
    expect(html).toContain("center-id");
    expect(html).not.toContain("projected");
    expect(renderCenterId("SRB", "")).toBe("");
  });
});

describe("renderCenterSection", () => {
  it("renders the quieter section pill (occupant unknown); empty title renders nothing", () => {
    const html = renderCenterSection("Top half");
    expect(html).toContain('class="center-id center-sec"');
    expect(html).toContain("Top half");
    expect(renderCenterSection("")).toBe("");
  });
});
