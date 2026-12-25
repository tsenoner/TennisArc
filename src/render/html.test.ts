import { describe, expect, it } from "vitest";
import { escapeHtml, formatDuration } from "./html";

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
