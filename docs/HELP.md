<!--
  TennisArc in-app Help — SINGLE SOURCE OF TRUTH.
  This file is rendered verbatim inside the app (bundled via Vite `?raw`) and reads as a
  normal document on GitHub. The app and this file can never drift — they are the same bytes.

  KEEP IT CURRENT. Update this file whenever:
    • the Elo formula or its constants change  (cross-check docs/elo-formula.md + src/derive/player.ts),
    • a data source, URL, or license changes,
    • a new symbol or concept appears in the UI.

  Structure contract: each top-level "## " heading becomes one collapsible section in the
  app (the leading H1 and this comment are stripped before rendering). Keep sections short.
-->

# TennisArc — Help

## About

TennisArc shows the draw of a tennis tournament as a radial bracket: the centre is the
final, and each ring outward is an earlier round. It covers both the men's (**ATP**) and
women's (**WTA**) tours. Tap any arc to open that match, with the score and who was
expected to win it.

## Choosing a tournament

The name and year at the top say which draw is on screen. Tap it to see every other one.

- **Season** shows one year: pick the year on the line of years (or step with the arrows
  beside it), then one of its four Grand Slams or any tournament in the calendar below.
  The chips above the calendar narrow it to one tier (1000, 500 or 250).
- **Grand Slam champions** lists every year with its four champions, newest first: the
  quick way to an old draw. Tap a name to open that draw.
- **ATP** and **WTA** inside the list switch between the men's and the women's draws.

Every entry is a link, so it can be opened in a new tab or copied.

## Reading the wheel

The wheel is the whole draw at once. Each **ring** is a round — the outermost ring is
the first round, and rounds step inward until the **centre disc**, which is the final
(the champion's name sits there once the title is decided; before that it shows the
final's scheduled slot).

Each **arc** is one player in one round: a player who keeps winning reappears on every
ring further in, so a deep run reads as a wedge narrowing toward the centre. Hover over
an arc, or drag a finger sideways across the wheel, to light up that player's whole path.

- **Tap an arc** to open the match that player played in that round.
- **Tap it again**, or press **Zoom in here** on the match card, to zoom in on that part
  of the draw.
- **Tap a corner name** to zoom in on that quarter. The corners then step to the next or
  previous section, or back out to the full draw. The centre disc zooms out too.
- **Pinch** to magnify the page.
- **Find a player**: press the magnifier in the top bar, or the **/** key, and type a name, a
  seed number or a country.
- **Share** on a card copies a link that opens the same match or player.
- **Keyboard**: Tab to the wheel, then the arrow keys move between players, **Home** goes to
  the centre, **Enter** opens a match and **Escape** closes it.

A name is never cut off or shrunk until it can't be read: where it doesn't fit its arc it is
written shorter (**D-Fokina**, then **DAV**). On a small screen the outermost rings are too
fine for names, so they are thin bands of colour: **tap a band** to zoom in on that part of
the draw, where the names fit.

A tournament smaller than a Grand Slam is drawn on a smaller sheet, 32 or 64 lines, so its
wheel has fewer rings. Where it has fewer players than lines, the top seeds get a **bye**:
the empty line beside such a seed is an outline marked **Bye**, not a match still to be
played. Tapping it picks the player who goes through.

For some draws the source lists the results but not the positions on the sheet. Their line
order is rebuilt from results: every matchup is exact, the positions on the sheet are
reconstructed. The foot of the page says so when it applies.

The switch by the wheel sets what the colours mean and which list you see:

- **Court time** — how long each player has spent on court so far. The switch over its list
  turns that around: **Total so far** colours each arc by the player's hours summed up to
  that round and lists who has played longest; **This match** colours it by the length of
  that one match and lists the longest matches, each of which opens when tapped. On a
  match card a **Minutes** row under the score says how long each set took, where that was
  measured, and the line below it gives both players' time on court in the whole draw.
- **Seeds** — seeding bands, so an unseeded player deep in the draw stands out. The list
  marks each seed who lost an **upset**; the next sections explain how Elo defines one.
- **Nations** — one colour per nation. Tapping an arc or a row in the list lights up
  every player from that nation.

The four **corner names** are the top seed drawn in each quarter, dimmed once they're
out. A **striped arc** is a match in play, an arc with an **amber outline** is a
suspended one, and a **time** written on an arc is when that match is due to start.

## Elo ratings

**Elo** is a single number for a player's strength. Win and it rises, lose and it falls —
and beating a strong opponent moves it far more than beating a weak one. Newcomers start
in the low 1200s; the all-time greats peak above 2500.

The ratings TennisArc shows are **from before the tournament, and stay as they are until it
is over**. They are never updated match by match, so a player's number is the same in the
final as in the first round:

- **The tournament in progress** shows our own replay of every tour match up to the day
  before its first round. It is recomputed once a day until the first match begins, so the
  last results before the tournament are in, and is then frozen for the whole tournament.
- **Past tournaments** show the same replay, stopped before the first round. A few
  tournaments of 2026 still show [Tennis Abstract's](https://tennisabstract.com/) own weekly
  ratings, which TennisArc used for the tournament in progress until 2027.

The **Elo** list under **Seeds** says whose ratings you are looking at, and the day they
are from. Where that day is after the tournament began, the ratings were read from
Tennis Abstract while it was being played — as they were before TennisArc froze them — and can
include its results, until our replay replaces them.

Our replay reproduces [Tennis Abstract's Elo](https://www.tennisabstract.com/blog/2019/12/03/an-introduction-to-tennis-elo/).
In it, each match moves a player's rating by:

```
expected = 1 / (1 + 10^((opponentElo - myElo) / 400))
myElo    = myElo + K * (result - expected)      # result = 1 if won, 0 if lost
K        = 250 / (matchesPlayed + 5)^0.4        # fewer matches played -> bigger swings
```

We also keep a separate rating per **surface** (hard / clay / grass). The figure shown for
a surface blends the two halves equally:

```
surfaceElo = 0.5 * overallElo + 0.5 * (rating built from that surface only)
```

That's why a clay specialist's "Clay ELO" can sit well above their hard-court number.

→ Tennis Abstract's current ratings: [ATP board](https://tennisabstract.com/reports/atp_elo_ratings.html) ·
[WTA board](https://tennisabstract.com/reports/wta_elo_ratings.html)

## Win probability

From two surface-Elo ratings, the chance player A beats player B is a simple logistic
curve:

```
P(A beats B) = 1 / (1 + 10^((eloB - eloA) / 400))
```

A 100-point edge is about a 64% chance; a 200-point edge about 76%. This is exactly what
the match card means: *"Sinner was the 65% favourite on clay Elo"* says Sinner's clay Elo
was about 109 points higher before the match.

## Upsets

The **favourite** is whichever player has the higher surface Elo. When the favourite
**loses**, that's an **upset**. The **Seeds** list marks the beaten seed, and the match
card says so.

The larger the Elo gap the favourite lost from, the bigger the surprise.

## Tennis terms

- **Surface** — courts play differently: **hard**, **clay** (slower), **grass** (faster).
  Strength is tracked separately on each.
- **Seed** — before play, the strongest entrants are ranked into the draw (1, 2, 3 …) so
  they can't meet early. A *lower* seed number means a stronger expected player — the
  No. 1 seed is the top entrant.
- **Rounds** — the field halves each round: **R128 → R64 → R32 → R16 → QF**
  (quarterfinal) **→ SF** (semifinal) **→ F** (final) **→ W** (champion).
- **Bye** — a free pass past a first-round match, usually granted to top seeds. Nothing is
  played, so it counts as no win, no sets and no time on court.
- **Qualifying** — the rounds played before the tournament for its last main-draw places. Where the
  results are known, the **Qualifying** line in the list opens who qualified and the lucky losers, and a
  qualifier's card shows their qualifying matches (**Q1**, **Q2** …) above their main-draw ones.
- **Letters after a name (Q, WC, LL …)** — the letters after an unseeded player's name say how they got into the
  draw: **Q** came through qualifying, **WC** is a wild card (an invitation), **LL** a
  lucky loser (lost in the last qualifying round, then took the place of a player who
  withdrew), **PR** a protected ranking (back from a long injury), **SE** a special
  exempt and **ALT** an alternate. A player with no letters and no seed got in on their
  ranking.
- **Tour level** — the main tour spans the **Grand Slams** (the four majors) and the
  season-ending **Tour Finals** at the top, through **Masters 1000 / WTA 1000** and
  **ATP & WTA 250–500** events, plus **team events** (Davis Cup, Billie Jean King Cup).
  Below the main tour sit **Challenger** (men), **WTA 125** (women), and **ITF** events.
- **Ranking points** — separate from Elo: each event awards official points by how far a
  player advances, and those points set the world ranking.
- **W–L** — a win–loss record. **Walkovers** (W/O — opponent withdraws before play) and
  **retirements** (RET — quitting mid-match) generally don't count toward Elo.
- **Olympics** — Olympic matches don't count toward a player's Elo (they're left out of
  the ratings).

## Data & credit

TennisArc is built on open tennis data, with full credit to its sources:

- **[Jeff Sackmann / Tennis Abstract](https://github.com/JeffSackmann)** — historical
  match results, scores, durations, and player data (the `tennis_atp` and `tennis_wta`
  datasets), licensed **CC BY-NC-SA 4.0**. The Elo method and reference boards come from
  [Tennis Abstract](https://www.tennisabstract.com/).
- **[TennisMyLife](https://stats.tennismylife.org/)** — current match results in the same
  format, which keep the ratings up to date now that the datasets above are no longer
  maintained.
- **[SofaScore](https://www.sofascore.com/)** — live draws and scores for the current slam.
- **[Wayback Machine](https://web.archive.org/)** — archived historical Elo boards, used to
  calibrate the ratings.
- **[TennisMyLife](https://stats.tennismylife.org/)** — the men's qualifying results. The women's come
  from Jeff Sackmann's `tennis_wta` data, which ends in spring 2026.
- **ATP / WTA points tables** — official per-round ranking points.

Our Elo figures are a faithful *reproduction* of Tennis Abstract's public method, not a
copy of its database; an exact match isn't possible because TA's own rating code isn't
public. Spot something wrong? [Open an issue](https://github.com/tsenoner/TennisArc/issues).

*Help last updated 2027-01-02.*
