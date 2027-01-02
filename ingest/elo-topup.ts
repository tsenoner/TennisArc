import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Tour } from "../src/model";
import { fullKey } from "../src/names";
import { dayNumber, eloCacheDir, joinCsv, SAME_MATCH_DAYS, seasonFileName, seasonUrls, topUpFileName, type SeasonFeed } from "./elo-rows";
import { fetchText, TML_BASE, TML_INDEX_URL } from "./sources";

// Keeping the two newest seasons of the Elo corpus current.
//
// `cachedSeasons` never replaces a season file it has: that is what makes a replay repeatable. But a cache
// frozen in June has nothing of the months up to the tournament about to begin, and ratings replayed from
// it would be half a year old. This is the one place a cached season may change, and only the season of
// this year and of the year before; every older file is left alone for good.
//
// The rules, in the order they are tried for each of those season files that TML publishes:
//   1. TML's index says the upstream copy is the one already handled: nothing is fetched.
//   2. The cache has no such file: the upstream copy becomes the season file.
//   3. The upstream copy is a superset of the cached file (at least as many rows, and every match the
//      cached file holds is in it, by winner, loser and round): it replaces the file, and the replaced one
//      stays beside it as `<file>.replaced-<date>`.
//   4. Otherwise the cached file is kept as it is, with a warning, and only the upstream rows dated AFTER
//      its last day, which it does not already hold, go into `<file minus .csv>.topup.csv` beside it. The
//      loader reads both. This is the case for the seasons cached from Sackmann's repos: TML spells a few
//      names differently, and has no Challenger qualifying, so its copy is never a strict superset of
//      them; replacing would lose matches, and doing nothing would lose the second half of the year.
//
// One request (the index) when nothing is new, at most `maxFetches` files in a run, one at a time with a
// pause; what a run did not get to is picked up by the next one.

const STATE_FILE = "topup-state.json";
/** The index is not asked again sooner than this after a run that finished its list. */
const MIN_CHECK_MS = 3 * 3_600_000;

interface TopUpState {
  checkedAt?: string;
  /** Per season file: the upstream copy handled last, and the size of what the cache held once it was. */
  seen: Record<string, string>;
  /** Season files a run set out to bring up to date and has not finished: the corpus is between two
   *  states while one is listed (see `pendingTopUps`). */
  pending?: string[];
  /** Season files whose text is TML's own copy (created from it, or replaced by it), with the size it had:
   *  a file of another size since is somebody else's, copied over it. */
  ours?: Record<string, number>;
  /** When a season file, or the rows beside it, was last written (the run's `now`). */
  wrote?: Record<string, string>;
}

/** A TML-born file is replaced by TML's newer copy unless that has shrunk by more than this share: a name
 *  corrected upstream makes the newer copy "no superset" by the names, and must not freeze the file. */
const MAY_SHRINK = 0.02;

const readState = (dir: string): TopUpState => {
  try { return { seen: {}, ...JSON.parse(readFileSync(resolve(dir, STATE_FILE), "utf8")) }; } catch { return { seen: {} }; }
};

/** The season files whose top-up was begun and not finished (a download failed, or the run's limit was
 *  reached): a corpus read now has one feed or tour newer than another. Empty when the state is lost. */
export const pendingTopUps = (dir: string = eloCacheDir()): string[] => readState(dir).pending ?? [];

/** When the top-up last gave a tour new rows (an ISO time), if it ever did. */
export function lastTopUpWrite(tour: Tour, dir: string = eloCacheDir()): string | undefined {
  const times = Object.entries(readState(dir).wrote ?? {}).filter(([file]) => file.startsWith(`${tour}_`)).map(([, at]) => at);
  return times.sort().at(-1);
}

export interface TopUpOptions {
  dir?: string;
  now?: Date;
  /** GET a URL as text; throws on any failure. */
  get?: (url: string) => Promise<string>;
  pauseMs?: number;
  maxFetches?: number;
  /** No download is begun after this time (epoch ms); what is left is deferred. */
  until?: number;
  warn?: (message: string) => void;
}

export interface TopUpResult {
  /** False when the index was asked too recently to ask again: nothing was requested at all. */
  asked: boolean;
  /** Files downloaded, by upstream URL. */
  fetched: string[];
  created: string[];
  replaced: string[];
  /** Cached files kept, with the later rows written beside them. */
  toppedUp: string[];
  /** Left for the next run because this one's download limit was reached. */
  deferred: string[];
}

interface Line { line: string; key: string; day: number; date: number; played: boolean }

/** A season file's rows with what identifies a match across upstreams: who beat whom in which round.
 *  Ids are left out on purpose (Sackmann's and the ATP's differ), and so is the date (see SAME_MATCH_DAYS). */
function seasonLines(csv: string): { header: string; lines: Line[] } {
  const [header = "", ...rest] = csv.replace(/^\uFEFF/, "").split(/\r?\n/);
  const cols = header.split(",");
  const [iWin, iLose, iRound, iDate, iScore] =
    ["winner_name", "loser_name", "round", "tourney_date", "score"].map((name) => cols.indexOf(name));
  const lines: Line[] = [];
  for (const line of rest) {
    if (!line) continue;
    const cells = line.split(",");
    const date = Number(cells[iDate]);
    if (!Number.isFinite(date) || !cells[iDate]) continue;
    lines.push({
      line,
      key: `${fullKey(cells[iWin] ?? "")}|${fullKey(cells[iLose] ?? "")}|${cells[iRound] ?? ""}`,
      date,
      day: dayNumber(date),
      played: iScore === -1 || /\d/.test(cells[iScore] ?? ""),
    });
  }
  return { header, lines };
}

export interface SeasonComparison {
  /** The upstream copy has at least as many rows and every played match of the cached file. */
  superset: boolean;
  oldRows: number;
  newRows: number;
  /** Played matches of the cached file that the upstream copy lacks. */
  lost: number;
}

/** Is `upstream` a superset of `cached`, in the plain sense? Compared on stable columns, not bytes. */
export function compareSeasons(cached: string, upstream: string): SeasonComparison {
  const old = seasonLines(cached).lines;
  const fresh = seasonLines(upstream).lines;
  const left = new Map<string, number>();
  for (const { key } of fresh) left.set(key, (left.get(key) ?? 0) + 1);
  let lost = 0;
  for (const { key, played } of old) {
    if (!played) continue;
    const n = left.get(key) ?? 0;
    if (n > 0) left.set(key, n - 1);
    else lost++;
  }
  return { superset: fresh.length >= old.length && lost === 0, oldRows: old.length, newRows: fresh.length, lost };
}

/** The upstream rows that come after the cached file ends and that it does not hold, as a CSV under the
 *  upstream header; null when there are none. */
export function laterRows(cached: string, upstream: string): string | null {
  const old = seasonLines(cached).lines;
  const { header, lines } = seasonLines(upstream);
  const last = Math.max(0, ...old.map((l) => l.date));
  const held = new Map<string, number[]>();
  for (const { key, day } of old) held.set(key, [...(held.get(key) ?? []), day]);
  // From the cached file's last day on: it may hold only part of that day.
  const added = lines.filter(({ key, date, day }) =>
    date >= last && !(held.get(key) ?? []).some((d) => Math.abs(d - day) <= SAME_MATCH_DAYS));
  return added.length ? `${[header, ...added.map((l) => l.line)].join("\n")}\n` : null;
}

/** The TML files behind a season file; empty when it comes from elsewhere (the women's qualifying/ITF). */
const tmlUrls = (tour: Tour, season: number, feed: SeasonFeed): string[] =>
  seasonUrls(tour, season, feed).filter((url) => url.startsWith(TML_BASE));

/** Is this season file kept by the top-up? Then no other reader downloads it. */
export const topUpOwns = (now: Date) => (tour: Tour, season: number, feed: SeasonFeed): boolean =>
  season >= now.getUTCFullYear() - 1 && tmlUrls(tour, season, feed).length > 0;

const getText = (url: string): Promise<string> => fetchText(url, "Elo top-up", url);

/** Bring the cached season files of this year and the year before up to date from TML (rules above). */
export async function topUpSeasons({
  dir = eloCacheDir(),
  now = new Date(),
  get = getText,
  pauseMs = 400,
  maxFetches = 8,
  until,
  warn = console.warn,
}: TopUpOptions = {}): Promise<TopUpResult> {
  const result: TopUpResult = { asked: false, fetched: [], created: [], replaced: [], toppedUp: [], deferred: [] };
  const statePath = resolve(dir, STATE_FILE);
  const state = readState(dir); // first run, or unreadable: starts over
  const pending = new Set(state.pending ?? []);
  const ours = { ...state.ours };
  if (state.checkedAt && now.getTime() - Date.parse(state.checkedAt) < MIN_CHECK_MS) return result;

  result.asked = true;
  const index = JSON.parse(await get(TML_INDEX_URL)) as { files?: { url?: string; mtime?: string }[] };
  const modified = new Map<string, string>();
  for (const f of index.files ?? []) if (f.url && f.mtime) modified.set(f.url, f.mtime);
  if (!modified.size) throw new Error("TML's file index lists nothing");

  mkdirSync(dir, { recursive: true });
  const save = (): void => {
    state.pending = [...pending];
    state.ours = ours;
    writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`);
  };
  const size = (path: string): number | string => (existsSync(path) ? statSync(path).size : "none");
  const today = now.toISOString().slice(0, 10);
  const year = now.getUTCFullYear();
  for (const season of [year - 1, year]) {
    for (const tour of ["ATP", "WTA"] as Tour[]) {
      for (const feed of ["main", "qual"] as SeasonFeed[]) {
        const urls = tmlUrls(tour, season, feed).filter((url) => modified.has(url));
        const file = seasonFileName(tour, season, feed);
        if (!urls.length) { pending.delete(file); continue; }
        const path = resolve(dir, file);
        const side = resolve(dir, topUpFileName(file));
        // Handled means: this upstream copy, AND the cache still holds what it held then. A cache copied
        // over, or a file deleted, since then is looked at again.
        const stamp = (): string => `${urls.map((url) => `${url}@${modified.get(url)}`).join(" ")} | ${size(path)} ${size(side)}`;
        if (state.seen[file] === stamp()) { pending.delete(file); continue; }
        // Written down before the first download: a run that dies in it leaves the file marked unfinished.
        pending.add(file);
        save();
        if (result.fetched.length + urls.length > maxFetches || (until !== undefined && Date.now() >= until)) { result.deferred.push(file); continue; }

        const parts: string[] = [];
        for (const url of urls) {
          if (result.fetched.length && pauseMs) await new Promise((done) => setTimeout(done, pauseMs));
          parts.push(await get(url));
          result.fetched.push(url);
        }
        const upstream = joinCsv(parts);
        const cached = existsSync(path) ? readFileSync(path, "utf8") : "";
        if (!cached) {
          writeFileSync(path, upstream);
          result.created.push(file);
          ours[file] = statSync(path).size;
        } else {
          const { superset, oldRows, newRows, lost } = compareSeasons(cached, upstream);
          if (superset || (ours[file] === statSync(path).size && newRows >= oldRows * (1 - MAY_SHRINK))) {
            if (cached !== upstream) {
              const kept = `${path}.replaced-${today}`;
              if (!existsSync(kept)) copyFileSync(path, kept);
              writeFileSync(path, upstream);
              result.replaced.push(file);
            }
            ours[file] = statSync(path).size;
          } else {
            delete ours[file];
            const later = laterRows(cached, upstream);
            warn(
              `Elo top-up: ${file} kept as cached — the upstream copy is no superset (${newRows} rows against ${oldRows}, ` +
                `${lost} cached matches not in it); ${later ? "its later rows go beside it" : "it has no later rows"}`,
            );
            if (later) {
              if (existsSync(side) && readFileSync(side, "utf8") !== later) copyFileSync(side, `${side}.replaced-${today}`);
              writeFileSync(side, later);
              result.toppedUp.push(file);
            }
          }
        }
        if ([result.created, result.replaced, result.toppedUp].some((files) => files.includes(file))) {
          state.wrote = { ...state.wrote, [file]: now.toISOString() };
        }
        state.seen[file] = stamp();
        pending.delete(file);
        save();
      }
    }
  }
  // A run that left files for later does not start the waiting period: the next run goes on at once.
  if (result.deferred.length) delete state.checkedAt;
  else state.checkedAt = now.toISOString();
  save();
  return result;
}
