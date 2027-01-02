import { describe, it, expect } from "vitest";
import { flashNameMatch, fullKey, nameTokens, pairKey, parseFlashName, parseFullName, sigKey, TOURNEY } from "./names";

describe("nameTokens", () => {
  it("lowercases, strips accents, and splits on spaces and hyphens", () => {
    expect(nameTokens("Félix Auger-Aliassime")).toEqual(["felix", "auger", "aliassime"]);
  });
  it("maps Ł/ł that NFD cannot decompose", () => {
    expect(nameTokens("Hubert Hurkacz")).toEqual(["hubert", "hurkacz"]);
    expect(nameTokens("Łukasz Kubot")).toEqual(["lukasz", "kubot"]);
  });
  it("drops apostrophes inside a token rather than splitting", () => {
    expect(nameTokens("Christopher O'Connell")).toEqual(["christopher", "oconnell"]);
  });
});

describe("fullKey", () => {
  it("joins all tokens for an exact full-name key", () => {
    expect(fullKey("Barbora Krejčiková")).toBe("barborakrejcikova");
    expect(fullKey("Anastasia Pavlyuchenkova")).toBe("anastasiapavlyuchenkova");
  });
});

describe("sigKey", () => {
  it("is surname plus first initial, abbreviation-tolerant", () => {
    expect(sigKey("Alison Van Uytvanck")).toBe("uytvanck:a");
    expect(sigKey("A. van Uytvanck")).toBe("uytvanck:a");
  });
  it("is empty for an empty name", () => {
    expect(sigKey("")).toBe("");
  });
});

describe("pairKey", () => {
  it("is order-independent within a round", () => {
    expect(pairKey(6, "a", "b")).toBe(pairKey(6, "b", "a"));
    expect(pairKey(6, "a", "b")).not.toBe(pairKey(5, "a", "b"));
  });
});

describe("parseFlashName", () => {
  it("reads surname-first short names into surname tokens and given-name prefixes", () => {
    expect(parseFlashName("Fritz T.")).toEqual({ surname: ["fritz"], given: ["t"] });
    expect(parseFlashName("Van De Zandschulp B.")).toEqual({ surname: ["van", "de", "zandschulp"], given: ["b"] });
    expect(parseFlashName("Auger-Aliassime F.")).toEqual({ surname: ["auger", "aliassime"], given: ["f"] });
    expect(parseFlashName("Bautista Agut R.")).toEqual({ surname: ["bautista", "agut"], given: ["r"] });
  });
  it("takes every trailing abbreviation, not just the last one (#185)", () => {
    expect(parseFlashName("Cerundolo J. M.")).toEqual({ surname: ["cerundolo"], given: ["j", "m"] });
    expect(parseFlashName("Etcheverry T. M.")).toEqual({ surname: ["etcheverry"], given: ["t", "m"] });
    expect(parseFlashName("Struff J-L.")).toEqual({ surname: ["struff"], given: ["j", "l"] });
    expect(parseFlashName("Wolf J.J.")).toEqual({ surname: ["wolf"], given: ["j", "j"] });
  });
  it("keeps a longer disambiguating prefix whole", () => {
    expect(parseFlashName("Tsitsipas St.")).toEqual({ surname: ["tsitsipas"], given: ["st"] });
    expect(parseFlashName("Wang Xin.")).toEqual({ surname: ["wang"], given: ["xin"] });
  });
  it("drops a generational suffix and tolerates a missing abbreviation", () => {
    expect(parseFlashName("Damm Jr. M.")).toEqual({ surname: ["damm"], given: ["m"] });
    expect(parseFlashName("Fritz T. (Usa)")).toEqual({ surname: ["fritz"], given: ["t"] });
    expect(parseFlashName("Fritz")).toEqual({ surname: ["fritz"], given: [] });
    expect(parseFlashName("")).toBeNull();
  });
});

describe("flashNameMatch", () => {
  const grade = (flash: string, full: string): number => flashNameMatch(parseFlashName(flash)!, parseFullName(full));

  it("grades the plain shapes as a full match", () => {
    expect(grade("Fritz T.", "Taylor Fritz")).toBe(3);
    expect(grade("Alcaraz C.", "Carlos Alcaraz")).toBe(3);
    expect(grade("Van Uytvanck A.", "Alison Van Uytvanck")).toBe(3);
    expect(grade("Auger-Aliassime F.", "Félix Auger-Aliassime")).toBe(3);
    expect(grade("Swiatek I.", "Iga Świątek")).toBe(3);
  });
  it("the four shapes of #185: two initials, a later given name, a longer surname", () => {
    expect(grade("Etcheverry T. M.", "Tomas Martin Etcheverry")).toBe(3);
    expect(grade("Cerundolo J. M.", "Juan Manuel Cerundolo")).toBe(3);
    expect(grade("Vallejo D.", "Adolfo Daniel Vallejo")).toBe(3);
    expect(grade("Merida Aguilar D.", "Daniel Merida")).toBe(1); // surnames only share a token: a weaker reading
  });
  it("compares surnames folded: compound, particles, hyphens, apostrophes, suffixes", () => {
    expect(grade("Bautista Agut R.", "Roberto Bautista Agut")).toBe(3);
    expect(grade("De Minaur A.", "Alex de Minaur")).toBe(3);
    expect(grade("Minaur A.", "Alex de Minaur")).toBe(3);
    expect(grade("Del Potro J. M.", "Juan Martín del Potro")).toBe(3);
    expect(grade("Van De Zandschulp B.", "Botic Van de Zandschulp")).toBe(3);
    expect(grade("Carreno Busta P.", "Pablo Carreño Busta")).toBe(3);
    expect(grade("Carreno-Busta P.", "Pablo Carreño Busta")).toBe(3);
    expect(grade("O Connell C.", "Christopher O'Connell")).toBe(3);
    expect(grade("Damm Jr. M.", "Martin Damm Jr")).toBe(3);
    expect(grade("Struff J-L.", "Jan-Lennard Struff")).toBe(3);
  });
  it("takes a longer prefix and a name we only hold abbreviated", () => {
    expect(grade("Tsitsipas St.", "Stefanos Tsitsipas")).toBe(3);
    expect(grade("Pliskova Ka.", "Karolina Pliskova")).toBe(3);
    expect(grade("Pliskova Ka.", "Kristyna Pliskova")).toBe(0);
    expect(grade("Pliskova Ka.", "K. Pliskova")).toBe(3);
    expect(grade("Garcia-Lopez G.", "G. García-López")).toBe(3);
  });
  it("a particle is a given name when it opens the name or is hyphenated into one", () => {
    expect(grade("Back D.", "Da-Yeon Back")).toBe(3);
    expect(grade("Back D-Y.", "Da-Yeon Back")).toBe(3);
    expect(grade("Kim Y-D.", "Young-Da Kim")).toBe(3);
    expect(grade("Kim D.", "Kim Da-Bin")).toBe(2);
    expect(grade("Back D.", "Da Yeon Back")).toBe(3);
    expect(grade("Wu D.", "Di Wu")).toBe(3);
    expect(grade("Wu D.", "Wu Di")).toBe(2);
    // and still part of the surname as a word of its own further in: no sibling "D." of these
    expect(grade("Minaur D.", "Alex de Minaur")).toBe(0);
    expect(grade("Del Potro D.", "Juan Martín del Potro")).toBe(0);
    expect(grade("Martin D.", "Juan de la Cruz Martin")).toBe(0);
    expect(grade("Maria D.", "Maria de Souza")).toBe(0);
  });
  it("reads a name held surname-first, one grade lower", () => {
    expect(grade("Lu Y-H.", "Lu Yen-Hsun")).toBe(2);
    expect(grade("Glatch A.", "Glatch A.")).toBe(2);
  });
  it("is not the sibling, the namesake with another initial, or a middle name that looks like a surname", () => {
    expect(grade("Cerundolo J. M.", "Francisco Cerundolo")).toBe(0);
    expect(grade("Cerundolo F.", "Juan Manuel Cerundolo")).toBe(0);
    expect(grade("Williams S.", "Venus Williams")).toBe(0);
    expect(grade("Wang Xin.", "Xiyu Wang")).toBe(0);
    expect(grade("Martin A.", "Tomas Martin Etcheverry")).toBe(0);
    expect(grade("Zverev A.", "Mischa Zverev")).toBe(0);
  });
  it("grades namesakes alike — telling them apart is the pair's job, not the name's", () => {
    expect(grade("Zverev A.", "Alexander Zverev")).toBe(3);
    expect(grade("Zverev A.", "Andrey Zverev")).toBe(3);
  });
  it("a short name without an abbreviation is a weak, surname-only reading", () => {
    expect(grade("Fritz", "Taylor Fritz")).toBe(1);
    expect(grade("Fritz", "Alexander Zverev")).toBe(0);
  });
});

describe("TOURNEY", () => {
  it("carries the slam name variants used for filtering", () => {
    expect(TOURNEY["roland-garros"]).toContain("french open");
    expect(TOURNEY["us-open"]).toContain("us open");
  });
});
