import { describe, it, expect } from "vitest";
import { slugify, sofascoreMatchUrl } from "./deeplink";
import { match, player } from "./fixtures/entities";

const decided = match({ status: "finished", winner: "p1", sofaCustomId: "HXfsvGHb" });
const sinner = player("a", { name: "Jannik Sinner" }), alcaraz = player("b", { name: "Carlos Alcaraz" });

describe("deeplink", () => {
  it("builds a sofascore URL ending in the customId, with a player-name slug", () => {
    const url = sofascoreMatchUrl(decided, sinner, alcaraz);
    expect(url).toBe("https://www.sofascore.com/tennis/match/jannik-sinner-carlos-alcaraz/HXfsvGHb");
  });

  it("returns null when there is no customId (cannot deep-link)", () => {
    expect(sofascoreMatchUrl({ ...decided, sofaCustomId: null }, null, null)).toBeNull();
  });

  it("slugify strips accents, spaces and punctuation", () => {
    expect(slugify("Stéfanos Tsitsipás")).toBe("stefanos-tsitsipas");
    expect(slugify("")).toBe("match");
  });

  it("uses the 'match' slug when a player is missing but a customId exists", () => {
    const url = sofascoreMatchUrl(decided, sinner, null);
    expect(url).toBe("https://www.sofascore.com/tennis/match/match/HXfsvGHb");
  });
});
