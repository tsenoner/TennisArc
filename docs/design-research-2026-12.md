# TennisArc: design direction and a five-round plan

25 December 2026. Written for whoever implements the redesign.

## The short version

TennisArc has one strong idea, the round draw, and almost everything around it takes space away from it. On a phone in portrait the wheel is 362px inside a box 637px high. On a phone held sideways it is 153px. Opening a match shrinks it further, on a desktop from 754px to 673px, and opening Details takes it to 280px. On that small wheel every label is under 9px, and tapping a name opens a match from a different round than the ring says.

The plan fixes this in five releases, each safe to ship alone:

1. **A match card, and a wheel that never moves.** A scoreboard card replaces the strip and the Details sheet. The wheel gets one fixed size per screen.
2. **A wheel you can read.** Ring depths follow the screen, labels never go below 11px, and zoom works by touch.
3. **Colour and controls that tell the truth.** New ramps, no fading for state, a two-row phone header with 44px targets.
4. **Find, follow and share.** Player search, a list view, links to a match, and full keyboard use.
5. **The whole fortnight.** Good screens for before, during and after a slam, real statistics, share images.

The Australian Open is next. The draw is due around 14 January 2027 and the first live refresh can run from about 8 January, so rounds 1 and 2 are the ones worth finishing before then.

## What the evidence says

### Space is lost where the wheel has none to spare

The wheel is a circle, so it is limited by the shorter side of its box. Every pixel the layout takes from that side is lost to the wheel, and every pixel on the longer side is free. Today the app takes from the wrong side at almost every size: the strip and legend take height on a desktop, and a 280px panel takes width on a portrait tablet.

I measured the current build and a separate prototype that already exists in the scratchpad (`wt/`, served on port 4318; I read it and did not change it).

| Screen | Wheel today | Today, match open | Prototype, idle and open |
|---|---|---|---|
| Phone 390x844 | 362 | 362, moved 12px down | 374, does not move |
| Phone 360x640 | 332 | 332, moved 12px | 344, does not move |
| Phone 320x568 | 292 | 292, moved 11px | 304, does not move |
| Phone sideways 844x390 | 153 | 118 | 314, does not move |
| Tablet 820x1180 | 500 | 500, moved 9px | 708, does not move |
| Laptop 1280x800 | 654 | 573 | 734, does not move |
| Desktop 1440x900 | 754 | 673 | 834, does not move |
| Desktop 1920x1080 | 934 | 853 | 1014, does not move |

The 12px shift sounds harmless. It is not: an outermost arc on a phone is 8px wide, and the audit found that after the shift the same point hits a different arc in 124 of 128 cases. That is why tapping an arc twice to zoom worked in 0 of 15 tries.

Android's guidance is similar: supporting content goes beside the main content in a wide window, and can move to a sheet at the bottom or side in a narrow one ([canonical layouts](https://developer.android.com/develop/ui/compose/layouts/adaptive/canonical-layouts)). Nielsen Norman Group lists covering the content people still need as a known problem of such sheets, so the plan puts this area in free space, where it covers nothing ([bottom sheets](https://www.nngroup.com/articles/bottom-sheet/)).

### The match strip fails for a reason every scoreboard has solved

The owner dislikes the strip, and the measurements agree. At 1920px the two names are 1,265px apart. On a 390px phone the caption needs 186px for a live match and gets 147px, so the word "live" is cut off. In 4 of 25 five-set matches at 390px, and in all 25 at 320px, the score overlaps a name.

The products inspected all use the same skeleton: two stacked rows, one right-aligned column per set, set winner in full ink, set loser dimmed, tiebreak points as superscripts. This holds for [ESPN](https://www.espn.com/tennis/scoreboard/_/date/20260913), the [WTA](https://www.wtatennis.com/tournaments/2082/austin/2024/scores/LS018), [Flashscore](https://www.flashscoreusa.com/game/tennis/shelton-ben-QNuG0Gzb/alcaraz-garfia-carlos-UkhgIFEq/?mid=8fQuXC5S) and [Apple Sports](https://www.apple.com/newsroom/2025/06/apple-sports-serves-up-tennis-just-in-time-for-wimbledon/). Google's card, known here only from the transcription in issue #187, is the common form. Products do differ on where live points sit: Google puts them right of the sets, the WTA left, Apple in the centre. The plan follows Google, which also reads in time order.

### Labels are too small to read, and cut in ways fans would not accept

At 390px all 164 labels are under 9px with a median of 5.3px. The cause is structural. The SVG has a fixed 700-unit drawing area and label sizes are clamped in those units, so a "7.5" label becomes 3.9px when the wheel is 362px wide.

Reading speed falls sharply below an x-height of about 0.2 degrees ([Legge and Bigelow](https://legge.dl8.umn.edu/sites/legge.psych.umn.edu/files/2020-08/Legge%20Bigelow%202011%20Does%20size%20matter%20for%20reading%3F%20A%20review%20of%20findings%20from%20vision%20science%20and%20typography.pdf)), and Apple's smallest recommended iOS text is 11pt ([typography](https://developer.apple.com/design/human-interface-guidelines/typography)). The plan uses 11px as a hard floor and shows nothing rather than something smaller.

Names are also wrong. The code takes the last word, so the wheel says "Minaur", "Fokina", "Agut" and "Jr". Wimbledon had the same space problem on its scoreboards and settled on an initial, a hyphen and the second name, as in "D-Fokina" ([Rothenberg](https://www.benrothenberg.com/p/wimbledon-scores-scoreboard-names-graphics-tennis-names-what-d-fokina-is-on-screen-at-wimbledon)). In the seed data, 85 of 1,187 players have names of three or more words. Some are middle names ("Juan Manuel Cerundolo") and some are compound surnames ("Roberto Carballés Baena"), so a rule about particles is not enough and a short exceptions list is needed.

### The rings and the matches disagree

An arc in the ring labelled "SF" shows a player who reached the semi-final. Tapping it opens the quarter-final he won to get there. I confirmed this in both builds: the arcs in the F, SF, QF and R16 rings open the semi-final, quarter-final, round of 16 and round of 32. The colour of each arc already follows the ring label, because court time is summed through that round. Only the tap target, the live marking and the schedule tag are one round off, so this is a small fix with a large effect.

### Some of what the app shows is untrue

I scanned all 115 snapshots in `public/data` (14,605 matches).

- **Tiebreak points are ambiguous.** The data keeps only the first player's points. When the first player won the set that is the winner's number, otherwise it is the loser's. Both sides can be worked out for 2,987 of 4,908 tiebreak sets (61%). For the other 1,921 the loser's points are unknown until the data is refilled. Another 31 sets carry a value that is not a tiebreak at all, mostly long deciding sets.
- **The prototype repeats this error.** For Sinner v Struff it prints "6⁷" beside Struff. The 7 is Sinner's. This must not ship.
- **328 retirements and 47 walkovers** look like normal wins.
- **Statistics are two rows deep.** Every match with statistics has only aces and double faults, so a "Stats" button would open onto almost nothing today.
- **27 draws from 2018 to 2022** name their rounds "1/32", "1/16" and "1/8".
- **Legends promise colours that do not exist.** The Country lens draws all 255 arcs in one fill.

### Colour carries too many meanings and too little order

The Time ramp runs blue, gold, orange. Its lightness goes up and then down, so in greyscale the middle looks like the maximum. For a fan with deuteranopia the gold and orange nearly merge: the difference drops from 37.9 to 12.8. Crameri and colleagues show why a ramp should change evenly in lightness ([Nature Communications](https://www.nature.com/articles/s41467-020-19160-7)). GitLab and Customer.io both reverse the ramp between light and dark themes so the strongest value stands out most in each ([GitLab](https://design.gitlab.com/data-visualization/color), [Pluma](https://pluma.customer.io/data-visualization/colors)). TennisArc uses one Seed ramp for both, which hides seeds 17 to 32 on dark at 1.16:1.

State is shown by fading. A finished draw with one player lit fades 247 of 255 arcs, and closing the match leaves them faded because the pin survives.

### Touch, keyboard and memory

- The wheel sets `touch-action: none`, so pinch zoom does nothing on it. The prototype still does this.
- Targets should be at least 24px under WCAG 2.2 ([target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)). An outer arc on a phone cannot be, since 128 arcs around a 374px circle are 9px each. WCAG allows an equivalent control elsewhere, which is one reason for the list view in round 4.
- No arc can be reached by keyboard, and focus returns to the page body after every button press.
- Back leaves the site in 4 of 4 overlay cases. Baymard found that people expect Back to close anything that looks like a new view ([back button](https://baymard.com/blog/back-button-expectations)).
- There is no search. In NN/g's older tests of mobile store maps, dense pins could not be picked accurately and a list worked better ([mobile maps](https://www.nngroup.com/articles/mobile-maps-locations/)). This supports adding a list, and it does not argue for removing the wheel, which answers a different question.

## Design direction

**The one memorable element is the wheel.** Its look comes from things tennis fans already read: the draw board, the scoreboard with a panel per name, the court surface and the yellow ball. Each has one job.

### Colour

| Role | Dark | Light |
|---|---|---|
| Page, panel | `#0d1014`, `#161b23` (kept) | `#f6f4ef`, `#fff` (kept) |
| Time, low to high | `#492e22` `#753a22` `#ac4921` `#dc702f` `#f3ae5f` | `#f1e2cf` `#e8bf93` `#e09457` `#d16022` `#993613` |
| Seed 17-32, 9-16, 5-8, 1-4 | `#3f2f64` `#663cbc` `#a077eb` `#dac0fe` | `#e3d7fb` `#c0a2f5` `#9665e7` `#5329aa` |
| Unseeded and neutral arcs | `#20262e` | `#ebe8e1` |
| Live and serving only | `#d7f23c` | `#d7f23c` with a dark ring |
| Which slam only | blue `#1f5fa8`, clay `#b5532a`, grass `#3f7d3a` | the same |
| Controls | ink on panel, inverted when chosen | the same |

Text on dark: light ink on the first three Time steps and the first two Seed steps, dark ink above. Text on light: dark ink except on the darkest step of each ramp.

Court time is spread differently by tour. Using 2015 to 2026, bands of 3, 6, 10 and 15 hours split the men's arcs 36, 35, 20, 7 and 2 percent. The same bands put 61 percent of the women's arcs in the lowest step. Bands of 2, 4, 6 and 9 hours split them 39, 35, 15, 9 and 2, which is close to the men's pattern. The bands should therefore differ by tour and be printed in the key. The two draws are then not comparable by colour alone, and the key must say so by showing its hours.

The slam colours are approximations. White text on them reaches 5:1 or better, so use pure white there. They are not official colours. Purple and green together should be avoided, since that pair is a registered Wimbledon trade mark ([UK Intellectual Property Office](https://ipo.blog.gov.uk/2023/07/14/serving-up-aces-at-wimbledon/)). Check the violet Seed lens beside a grass-green mark.

### Type

System fonts, no download. `system-ui` with `font-stretch` gives narrower widths on Apple devices, which is what lets long surnames fit. Sizes are 11, 13, 15, 17, 20 and 24px, set in rem. Set scores are the largest text in the card. Sentence case throughout, no letterspaced captions.

### Layout

- **Wide** (width at least 9/8 of height): wheel at full height on the left, one 340px column on the right.
- **Tall:** wheel at full width at the top, one area below it. On tablets that area has two columns, match and ranking.
- **Short** (height up to 500px, phone sideways): wheel at full height, and the header moves into the right column.

There is one supporting area and it holds one thing at a time: the open match, or the live matches, or the lens ranking. No floating button, no drawer, no stacked sheets.

### Motion

Only four movements: lens colours blend (200ms), zoom travels (about 350ms), a winner moves inward (400ms), a changed score is highlighted once (under 2s). All become a cross-fade or nothing when reduced motion is set.

## The plan

### Round 1: a match card, and a wheel that never moves

**Goal:** tapping a name shows the right match in a scoreboard fans recognise, and the wheel stays put.

1. **One layout rule and a reserved area.** Side by side from `(min-aspect-ratio: 9/8)`, stacked otherwise, and the short layout below 500px. The lens control sits in one 44px row under the wheel (or at the top of the side column) and never moves. Keys live in the ranking header so they do not push the card down. Lock the page height only when there is room for this; on very small windows, such as a desktop at 400% zoom, let the page scroll. Replace `touch-action: none` with `pinch-zoom`, and call `focus({ preventScroll: true })`.
   *Files:* `src/view.ts`, `src/styles/base.css`, `wheel.css`, `panels.css`, `header.css`, `src/app.ts`, `index.html`.
   *Done when:* the wheel is at least 374px at 390x844 and 390x664, 304 at 320x568, 360 at 844x390, 760 at 820x1180, 730 at 1280x800, 830 at 1440x900, and at 320x200 the page scrolls and the wheel is still at least 280px.

2. **The scoreboard card.** Two rows in a real table: flag, seed, name, one column per set, points box, serve dot. 26 to 30px set columns, 17 to 20px bold tabular scores, 15 to 17px names, rows 40px or more, card no wider than 680px. Header line: round and court left, state right. Each set follows its own winner; the match winner's name is bold with a tick. One plain sentence for the pre-match favourite. Aces and double faults sit inside the card as two rows. Links to SofaScore, and to Flashscore when its id is known. A 44px close button.
   *Files:* `src/render/match.ts`, `src/derive/insight.ts`, `src/deeplink.ts`, `src/styles/match.css`, `src/view.ts`.
   *Done when:* in all 25 five-set test matches no score overlaps a name at 320, 360 and 390px, and both rows and the state line show without scrolling at 320x568 and 390x664.

3. **Names people recognise.** One function gives the full, card and short forms. It handles particles (de, van, von, di, del), suffixes (Jr) and a small exceptions list for compound surnames. The card shows "A. Davidovich Fokina", the wheel "Davidovich Fokina" and then "D-Fokina".
   *Files:* `src/derive/player.ts`, `src/names.ts`, `src/render/sunburst.ts`, `src/render/readout.ts`.
   *Done when:* a table test covers the 85 multi-word names, and no name renders as Minaur, Fokina, Busta, Agut, Assche or Jr.

4. **Every state said in words.** "Live, set 3", "Suspended, resumes 21:15", "Today 14:00", "Final, 3h 46m". Retirements and walkovers put "ret." or "w/o" on the row of the player who stopped, and a walkover has no set columns. An unknown opponent reads "Winner of Zverev v Fritz". Placeholders such as "WSF1" never reach the screen.
   *Files:* `src/render/match.ts`, `src/derive/insight.ts`, `src/model.ts`, `src/render/readout.ts`, `ingest/normalize.ts`.
   *Done when:* a render test covers each of the seven states, and none is cut at 320px.

5. **Tiebreaks and live scores that are true.** If the second player won the set, his points are the larger of the target and the stored number plus two. If the first player won with more than the target, the loser has two fewer. The target is 7, or 10 in a deciding set (Australian Open from 2019, the others from 2022). Ignore the value when the games do not differ by one. Show both superscripts or neither. Store both sides in ingest, and refill old draws from the score column in the yearly match files. Fix the Flashscore name join from #185. When live data is older than 30 seconds the points box is replaced by "as of 14:32".
   *Files:* `src/model.ts`, `src/derive/insight.ts`, `ingest/enrich.ts`, `ingest/durations.ts`, `ingest/backfill-durations.ts`, `src/names.ts`, `src/live.ts`, `src/controllers/points.ts`.
   *Done when:* Sinner v Struff shows no "6⁷", 2,987 seed tiebreaks show a correct pair and 1,921 show none before the refill, and the names listed in #185 join.

6. **The ring names the match.** An arc with a player opens the match that player plays in that ring's round. The centre opens the final. An empty slot opens the match that will fill it. Live marking goes on the two arcs of the players on court. A player who lost earlier has no arc further in, so nothing is ambiguous.
   *Files:* `src/derive/bracket.ts`, `src/render/sunburst.ts`, `src/app.ts`, `src/controllers/hover.ts`, `docs/HELP.md`.
   *Done when:* for all 255 arcs the round in the card equals the ring label.

7. **One selection, one way out.** Close, Escape and a tap on the background clear the match and the lit path together. Tapping works the same in all lenses, including Country, and changing lens keeps the match. Zoom gets a visible "Zoom to this section" button, since the second tap on the same arc is not discoverable.
   *Files:* `src/app.ts`, `src/controllers/state.ts`, `src/controllers/navigation.ts`.
   *Done when:* after close, 0 arcs are dimmed in every lens.

8. **When nothing is open, show what is on.** During play the area lists live matches first, then suspended and next, then the lens ranking. Otherwise it shows the ranking. This removes the floating button, the drawer and the idle strip. Tapping a player in the ranking lights the path without moving the list.
   *Files:* `src/render/panels.ts`, `src/view.ts`, `src/controllers/menus.ts`, `src/styles/panels.css`, `src/app.ts`.
   *Done when:* with four live matches, all four are named on a 390x844 phone without a tap.

9. **Redraws that keep your place, and a browser test.** After each redraw restore scroll and focus using a key made from the action and its data attributes, and do not replay entrance animations. Add a small Playwright suite (#199) to CI. Playwright is already a development dependency.
   *Files:* `src/app.ts`, `src/styles/motion.css`, new `e2e/layout.spec.ts`, `playwright.config.ts`, `package.json`, `.github/workflows`.
   *Done when:* across six screen sizes the wheel box stays within 1px between idle, selected and closed, and a live update leaves list scroll and focus unchanged.

### Round 2: a wheel you can read

**Goal:** at every size the names shown are readable, and the rest is one tap away.

1. **Ring depths that follow the screen.** Below a 560px wheel, the two outer rings become colour ticks and the inner rings gain the space. For a 374px wheel the depths from outside in are 9, 12, 28, 34, 34, 26, 24, and a 20px centre. In a quarter they are 56, 38, 26, 24, 24 and 19. (`src/layout.ts`, `src/render/sunburst.ts`.) *Done when:* at 374px every arc from the round of 32 inward is at least 24px in both directions.
2. **Draw in real pixels.** Measure the box with a ResizeObserver and use it as the drawing area, so 11 means 11. (`src/view.ts`, `src/layout.ts`, `src/render/arc-label.ts`, `src/app.ts`.) *Done when:* no visible wheel text is under 11px at any of the eight test sizes.
3. **A label ladder.** Full surname, narrower widths, a break at a space or hyphen, the initial form, a unique three-letter code, then nothing. Measure real text width. (`src/render/arc-label.ts`, `src/derive/player.ts`.) *Done when:* no label contains an ellipsis or breaks inside a word, and at 1440x900 at least 90% of first-round arcs carry a name in Safari on a Mac (other systems may show more codes).
4. **Zoom by quarter, then by eighth.** Corner names become 44x72px targets. The trail back sits in the lens row and costs no height. (`src/render/quarters.ts`, `src/controllers/navigation.ts`, `src/render/readout.ts`.) *Done when:* zooming changes the wheel by at most 1px and every first-round arc in an eighth is at least 44px both ways on a phone.
5. **A touch rule that forgives.** A labelled arc opens its match. An unlabelled tick zooms to its section with the path lit. Dragging along the rim names the player under the finger and opens nothing. (`src/app.ts`, `src/controllers/hover.ts`.) *Done when:* with a simulated 4px scatter, a wrong match opens in under 3% of taps, down from 15%.
6. **Zoom that shows where you went.** Arcs travel for 350ms on tap, and cross-fade with reduced motion. `d3-interpolate` is already a dependency. (`src/controllers/navigation.ts`, `src/render/sunburst.ts`.) *Done when:* no frame takes over 32ms at a 4x slowed CPU.
7. **Round names and flags the right way up.** Put round names in a small gap at 12 o'clock, clear of arcs. Name rounds from the draw size, which fixes the 27 fractional draws (#205). Keep flags upright. (`src/render/sunburst.ts`, `src/derive/bracket.ts`.) *Done when:* no round label overlaps a name and every flag is upright.
8. **Fewer dates.** One date per ring when all its matches share a day, exact times only when known. (`src/derive/schedule.ts`, `src/render/sunburst.ts`.) *Done when:* on day one no ring repeats a date more than once.

### Round 3: colour and controls that tell the truth

**Goal:** the colours can be read by everyone, and the controls look and behave like controls.

1. **One source of tokens** for CSS, wheel colours, page theme and manifest (#190). (`src/color.ts`, `src/styles/base.css`, `src/theme.ts`, `index.html`, `public/manifest.webmanifest`.) *Done when:* a test finds no hex value outside the token files.
2. **New Time and Seed ramps**, five and four fixed steps per theme, with ink set per step, and bands per tour. (`src/color.ts`, `src/render/controls.ts`.) *Done when:* tests confirm lightness only moves one way and every label meets 4.5:1.
3. **State without fading.** Lost: dimmed name, colour kept. Not played: no fill, dashed line. Live: ball-yellow edge. Suspended: a two-bar mark. Lit path: 2px ink outline. (`src/render/sunburst.ts`, `src/styles/wheel.css`.) *Done when:* no arc has opacity under 1 and each state is distinct in greyscale and forced colours.
4. **Country that keeps its promise.** Neutral wheel, upright flag and code, "Pick a country to light it up". (`src/render/panels.ts`, `src/render/controls.ts`, `src/color.ts`, `docs/HELP.md`.) *Done when:* choosing a country gives its arcs at least 3:1 against the others.
5. **A phone header with 44px targets.** Row one: slam and year button, search place, menu. Row two: men or women. Theme, help and report go in the menu. The slam sheet shows all four slams, says which are not played yet, and lists years with champions. (`src/render/controls.ts`, `src/slams.ts`, `src/controllers/menus.ts`, `src/styles/header.css`.) *Done when:* every header control is at least 44x44 at 320px and none overlap.
6. **One set of parts.** Three button types, two corner sizes, six text sizes (#193). (`src/styles/*.css`.) *Done when:* a count in the test suite finds no others.
7. **The slam's surface colour** on the slam button and the centre disc, nowhere else. (`src/slams.ts`, `src/render/readout.ts`, `src/styles/header.css`.) *Done when:* text on it is at least 4.5:1 and no control state uses it.
8. **Focus and forced colours.** A visible ring that is never clipped, and shapes that survive forced colours. (`src/styles/base.css`, `header.css`, `match.css`.) *Done when:* selection, serve and state remain visible in Chromium's forced-colours mode.

### Round 4: find, follow and share

**Goal:** get to any player or match in seconds, and send it to a friend.

1. **Player search** by any part of the name, ignoring accents, and by seed or country (#197), following the [combobox pattern](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/). Choosing a player lights the path and opens the latest match. New `src/render/search.ts` and `src/controllers/search.ts`. *Done when:* every player in a draw is found by surname, and arrow keys, Enter and Escape work.
2. **A list view** by round, live matches first, with a quarter filter and rows of 56px. It is also the equal control for the small arcs. New `src/render/list.ts`. *Done when:* all 127 matches can be opened by touch and keyboard.
3. **Links that restore the view:** `?match=`, `?p=`, `?section=`, `?from=` (#198). (`src/route.ts`, `src/controllers/navigation.ts`.) *Done when:* a reload restores match, player and zoom, and old links still work.
4. **Back closes what you opened.** On phones, opening a card adds one history entry. (`src/controllers/navigation.ts`.) *Done when:* one Back closes the card, the next leaves.
5. **Share** through the system share sheet, or copy the link where there is none ([Web Share](https://web.dev/articles/web-share)). (`src/render/match.ts`, `src/app.ts`.) *Done when:* the shared link opens the same match.
6. **Keyboard and screen reader** (#5, #43). One tab stop for the wheel, arrow keys move between rings and neighbours. A quiet live region reports sets and results, not points. (`src/render/sunburst.ts`, `src/app.ts`, `src/view.ts`.) *Done when:* a match can be opened with the keyboard alone and axe reports no serious issue.
7. **A rounds control**, "From round of 32", for people who want fewer rings (#195). (`src/layout.ts`, `src/route.ts`.) *Done when:* the choice is in the link and the default remains the full draw.

### Round 5: the whole fortnight

**Goal:** the app is worth opening before, during and after a slam.

1. **A screen for each phase.** Before the draw: when it comes out, and last year's wheel. Live: today first. Finished: the champion, and no "still in". (`src/view.ts`, `src/derive/standings.ts`, `src/render/panels.ts`.) *Done when:* fixtures for four phases show no count that cannot be true.
2. **Honest freshness** (#209). Finished draws say "Final". Live draws say "Updated 14:32", and say when live scores are down. (`src/view.ts`, `src/controllers/data.ts`.) *Done when:* no finished draw shows an age in hours.
3. **Real statistics.** Capture one real response, fix the parser, then add an expandable table that scrolls inside the card. (`ingest/enrich.ts`, `ingest/fixtures`, `src/model.ts`, `src/render/match.ts`.) *Done when:* a finished 2027 match shows at least 8 rows and the wheel does not move.
4. **Share images** at 1200x630 with the draw's name and wheel, and a title per draw ([Vercel](https://vercel.com/docs/og-image-generation)). New `api/og.ts`, `vercel.json`, `index.html`. *Done when:* a match link sent to a chat app shows its own title and image. This adds a server-side package, so weigh it then.
5. **A winner moves inward** once, 400ms, when a result arrives. (`src/render/sunburst.ts`, `src/app.ts`.) *Done when:* it plays once per result and never with reduced motion.
6. **First visit and slow loads.** On the first visit one path lights from rim to centre, with "Centre = champion. Each ring out is one round earlier." The ring outline shows at once while data loads. (`src/view.ts`, `src/controllers/data.ts`, `src/styles/motion.css`.) *Done when:* rings are visible within 100ms of script start, and the demo plays once.

## Where this disagrees with the agreed issues

- **#187** puts the card in a slot above the wheel from 720 to 1100px, and in an overlay sheet on phones. The free space is below the wheel in both cases, so the card goes there. Its "at least 10 statistics rows" cannot be met by today's data, so statistics move to round 5.
- **#192** asks for a cool-to-warm ramp with every step at 1.5:1. A single-family ramp reads better in greyscale and for colour-blind fans. The lightest light-theme step is then about 1.2:1 against the page, which is acceptable because the value is also in text.
- **#194** accepts 9px and cut-off names. The plan uses 11px, and codes instead of cuts.
- **#195** would start phones at the round of 32. In week one every live match is outside that ring. The outer rings are compressed, not hidden, and the filter becomes a choice.
- **#196** suggests swiping between sections and no arc under 24px. A swipe from the edge competes with Back on iOS, and 128 arcs on a phone cannot reach 24px. A list covers both needs.
- **#198** uses `replaceState` only. Then Back would leave the site instead of closing the card.
- **#68** switches at 1100px. A square 1000px window and a wide one need different layouts, so the plan uses shape instead of width.
- **#22** (modal focus) no longer applies, since the card is not a modal.

The evidence supports #5, #43, #67, #185, #186, #188, #189, #190, #191, #193, #197, #199, #205 and #209 as written.

## What the existing prototype still needs

It proves the layout rule and the stable wheel, and closing a match clears the lit path. Before it ships as round 1, fix these:

- The superscript bug described above.
- Arcs still open the match from the round before their ring.
- `touch-action` is still `none`.
- At 320px "Wim 2026" is overlapped by the ATP button, and "Auger-Aliassime" is cut to "ger-Aliassime". It is also cut on a sideways phone.
- At 320x568 only one player row is visible without scrolling, because the key takes a line between the lens control and the card.
- On a tablet the card and ranking run off the bottom in one column.
- Header and lens buttons are 40px high on phones, 4px short.

## Rejected ideas

- **Hide the first two rounds on phones.** It removes all live matches in the first days.
- **A card above the wheel, or a sheet with a dark backdrop.** Both take or cover the wheel.
- **Keep the full-width strip with better spacing.** The distance between names is the fault itself.
- **A floating lens button or a bottom tab bar.** It covers the wheel or uses scarce height. Apple reserves tab bars for moving between app areas ([tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars)).
- **Panning, fisheye or spinning the wheel.** These hide context and fight page gestures. Zooming by section fits the draw's own structure.
- **Cut names with "…" or split them.** Fans lose the name either way.
- **A many-coloured heat ramp.** Its order is lost in greyscale.
- **Fade everything that is not chosen.** It hides the pattern the lens exists to show.
- **Eight country colours.** A draw has 35 or more nations, and eight hues cannot be told apart reliably at this size.
- **A blinking live dot.** WCAG requires a way to stop blinking after five seconds ([pause, stop, hide](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html)). A still dot and the word "Live" do the job.
- **A web font now.** System fonts already offer narrow widths on Apple devices at no cost. Reconsider only if Android looks poor.
- **Tournament logos, purple with green, or dot-matrix lettering.** Trade mark risk, and costume instead of clarity.
- **An onboarding tour.** In an NN/g test with 70 iPhone users a tutorial did not improve task success and made the apps seem harder ([mobile tutorials](https://www.nngroup.com/articles/mobile-tutorials/)).
- **A Stats button in round 1.** There are only two rows to show.

## What is not known

- Nothing was tested on a real iPhone or Android phone. Pinch zoom, safe areas and narrow font widths need a device check in rounds 1 and 2.
- Narrow system fonts were measured on a Mac only. The label ladder must work without them.
- The ramps and phone ring depths are calculated. Nobody has yet seen them on the wheel, so review a screenshot before building the rest of rounds 2 and 3.
- No live tennis was observed. Live states were tested with made-up fixtures.
- No screen reader was used.
- Google's card is known from a written transcription. ATP, Wimbledon and US Open draw pages, SofaScore and Material's website could not be inspected.
- My tiebreak rule was checked against the data's structure, not against published scores. Compare a sample with the yearly match files before the refill.

## Sources

**Scoreboards and draws.** [ESPN scoreboard](https://www.espn.com/tennis/scoreboard/_/date/20260913), [ESPN French Open bracket](https://www.espn.com/tennis/french-open/bracket/_/competitionType/1), [WTA match page](https://www.wtatennis.com/tournaments/2082/austin/2024/scores/LS018), [WTA US Open draw](https://www.wtatennis.com/tournaments/905/us-open/2026/draws), [Roland-Garros results](https://www.rolandgarros.com/en-us/results/SM), [Wimbledon results](https://www.wimbledon.com/en_GB/scores/results), [Flashscore match](https://www.flashscoreusa.com/game/tennis/shelton-ben-QNuG0Gzb/alcaraz-garfia-carlos-UkhgIFEq/?mid=8fQuXC5S), [Apple Sports tennis](https://www.apple.com/newsroom/2025/06/apple-sports-serves-up-tennis-just-in-time-for-wimbledon/), [Sportradar match states](https://developer.sportradar.com/tennis/docs/ig-match-status-workflow), [Rothenberg on scoreboard names](https://www.benrothenberg.com/p/wimbledon-scores-scoreboard-names-graphics-tennis-names-what-d-fokina-is-on-screen-at-wimbledon).

**Radial and small-screen charts.** [Stasko and Zhang 2000](https://faculty.cc.gatech.edu/~john.stasko/papers/infovis00.pdf), [Stasko and colleagues, evaluation](https://faculty.cc.gatech.edu/~john.stasko/papers/ijhcs00.pdf), [Woodburn and colleagues](https://arxiv.org/abs/1908.01277), [Cockburn and colleagues on overview and zoom](https://www.microsoft.com/en-us/research/wp-content/uploads/2008/01/cockburn-ComputingSurveys09.pdf), [Zoomable sunburst](https://observablehq.com/@d3/zoomable-sunburst), [Tan and colleagues, AdaptiviTree](https://www.cg.tuwien.ac.at/courses/InfoVis/papers/InfoVis2007%20AdaptiviTree%20-%20Adaptive%20Tree%20Visualization%20for%20Tournament-Style%20Brackets%20%5BDesney%20S.%20Tan%5D.pdf), [Boy and colleagues](https://hal.inria.fr/hal-01188973/document), [Heer and Robertson on animated transitions](https://homes.cs.washington.edu/~jheer/files/2007-AnimatedTrans-InfoVis.pdf), [Bederson and Boltman](https://www.cs.umd.edu/projects/hcil/jazz/learn/papers/CS-TR-3964.pdf), [Vogel and Baudisch, Shift](https://projects.csail.mit.edu/hci-reading/papers/chi2007-vogel.pdf).

**Layout and touch.** [Android window size classes](https://developer.android.com/develop/ui/compose/layouts/adaptive/use-window-size-classes), [Android canonical layouts](https://developer.android.com/develop/ui/compose/layouts/adaptive/canonical-layouts), [Apple layout](https://developer.apple.com/design/human-interface-guidelines/layout), [Apple sheets](https://developer.apple.com/design/human-interface-guidelines/sheets), [Apple segmented controls](https://developer.apple.com/design/human-interface-guidelines/segmented-controls), [MDN touch-action](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/touch-action), [iOS 26 swipe back](https://www.macrumors.com/2025/06/10/ios-26-tweaks-swipe-back-gesture/), [NN/g bottom sheets](https://www.nngroup.com/articles/bottom-sheet/), [NN/g progressive disclosure](https://www.nngroup.com/articles/progressive-disclosure/), [NN/g mobile maps](https://www.nngroup.com/articles/mobile-maps-locations/), [NN/g animation duration](https://www.nngroup.com/articles/animation-duration/), [NN/g response times](https://www.nngroup.com/articles/response-times-3-important-limits/), [Baymard back button](https://baymard.com/blog/back-button-expectations), [Baymard autocomplete](https://baymard.com/blog/autocomplete-design).

**Type and colour.** [Legge and Bigelow 2011](https://legge.dl8.umn.edu/sites/legge.psych.umn.edu/files/2020-08/Legge%20Bigelow%202011%20Does%20size%20matter%20for%20reading%3F%20A%20review%20of%20findings%20from%20vision%20science%20and%20typography.pdf), [Sawyer and colleagues](https://flatisbad.com/resources/Sawyer-HFES17.pdf), [Wigdor and Balakrishnan on text orientation](https://www.dgp.toronto.edu/public_user/ravin/papers/ecscw2005_textorientation.pdf), [Apple typography](https://developer.apple.com/design/human-interface-guidelines/typography), [web.dev fonts](https://web.dev/articles/font-best-practices), [WebKit bug 221103](https://bugs.webkit.org/show_bug.cgi?id=221103), [Crameri and colleagues](https://www.nature.com/articles/s41467-020-19160-7), [GitLab colour](https://design.gitlab.com/data-visualization/color), [Customer.io Pluma](https://pluma.customer.io/data-visualization/colors), [Datawrapper colour keys](https://www.datawrapper.de/blog/color-keys-for-data-visualizations), [Laykold on blue courts](https://laykold.com/news/us-open-iconic-colors), [UK Intellectual Property Office](https://ipo.blog.gov.uk/2023/07/14/serving-up-aces-at-wimbledon/).

**Accessibility.** WCAG 2.2: [target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html), [use of colour](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html), [contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum), [non-text contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html), [resize text](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html), [pause, stop, hide](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html), [status messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html), [dragging](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html), [animation](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html). [ARIA combobox](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/).

**Sharing and loading.** [Web Share](https://web.dev/articles/web-share), [Open Graph](https://ogp.me/), [Vercel image generation](https://vercel.com/docs/og-image-generation), [NN/g skeleton screens](https://www.nngroup.com/articles/skeleton-screens/), [NN/g empty states](https://www.nngroup.com/articles/empty-state-interface-design/), [NN/g mobile tutorials](https://www.nngroup.com/articles/mobile-tutorials/), [web.dev offline UX](https://web.dev/articles/offline-ux-design-guidelines).

**Local evidence.** The measurements in this report were taken with Playwright scripts (Chromium and WebKit, eight screen sizes) against a local build and against production on 25 December 2026. The scripts were session tools and are not in the repository; issue #199 is the place to land them.


## What shipped from this plan (25–26 December 2026)

- **PR #228, a match card beside the wheel and one layout for every screen.** Wheel sizes before and after: phone 362 to 374px, 360px screen 332 to 344, 320px screen 292 to 304, phone held sideways 153 to 310 (382 after PR #230), tablet 500 to 708, 1280px 654 to 734, 1440px 754 to 834, 1920px 934 to 1014.
- **PR #229, a wheel you can read.** The wheel is drawn at its true size, no name is under 11px (names shorten through a ladder of forms instead), outer rings too thin for text become tick rings that zoom on tap, rounds are named by position, and an arc opens the match of its ring.
- **PR #230, eight improvements built in parallel.** Player search, links that carry the open match and player with Back closing one layer at a time, a Share button, the on-court list and champion line, every match state in words, stepped colour ramps with a worded key and per-arc label ink, a two-row phone header, keyboard control of the wheel with spoken results, and the data requested while the bundle downloads.
- **PR #231, names that fit the match card on a phone.** The card writes each name whole and as the family name alone and shows whichever fits.
- **PR #232 and PR #233, names that fit the side lists.** The same fitting for the court-time, seed and nation lists, found by sweeping every screen size for cut-off text. #233 repairs the nation list, where #232 showed both forms of a name at once, and puts "unseeded" under the name in the Elo-sorted seed list.

Not done from the plan: the round-depth filter (#195), the phone section pager (#196), share images (Open Graph), one token source across CSS and TypeScript (#190), and the browser test suite in the repository (#199).
