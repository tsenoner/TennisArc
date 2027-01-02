// Before a run: the screenshots of the run before are thrown away, so every picture on disk, and on a sheet,
// is of this run's build. After it: the screenshots of each engine laid side by side on a few sheets, so that
// forty pictures can be looked over in a minute. Playwright runs the first as its global setup and what that
// returns as its global teardown, whether or not a test failed.
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { chromium, webkit } from "@playwright/test";
import { SHOTS } from "./app";

/** One sheet: its pictures by the start of their names, and the height each is shown at (never larger than
 *  it was taken, so a phone and a desktop keep their proportions side by side). */
const SHEETS: { name: string; starts: string[]; height: number }[] = [
  { name: "phones", starts: ["done-se", "done-small", "done-phone", "mid-phone", "early-phone", "seed-phone", "country-phone", "listend-phone"], height: 760 },
  { name: "wide-screens", starts: ["done-land", "done-tab", "done-tabland", "done-lap", "done-desk", "done-wide", "mid-desk", "early-desk", "seed-desk", "country-desk", "nation-desk"], height: 620 },
  { name: "match-cards", starts: ["match-", "live-", "susp-", "sched-"], height: 700 },
  { name: "zoom-and-overlays", starts: ["zoom", "player-", "help-", "hover-"], height: 700 },
  { name: "tournament-browser", starts: ["browser-"], height: 760 },
  { name: "side-column", starts: ["side-"], height: 620 },
  { name: "wheels", starts: ["wheel-"], height: 560 },
  { name: "smoke", starts: ["smoke-"], height: 620 },
];

export default function freshPictures(): () => Promise<void> {
  rmSync(SHOTS, { recursive: true, force: true });
  return contactSheets;
}

async function contactSheets(): Promise<void> {
  if (!existsSync(SHOTS)) return; // a run that took no pictures
  const engines = readdirSync(SHOTS, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== "sheets").map((d) => d.name);
  if (!engines.length) return;
  // laid out by an engine that took pictures: a run of one engine (CI runs each alone) may have no other
  const browser = await (engines.includes("chromium") ? chromium : webkit).launch();
  try {
    for (const engine of engines) {
      const shots = readdirSync(`${SHOTS}/${engine}`).filter((f) => f.endsWith(".png")).map((f) => f.slice(0, -4)).sort();
      for (const sheet of SHEETS) {
        // once each: "done-tab" is also how "done-tabland" starts
        const names = [...new Set(sheet.starts.flatMap((start) => shots.filter((shot) => shot.startsWith(start))))];
        if (!names.length) continue;
        const page = await browser.newPage({ viewport: { width: 2400, height: 400 } });
        await page.setContent(
          `<body style="margin:12px;background:#777;color:#fff;display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start;font:12px sans-serif">` +
          names.map((name) => `<div>${engine} ${name}<br><img style="display:block;max-height:${sheet.height}px;max-width:1160px" ` +
            `src="data:image/png;base64,${readFileSync(`${SHOTS}/${engine}/${name}.png`).toString("base64")}"></div>`).join("") + `</body>`);
        await page.screenshot({ path: `${SHOTS}/sheets/${engine}-${sheet.name}.png`, fullPage: true });
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}
