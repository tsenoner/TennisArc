import { afterEach, describe, it, expect, vi } from "vitest";
import { parseMatchesCsv } from "./durations";
import { parsePlayersCsv } from "./players";
import { PROVIDER, fetchMatchesCsv, fetchText, playersUrl, matchesUrl, qualChallUrls, qualifyingUrl } from "./sources";

const TML = "https://stats.tennismylife.org/data";
const ARCHIVE = "https://raw.githubusercontent.com/Aneeshers/tennis-sackmann-archive/main/wta";

describe("sources — provider routing (#41, #65)", () => {
  it("the men's files all come from TML, qualifying from the year TML has it", () => {
    expect(playersUrl("ATP")).toBe(`${TML}/ATP_Database.csv`);
    expect(PROVIDER.ATP).toBe("tml");
    expect(matchesUrl("ATP", 2026)).toBe(`${TML}/2026.csv`);
    expect(qualChallUrls("ATP", 2026)).toEqual([`${TML}/2026_challenger.csv`, `${TML}/atp_quali/2026_atp_quali.csv`]);
    expect(qualChallUrls("ATP", 2006)).toEqual([`${TML}/2006_challenger.csv`]);
    expect(qualChallUrls("ATP", 1977)).toEqual([]);
  });

  it("the women's seasons come from TML from 1990 and from the archive mirror before", () => {
    expect(matchesUrl("WTA", 2024)).toBe(`${TML}/2024_wta.csv`);
    expect(matchesUrl("WTA", 1990)).toBe(`${TML}/1990_wta.csv`);
    expect(matchesUrl("WTA", 1989)).toBe(`${ARCHIVE}/wta_matches_1989.csv`);
  });

  it("the women's player file and qualifying/ITF files come from the archive mirror, which ends in 2026", () => {
    expect(playersUrl("WTA")).toBe(`${ARCHIVE}/wta_players.csv`);
    expect(PROVIDER.WTA).toBe("sackmann");
    expect(qualChallUrls("WTA", 2024)).toEqual([`${ARCHIVE}/wta_matches_qual_itf_2024.csv`]);
    expect(qualChallUrls("WTA", 2027)).toEqual([]);
  });

  it("no URL points at Sackmann's deleted repos", () => {
    const all = [playersUrl("ATP"), playersUrl("WTA"), matchesUrl("ATP", 2020), matchesUrl("WTA", 2020), matchesUrl("WTA", 1980),
      ...qualChallUrls("ATP", 2020), ...qualChallUrls("WTA", 2020)];
    expect(all.filter((url) => url.includes("JeffSackmann"))).toEqual([]);
  });
});

describe("the women's files as the new upstreams serve them (#65)", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  // TML's women's season file: a byte-order mark, an `indoor` column, every match dated by its day.
  const TML_WTA = "\uFEFFtourney_id,tourney_name,surface,draw_size,tourney_level,indoor,tourney_date,match_num,winner_id,winner_name,loser_id,loser_name,score,best_of,round,minutes\n" +
    "2026-560,US Open,Hard,128,G,O,20260830,1,202494,Elina Svitolina,219875,Varvara Gracheva,6-3 6-1,3,R128,76\n" +
    "2026-560,US Open,Hard,128,G,O,20260912,127,202494,Elina Svitolina,216347,Iga Swiatek,7-5 6-4,3,F,101\n" +
    "2026-1049,Auckland,Hard,32,250,O,20260106,1,202494,Elina Svitolina,219875,Varvara Gracheva,6-3 6-1,3,R32,70\n";

  it("reads a season's minutes for a slam from TML's file, byte-order mark and all", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => { asked.push(url); return new Response(TML_WTA); });
    const csv = await fetchMatchesCsv("WTA", 2026);
    expect(asked).toEqual(["https://stats.tennismylife.org/data/2026_wta.csv"]);
    expect(csv.startsWith("tourney_id,")).toBe(true);
    expect(parseMatchesCsv(csv, "us-open")).toEqual([
      { roundIndex: 0, winnerName: "Elina Svitolina", loserName: "Varvara Gracheva", durationSec: 76 * 60 },
      { roundIndex: 6, winnerName: "Elina Svitolina", loserName: "Iga Swiatek", durationSec: 101 * 60 },
    ]);
  });

  it("reads birthdates from the archive's copy of Sackmann's player file", () => {
    const players = "player_id,name_first,name_last,hand,dob,ioc,height,wikidata_id\n202494,Elina,Svitolina,R,19940912,UKR,174,Q232680\n";
    expect([...parsePlayersCsv(players, PROVIDER.WTA)]).toEqual([["elinasvitolina", "1994-09-12"]]);
  });

  it("gives up on a server that never answers", async () => {
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => { expect(init.signal).toBeInstanceOf(AbortSignal); return new Response("ok"); });
    expect(await fetchText("https://example.test/x.csv", "players", "WTA")).toBe("ok");
  });

  it("reads qualifying from TennisMyLife's own files for the men, the archive's qualifying-and-ITF files for the women", () => {
    expect(qualifyingUrl("ATP", 2025)).toBe("https://stats.tennismylife.org/data/atp_quali/2025_atp_quali.csv");
    expect(qualifyingUrl("WTA", 2025)).toBe("https://raw.githubusercontent.com/Aneeshers/tennis-sackmann-archive/main/wta/wta_matches_qual_itf_2025.csv");
  });
});
