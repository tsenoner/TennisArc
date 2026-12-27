import { describe, expect, it } from "vitest";
import { escapeHtml, fitName, formatDuration } from "./html";

describe("formatDuration", () => {
  it("formats minutes under an hour and hours+minutes above", () => {
    expect(formatDuration(0)).toBe("0m");
    expect(formatDuration(45 * 60)).toBe("45m");
    expect(formatDuration(161 * 60)).toBe("2h41");
    expect(formatDuration(120 * 60)).toBe("2h00");
  });
});

describe("escapeHtml", () => {
  it("escapes all five HTML-significant characters without double-encoding", () => {
    expect(escapeHtml(`& < > " '`)).toBe("&amp; &lt; &gt; &quot; &#39;");
    expect(escapeHtml("Renée O'Brien")).toBe("Renée O&#39;Brien");
    expect(escapeHtml("<script>")).toBe("&lt;script&gt;");
  });
});

describe("fitName", () => {
  it("writes the name once, with its short form for the page to show where the whole name doesn't fit", () => {
    expect(fitName("Renée O'Brien", "O'Brien")).toBe(`<span class="nm fit" data-short="O&#39;Brien"><span class="nm-full">Renée O&#39;Brien</span></span>`);
  });
  it("puts a third form beside the short one, on a box of their own that stands where the short one would", () => {
    expect(fitName("Felix Auger-Aliassime", "Auger-Aliassime", "A-Aliassime")).toBe(
      `<span class="nm fit"><span class="fit-less" data-short="Auger-Aliassime" data-shorter="A-Aliassime"></span>` +
      `<span class="nm-full">Felix Auger-Aliassime</span></span>`);
    // each of the three is escaped where it is written
    expect(fitName("Dara O'Shea-Lee", "O'Shea-Lee", "O'S-Lee")).toBe(
      `<span class="nm fit"><span class="fit-less" data-short="O&#39;Shea-Lee" data-shorter="O&#39;S-Lee"></span>` +
      `<span class="nm-full">Dara O&#39;Shea-Lee</span></span>`);
  });
});
