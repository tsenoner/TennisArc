// Internet Archive access for the two board scrapers: wayback-fixture.ts (one capture a month) and
// fetch-wayback.ts (every distinct capture).
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const ATTEMPTS = 5;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isBoard = (html: string): boolean => /last update/i.test(html);

/** GET with a linear back-off, since archive.org throttles freely. Throws once every attempt has failed. */
async function getText(url: string): Promise<string> {
  let failure: unknown;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": "TennisArc-elo-research/1.0" } });
      if (res.ok) return await res.text();
      failure = new Error(`HTTP ${res.status} for ${url}`);
    } catch (err) {
      failure = err;
    }
    if (attempt < ATTEMPTS) await sleep(1000 * attempt);
  }
  throw failure;
}

/** Timestamps (YYYYMMDDhhmmss) of the good captures of `tennisabstract.com/reports/{slug}.html`, keeping one
 *  per distinct page content ("digest") or per month ("timestamp:6"). */
export async function captureTimestamps(slug: string, collapse: "digest" | "timestamp:6"): Promise<string[]> {
  const listing = await getText(
    `http://web.archive.org/cdx/search/cdx?url=tennisabstract.com/reports/${slug}.html` +
    `&output=text&fl=timestamp,digest&filter=statuscode:200&collapse=${collapse}`);
  return listing.split(/\r?\n/).map((line) => line.split(" ")[0]).filter((ts) => /^\d{14}$/.test(ts));
}

/** Save one capture to `outPath`, unless a good copy is already there. "fail" also covers a page that loads
 *  but holds no board (a rare placeholder). */
export async function saveCapture(slug: string, ts: string, outPath: string): Promise<"saved" | "skip" | "fail"> {
  if (existsSync(outPath) && isBoard(readFileSync(outPath, "utf8"))) return "skip";
  try {
    const html = await getText(`https://web.archive.org/web/${ts}/https://tennisabstract.com/reports/${slug}.html`);
    if (!isBoard(html)) return "fail";
    writeFileSync(outPath, html);
    return "saved";
  } catch {
    return "fail";
  }
}

/** Run `fn` over `items`, at most `limit` at a time. */
export async function pool<T>(items: T[], limit: number, fn: (x: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) await fn(items[next++]);
  }));
}
