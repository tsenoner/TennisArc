import { otherTour, type SlamIndex, type Tour } from "./model";
import { pickSlam } from "./slams";
import { COLOR_DIMS, type ColorDim } from "./color";
import type { SeedSort, TimeMode } from "./derive/standings";

/**
 * A fully-resolved, shareable view. The path carries the resource (which draw);
 * the query carries the view options (which lens / seed sort) and what is open on the card (a match,
 * a player). Zoom/focus is NOT part of a Route — it rides the URL hash as session-only state (see
 * controllers/navigation.ts).
 *
 * `?sub=` is one key for two lenses, each with its own field here: under the seed lens it is the sort
 * (`sub`), under court time what the lens shows (`time`). A value only means something under its own
 * lens, so the two never meet in one URL.
 */
export interface Route {
  tour: Tour;
  year: number;
  slam: string;
  view: ColorDim; // lens / "tab"  → state.colorDim
  sub: SeedSort;  // seed sort / "subtab" → state.seedSort
  /** ?sub=match under the court-time lens → state.timeMode. Left out for "total", the default, so every
   *  view written before it existed means what it meant. */
  time?: TimeMode;
  match?: string;  // ?match= the match on the card → state.selected
  player?: string; // ?p= the picked player → state.pinnedId
}

/** What a match or player id may look like. Whether it names anything is for the loaded draw to say. */
const ID = /^[\w.-]{1,40}$/;
/** What a tournament's name in the address may look like: "wimbledon", "indian-wells", "s-hertogenbosch".
 *  Whether the tour has it is for the manifest to say, as it is for the year. */
const EVENT = /^[a-z0-9-]{2,40}$/;

/**
 * Tolerant parse of `location.pathname` + `location.search` into whatever fields
 * are present and pass a syntactic whitelist. Never throws and never applies
 * defaults or consults the slam manifest — that validation belongs to the caller,
 * which has the index. Unknown/malformed fields are simply omitted.
 */
export function parseRoute(pathname: string, search: string): Partial<Route> {
  const out: Partial<Route> = {};

  // Path: /{tour}/{year}/{slam}. Parsed positionally and independently, so one bad
  // segment never poisons the others; leading/trailing slashes and extras are dropped.
  const [tourSeg, yearSeg, slamSeg] = pathname.split("/").filter(Boolean);
  if (tourSeg) {
    const t = tourSeg.toUpperCase();
    if (t === "ATP" || t === "WTA") out.tour = t;
  }
  if (yearSeg && /^\d{4}$/.test(yearSeg)) out.year = Number(yearSeg);
  if (slamSeg && EVENT.test(slamSeg)) out.slam = slamSeg;

  // Query: order-independent, unknown keys ignored. A seed sort is captured even under a
  // non-seed view (inert) — buildRoute drops it on the next canonicalization. `sub=match` is
  // read under court time only: under another lens it is nothing, and is not kept for later.
  const params = new URLSearchParams(search);
  const view = params.get("view");
  if (view && (COLOR_DIMS as string[]).includes(view)) out.view = view as ColorDim;
  const sub = params.get("sub");
  if (sub === "seed" || sub === "elo") out.sub = sub;
  else if (sub === "match" && (out.view ?? "time") === "time") out.time = sub;
  const match = params.get("match");
  if (match && ID.test(match)) out.match = match;
  const player = params.get("p");
  if (player && ID.test(player)) out.player = player;

  return out;
}

/**
 * Canonical relative URL (path + query, no hash) for a fully-resolved view.
 * Lowercases the tour; omits the default view (`time`) and the default/inert sub
 * so the bare path means the default view (and `?sub=match` alone is court time, one
 * match at a time). Query keys are emitted in one order (view, sub, match, p)
 * for stable, cache-friendly URLs.
 */
export function buildRoute(r: Route): string {
  const path = `/${r.tour.toLowerCase()}/${r.year}/${r.slam}`;
  const params = new URLSearchParams();
  if (r.view !== "time") params.set("view", r.view);
  if (r.view === "seed" && r.sub === "elo") params.set("sub", r.sub);
  if (r.view === "time" && r.time === "match") params.set("sub", r.time);
  if (r.match) params.set("match", r.match);
  if (r.player) params.set("p", r.player);
  const q = params.toString();
  return q ? `${path}?${q}` : path;
}

/**
 * Validate a parsed candidate against the manifest, filling defaults. The resource (tour/year/slam)
 * must actually exist; an absent/stale/partial one falls back to the tour's default slam, then to the
 * other tour, so any link still resolves to a real draw. Lens and sort were whitelisted at parse, so
 * they only need their defaults (the court-time mode too: parseRoute reads it under its own lens
 * only). Year 0 (the loading gate) means the manifest has no slams at all.
 * A match and a player belong to one draw: they are kept only when the link's own draw is the one
 * it resolved to, and it is the loaded draw that later says whether they exist (navigation.ts).
 */
export function resolveRoute(want: Partial<Route>, index: SlamIndex): Route {
  const view = want.view ?? "time", sub = want.sub ?? "seed";
  const wanted = want.tour ?? "ATP";
  for (const tour of [wanted, otherTour(wanted)]) {
    const slam = pickSlam(index, tour, want.year, want.slam);
    if (!slam) continue;
    const named = tour === want.tour && slam.year === want.year && slam.slam === want.slam;
    return {
      tour, ...slam, view, sub,
      ...(want.time === "match" ? { time: want.time } : {}),
      ...(named && want.match ? { match: want.match } : {}),
      ...(named && want.player ? { player: want.player } : {}),
    };
  }
  return { tour: wanted, year: 0, slam: "", view, sub };
}
