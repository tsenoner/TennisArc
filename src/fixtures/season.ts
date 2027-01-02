// A manifest with a whole season in it, for tests and for looking at the tournament browser: the real 2026
// calendars of both tours down to the 250s (names, tiers, dates, surfaces and winners from the TML match
// files), on top of Grand Slams the way manifests held them before tiers and dates existed.
import type { AvailableSlam, SlamIndex, SlamStatus, Tier, Tour } from "../model";

type Row = [tour: Tour, slam: string, name: string, tier: Tier, start: string, end: string, surface: string, drawSize: number, champion: string];
const TOUR_EVENTS: Row[] = [
  ["ATP", "brisbane", "Brisbane", "250", "2026-01-04", "2026-01-10", "Hard", 32, "Daniil Medvedev"],
  ["ATP", "hong-kong", "Hong Kong", "250", "2026-01-05", "2026-01-11", "Hard", 28, "Alexander Bublik"],
  ["ATP", "auckland", "Auckland", "250", "2026-01-12", "2026-01-18", "Hard", 32, "Jakub Mensik"],
  ["ATP", "adelaide", "Adelaide", "250", "2026-01-12", "2026-01-18", "Hard", 28, "Tomas Machac"],
  ["ATP", "montpellier", "Montpellier", "250", "2026-02-02", "2026-02-08", "Hard", 28, "Felix Auger-Aliassime"],
  ["ATP", "rotterdam", "Rotterdam", "500", "2026-02-09", "2026-02-15", "Hard", 32, "Alex de Minaur"],
  ["ATP", "dallas", "Dallas", "500", "2026-02-09", "2026-02-15", "Hard", 32, "Ben Shelton"],
  ["ATP", "buenos-aires", "Buenos Aires", "250", "2026-02-09", "2026-02-15", "Clay", 28, "Francisco Cerundolo"],
  ["ATP", "doha", "Doha", "500", "2026-02-16", "2026-02-22", "Hard", 32, "Carlos Alcaraz"],
  ["ATP", "delray-beach", "Delray Beach", "250", "2026-02-16", "2026-02-22", "Hard", 28, "Sebastian Korda"],
  ["ATP", "rio-de-janeiro", "Rio de Janeiro", "500", "2026-02-16", "2026-02-22", "Clay", 32, "Tomas Martin Etcheverry"],
  ["ATP", "dubai", "Dubai", "500", "2026-02-23", "2026-03-01", "Hard", 32, "Daniil Medvedev"],
  ["ATP", "acapulco", "Acapulco", "500", "2026-02-23", "2026-03-01", "Hard", 32, "Flavio Cobolli"],
  ["ATP", "santiago", "Santiago", "250", "2026-02-23", "2026-03-01", "Clay", 28, "Luciano Darderi"],
  ["ATP", "indian-wells", "Indian Wells", "1000", "2026-03-04", "2026-03-15", "Hard", 96, "Jannik Sinner"],
  ["ATP", "miami", "Miami", "1000", "2026-03-19", "2026-03-30", "Hard", 96, "Jannik Sinner"],
  ["ATP", "marrakech", "Marrakech", "250", "2026-03-30", "2026-04-05", "Clay", 28, "Rafael Jodar"],
  ["ATP", "houston", "Houston", "250", "2026-03-30", "2026-04-05", "Clay", 28, "Tommy Paul"],
  ["ATP", "bucharest", "Bucharest", "250", "2026-03-31", "2026-04-06", "Clay", 28, "Mariano Navone"],
  ["ATP", "monte-carlo", "Monte Carlo", "1000", "2026-04-05", "2026-04-12", "Clay", 56, "Jannik Sinner"],
  ["ATP", "munich", "Munich", "500", "2026-04-13", "2026-04-19", "Clay", 32, "Ben Shelton"],
  ["ATP", "rome", "Rome", "1000", "2026-04-13", "2026-04-24", "Clay", 96, "Jannik Sinner"],
  ["ATP", "barcelona", "Barcelona", "500", "2026-04-13", "2026-04-19", "Clay", 32, "Arthur Fils"],
  ["ATP", "madrid", "Madrid", "1000", "2026-04-22", "2026-05-03", "Clay", 96, "Jannik Sinner"],
  ["ATP", "geneva", "Geneva", "250", "2026-05-17", "2026-05-23", "Clay", 28, "Learner Tien"],
  ["ATP", "hamburg", "Hamburg", "500", "2026-05-17", "2026-05-23", "Clay", 32, "Ignacio Buse"],
  ["ATP", "stuttgart", "Stuttgart", "250", "2026-06-08", "2026-06-14", "Grass", 28, "Ben Shelton"],
  ["ATP", "s-hertogenbosch", "'s-Hertogenbosch", "250", "2026-06-08", "2026-06-14", "Grass", 28, "Kamil Majchrzak"],
  ["ATP", "queens-club", "Queen's Club", "500", "2026-06-15", "2026-06-21", "Grass", 32, "Francisco Cerundolo"],
  ["ATP", "halle", "Halle", "500", "2026-06-15", "2026-06-21", "Grass", 32, "Frances Tiafoe"],
  ["ATP", "mallorca", "Mallorca", "250", "2026-06-21", "2026-06-27", "Grass", 28, "Alejandro Davidovich Fokina"],
  ["ATP", "eastbourne", "Eastbourne", "250", "2026-06-22", "2026-06-28", "Grass", 28, "Zizou Bergs"],
  ["ATP", "gstaad", "Gstaad", "250", "2026-07-13", "2026-07-19", "Clay", 28, "Stefanos Tsitsipas"],
  ["ATP", "bastad", "Bastad", "250", "2026-07-13", "2026-07-19", "Clay", 28, "Andrey Rublev"],
  ["ATP", "umag", "Umag", "250", "2026-07-13", "2026-07-19", "Clay", 28, "Daniel Merida"],
  ["ATP", "kitzbuhel", "Kitzbuhel", "250", "2026-07-20", "2026-07-26", "Clay", 28, "Quentin Halys"],
  ["ATP", "estoril", "Estoril", "250", "2026-07-20", "2026-07-26", "Clay", 28, "Luca Van Assche"],
  ["ATP", "washington", "Washington", "500", "2026-07-27", "2026-08-02", "Hard", 32, "Taylor Fritz"],
  ["ATP", "los-cabos", "Los Cabos", "250", "2026-07-27", "2026-08-02", "Hard", 28, "Arthur Gea"],
  ["ATP", "canada", "Canada", "1000", "2026-08-02", "2026-08-13", "Hard", 96, "Ben Shelton"],
  ["ATP", "cincinnati", "Cincinnati", "1000", "2026-08-13", "2026-08-24", "Hard", 96, "Arthur Fils"],
  ["ATP", "winston-salem", "Winston-Salem", "250", "2026-08-23", "2026-08-29", "Hard", 48, "Ignacio Buse"],
  ["ATP", "hangzhou", "Hangzhou", "250", "2026-09-23", "2026-09-29", "Hard", 28, "Daniil Medvedev"],
  ["ATP", "chengdu", "Chengdu", "250", "2026-09-23", "2026-09-29", "Hard", 28, "Alejandro Davidovich Fokina"],
  ["ATP", "tokyo", "Tokyo", "500", "2026-09-30", "2026-10-06", "Hard", 32, "Carlos Alcaraz"],
  ["ATP", "beijing", "Beijing", "500", "2026-09-30", "2026-10-06", "Hard", 32, "Novak Djokovic"],
  ["ATP", "shanghai", "Shanghai", "1000", "2026-10-07", "2026-10-18", "Hard", 96, "Alejandro Davidovich Fokina"],
  ["ATP", "lyon", "Lyon", "250", "2026-10-19", "2026-10-25", "Hard", 28, "Lorenzo Musetti"],
  ["ATP", "brussels", "Brussels", "250", "2026-10-19", "2026-10-25", "Hard", 28, "Tallon Griekspoor"],
  ["ATP", "almaty", "Almaty", "250", "2026-10-19", "2026-10-25", "Hard", 28, "Daniil Medvedev"],
  ["ATP", "basel", "Basel", "500", "2026-10-26", "2026-11-01", "Hard", 32, "Valentin Vacherot"],
  ["ATP", "vienna", "Vienna", "500", "2026-10-26", "2026-11-01", "Hard", 32, "Carlos Alcaraz"],
  ["ATP", "paris", "Paris", "1000", "2026-11-02", "2026-11-09", "Hard", 56, "Carlos Alcaraz"],
  ["ATP", "stockholm", "Stockholm", "250", "2026-11-08", "2026-11-14", "Hard", 28, "Taylor Fritz"],
  ["ATP", "atp-finals", "ATP Finals", "finals", "2026-11-15", "2026-11-21", "Hard", 8, "Carlos Alcaraz"],
  ["WTA", "auckland", "Auckland", "250", "2026-01-04", "2026-01-10", "Hard", 32, "Elina Svitolina"],
  ["WTA", "brisbane", "Brisbane", "500", "2026-01-04", "2026-01-10", "Hard", 48, "Aryna Sabalenka"],
  ["WTA", "hobart", "Hobart", "250", "2026-01-12", "2026-01-18", "Hard", 32, "Elisabetta Cocciaretto"],
  ["WTA", "adelaide", "Adelaide", "500", "2026-01-12", "2026-01-18", "Hard", 30, "Mirra Andreeva"],
  ["WTA", "ostrava", "Ostrava", "250", "2026-02-01", "2026-02-07", "Hard", 30, "Katie Boulter"],
  ["WTA", "cluj-napoca", "Cluj-Napoca", "250", "2026-02-01", "2026-02-07", "Hard", 32, "Sorana Cirstea"],
  ["WTA", "abu-dhabi", "Abu Dhabi", "500", "2026-02-01", "2026-02-07", "Hard", 28, "Sara Bejlek"],
  ["WTA", "doha", "Doha", "1000", "2026-02-08", "2026-02-15", "Hard", 56, "Karolina Muchova"],
  ["WTA", "dubai", "Dubai", "1000", "2026-02-15", "2026-02-22", "Hard", 56, "Jessica Pegula"],
  ["WTA", "austin", "Austin", "250", "2026-02-23", "2026-03-01", "Hard", 32, "Peyton Stearns"],
  ["WTA", "merida", "Merida", "500", "2026-02-23", "2026-03-01", "Hard", 28, "Cristina Bucsa"],
  ["WTA", "indian-wells", "Indian Wells", "1000", "2026-03-04", "2026-03-15", "Hard", 96, "Aryna Sabalenka"],
  ["WTA", "miami", "Miami", "1000", "2026-03-17", "2026-03-28", "Hard", 96, "Aryna Sabalenka"],
  ["WTA", "charleston", "Charleston", "500", "2026-03-30", "2026-04-05", "Clay", 48, "Jessica Pegula"],
  ["WTA", "bogota", "Bogota", "250", "2026-03-30", "2026-04-05", "Clay", 32, "Marie Bouzkova"],
  ["WTA", "linz", "Linz", "500", "2026-04-06", "2026-04-12", "Clay", 28, "Mirra Andreeva"],
  ["WTA", "stuttgart", "Stuttgart", "500", "2026-04-13", "2026-04-19", "Clay", 28, "Elena Rybakina"],
  ["WTA", "rouen", "Rouen", "250", "2026-04-13", "2026-04-19", "Clay", 32, "Marta Kostyuk"],
  ["WTA", "madrid", "Madrid", "1000", "2026-04-21", "2026-05-02", "Clay", 96, "Marta Kostyuk"],
  ["WTA", "rome", "Rome", "1000", "2026-05-05", "2026-05-16", "Clay", 96, "Elina Svitolina"],
  ["WTA", "strasbourg", "Strasbourg", "500", "2026-05-17", "2026-05-23", "Clay", 28, "Emma Navarro"],
  ["WTA", "rabat", "Rabat", "250", "2026-05-18", "2026-05-24", "Clay", 32, "Petra Marcinko"],
  ["WTA", "queens-club", "Queen's Club", "500", "2026-06-08", "2026-06-14", "Grass", 28, "Donna Vekic"],
  ["WTA", "s-hertogenbosch", "'s-Hertogenbosch", "250", "2026-06-08", "2026-06-14", "Grass", 32, "Robin Montgomery"],
  ["WTA", "nottingham", "Nottingham", "250", "2026-06-15", "2026-06-21", "Grass", 32, "Marie Bouzkova"],
  ["WTA", "berlin", "Berlin", "500", "2026-06-15", "2026-06-21", "Grass", 28, "Linda Noskova"],
  ["WTA", "bad-homburg", "Bad Homburg", "500", "2026-06-21", "2026-06-27", "Grass", 32, "Karolina Muchova"],
  ["WTA", "eastbourne", "Eastbourne", "250", "2026-06-22", "2026-06-28", "Grass", 32, "Madison Keys"],
  ["WTA", "athens", "Athens", "250", "2026-07-13", "2026-07-19", "Hard", 32, "Barbora Krejcikova"],
  ["WTA", "iasi", "Iasi", "250", "2026-07-13", "2026-07-19", "Clay", 32, "Mayar Sherif"],
  ["WTA", "prague", "Prague", "250", "2026-07-20", "2026-07-26", "Hard", 32, "Lilli Tagger"],
  ["WTA", "hamburg", "Hamburg", "250", "2026-07-20", "2026-07-26", "Clay", 32, "Tamara Korpatsch"],
  ["WTA", "washington", "Washington", "500", "2026-07-27", "2026-08-02", "Hard", 28, "Alexandra Eala"],
  ["WTA", "memphis", "Memphis", "250", "2026-07-27", "2026-08-02", "Hard", 32, "Kristina Liutova"],
  ["WTA", "toronto", "Toronto", "1000", "2026-08-02", "2026-08-13", "Hard", 96, "Iga Swiatek"],
  ["WTA", "cincinnati", "Cincinnati", "1000", "2026-08-13", "2026-08-24", "Hard", 96, "Coco Gauff"],
  ["WTA", "monterrey", "Monterrey", "500", "2026-08-24", "2026-08-30", "Hard", 28, "Diane Parry"],
  ["WTA", "guadalajara", "Guadalajara", "500", "2026-09-13", "2026-09-19", "Hard", 32, "Iva Jovic"],
  ["WTA", "sao-paulo", "Sao Paulo", "250", "2026-09-15", "2026-09-21", "Hard", 32, "Kaitlin Quevedo"],
  ["WTA", "seoul", "Seoul", "250", "2026-09-21", "2026-09-27", "Hard", 32, "Kimberly Birrell"],
  ["WTA", "singapore", "Singapore", "500", "2026-09-21", "2026-09-27", "Hard", 32, "Leylah Fernandez"],
  ["WTA", "beijing", "Beijing", "1000", "2026-09-30", "2026-10-11", "Hard", 128, "Qinwen Zheng"],
  ["WTA", "wuhan", "Wuhan", "1000", "2026-10-12", "2026-10-19", "Hard", 64, "Maja Chwalinska"],
  ["WTA", "ningbo", "Ningbo", "500", "2026-10-19", "2026-10-25", "Hard", 32, "Elena Rybakina"],
  ["WTA", "osaka", "Osaka", "250", "2026-10-19", "2026-10-25", "Hard", 32, "Katerina Siniakova"],
  ["WTA", "guangzhou", "Guangzhou", "250", "2026-10-26", "2026-11-01", "Hard", 32, "Harriet Dart"],
  ["WTA", "tokyo", "Tokyo", "500", "2026-10-26", "2026-11-01", "Hard", 32, "Diana Shnaider"],
  ["WTA", "hong-kong", "Hong Kong", "250", "2026-11-02", "2026-11-08", "Hard", 32, "Claire Liu"],
  ["WTA", "chennai", "Chennai", "250", "2026-11-03", "2026-11-09", "Hard", 32, "Magda Linette"],
  ["WTA", "wta-finals", "WTA Finals", "finals", "2026-11-08", "2026-11-14", "Hard", 8, "Mirra Andreeva"],
];

const SLAMS: Array<[slam: string, name: string, surface: string]> = [
  ["australian-open", "Australian Open", "Hard"], ["roland-garros", "Roland Garros", "Clay"],
  ["wimbledon", "Wimbledon", "Grass"], ["us-open", "US Open", "Hard"],
];
/** The 2026 Grand Slams as a manifest writes them now: with their days and their champion. */
const SLAMS_2026: Record<Tour, Array<[start: string, end: string, champion: string]>> = {
  ATP: [["2026-01-18", "2026-02-01", "Carlos Alcaraz"], ["2026-05-24", "2026-06-07", "Alexander Zverev"],
    ["2026-06-29", "2026-07-12", "Jannik Sinner"], ["2026-08-30", "2026-09-13", "Alexander Zverev"]],
  WTA: [["2026-01-18", "2026-01-31", "Elena Rybakina"], ["2026-05-24", "2026-06-06", "Mirra Andreeva"],
    ["2026-06-29", "2026-07-11", "Linda Noskova"], ["2026-08-30", "2026-09-12", "Elena Rybakina"]],
};

const GENERATED = "2026-12-31T00:00:00.000Z";
const entry = (tour: Tour, year: number, slam: string, name: string, surface: string, drawSize: number, status: SlamStatus = "complete"): AvailableSlam =>
  ({ tour, year, slam, name, surface, status, generatedAt: GENERATED, drawSize });

/** The manifest. `from` is the first year of Grand Slams without the new fields (2020 has no Wimbledon, as
 *  it had none); `status` overrides the status of the draws it names ("ATP:2026:paris"). */
export function seasonIndex(opts: { from?: number; status?: Record<string, SlamStatus> } = {}): SlamIndex {
  const slams: AvailableSlam[] = [];
  for (const tour of ["ATP", "WTA"] as const) {
    for (let year = opts.from ?? 2009; year <= 2025; year++) {
      for (const [slam, name, surface] of SLAMS) {
        if (year === 2020 && slam === "wimbledon") continue;
        slams.push(entry(tour, year, slam, name, surface, 128));
      }
    }
    SLAMS.forEach(([slam, name, surface], i) => {
      const [start, end, champion] = SLAMS_2026[tour][i];
      slams.push({ ...entry(tour, 2026, slam, name, surface, 128), tier: "slam", start, end, champion });
    });
  }
  for (const [tour, slam, name, tier, start, end, surface, drawSize, champion] of TOUR_EVENTS) {
    slams.push({ ...entry(tour, 2026, slam, name, surface, drawSize), tier, start, end, ...(champion ? { champion } : {}) });
  }
  for (const s of slams) {
    const status = opts.status?.[`${s.tour}:${s.year}:${s.slam}`];
    if (status) { s.status = status; if (status !== "complete") delete s.champion; }
  }
  return { schemaVersion: 2, generatedAt: GENERATED, slams };
}
