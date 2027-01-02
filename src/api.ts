import { roundNames, withoutPlaceholders, type Snapshot, type SlamIndex, type Tour, snapshotPath } from "./model";

/** The data host the app is built for (the `data` branch), if any. Read when asked, not once at load. */
export const dataHost = (): string | undefined =>
  (import.meta.env.VITE_DATA_BASE_URL as string | undefined) || undefined;
/** Where an answer came from: the data host, or the copy of the data that ships with the site. With a data
 *  host configured that copy is an archive, weeks old by design, and only read when the host didn't answer. */
export type DataSource = "branch" | "seed";
export interface Sourced<T> { data: T; source: DataSource; }
const trim = (u: string): string => u.replace(/\/+$/, "");

// Requests index.html started before this bundle arrived (its early-data script), by URL: the JSON, or a
// rejection. Each is adopted at most once, and whatever is left goes when the first draw has been asked
// for: an answer from page load must never stand in for a later fetch.
const page = globalThis as { __tennisarcEarly?: Record<string, Promise<unknown>> };
function adoptEarly(url: string): Promise<unknown> | undefined {
  const answer = page.__tennisarcEarly?.[url];
  if (answer) delete page.__tennisarcEarly![url];
  return answer;
}

async function fetchJson(url: string, cache: RequestCache): Promise<unknown> {
  const res = await fetch(url, { cache });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

export async function tryFetch<T>(url: string, valid: (x: any) => boolean, cache: RequestCache = "no-cache"): Promise<T | null> {
  try {
    const data = await (adoptEarly(url) ?? fetchJson(url, cache));
    return valid(data) ? (data as T) : null;
  } catch {
    return null;
  }
}

const validSnapshot = (s: any): boolean => typeof s?.schemaVersion === "number" && s.schemaVersion >= 1;
const validIndex = (i: any): boolean => typeof i?.schemaVersion === "number" && Array.isArray(i?.slams);

async function fetchData<T>(file: string, valid: (x: any) => boolean, baseUrl: string | undefined): Promise<Sourced<T> | null> {
  if (baseUrl) {
    const ext = await tryFetch<T>(`${trim(baseUrl)}/${file}`, valid);
    if (ext) return { data: ext, source: "branch" };
  }
  const seed = await tryFetch<T>(`/data/${file}`, valid);
  return seed && { data: seed, source: "seed" };
}

/** Fetch the slam manifest (external base URL first, then same-origin seed), and say which answered. */
export function fetchIndex(baseUrl: string | undefined = dataHost()): Promise<Sourced<SlamIndex> | null> {
  return fetchData<SlamIndex>("index.json", validIndex, baseUrl);
}

/** Fetch one slam snapshot by tour/year/slam (external base URL first, then same-origin seed), and say
 *  which answered. */
export async function fetchSnapshot(
  tour: Tour, year: number, slam: string, baseUrl: string | undefined = dataHost(),
): Promise<Sourced<Snapshot> | null> {
  const pending = fetchData<Snapshot>(snapshotPath(tour, year, slam), validSnapshot, baseUrl);
  delete page.__tennisarcEarly; // the request above has taken what it could use
  const got = await pending;
  // the sources disagree on names ("R64", "1/32", "Round of 64"); the size of the draw doesn't
  return got && { ...got, data: { ...withoutPlaceholders(got.data), rounds: roundNames(got.data.rounds) } };
}
