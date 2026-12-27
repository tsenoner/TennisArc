# Browser tests

The unit tests run under jsdom, which lays nothing out. Everything here needs a real browser: where things
are on screen, how big they are, what a press lands on, where the keyboard focus goes, what scrolls. The
suite runs the built app in **Chromium and WebKit** on nine screens, from a 320px phone to a full-HD monitor;
six of them are touch screens, one of those (a tablet held sideways) wide enough for the header's bar.

```bash
pnpm exec playwright install chromium webkit   # once, and again after a Playwright upgrade
pnpm e2e                                       # build, serve with `vite preview`, run everything
pnpm e2e behaviour --project=webkit            # one file, one engine
pnpm e2e -g "never moves"                      # tests by name
pnpm e2e:prod                                  # smoke.spec.ts alone, against https://tennisarc.vercel.app
```

CI runs it on every pull request, one job per engine: `e2e (chromium)` and `e2e (webkit)` in
`.github/workflows/ci.yml`. There a run ends itself after 40 failed tests or 15 minutes, so that even a
badly broken build leaves a report.

The preview is served on a port worked out from the checkout's path, so two checkouts on one machine (git
worktrees) never answer for each other; `E2E_PORT=4319 pnpm e2e` picks one by hand. If a run says its
address "is already used", a run that was killed has left its preview behind: stop that `vite preview`.

## What each check protects

| File | Test | What breaks if it goes red |
| --- | --- | --- |
| `behaviour.spec.ts` | an arc is pressed at its middle, and no corner covers one | A press on a match lands on something else: a label, the centre pill, or the corner buttons, whose square boxes reach over the wheel. Checked on the full draw and zoomed in. On a touch screen a finger is also slid across four arcs: the tip names the player under the finger, stands 44px above the finger (not beside it, as it does a mouse) and follows from arc to arc, each player's path is lit in turn, and tip and light are gone when the finger lifts. |
| | the wheel never moves or resizes when a match is selected or the draw is zoomed | **The owner's first rule.** The wheel's box is compared to a tenth of a pixel before and after a card opens, a live card updates, the card closes and the draw zooms. Also: the card never lies over the wheel, and nothing scrolls sideways: not the page, not the stage, not the side column (the one that scrolls where it sits beside the wheel). The presses are real ones, a tap where the screen is touched: after one, what is lit on the wheel is the pin (the player on the arc, or both players of a match in play), a finger leaves no tip behind and a mouse keeps its own. And the page is laid out as its styles say: after each of those changes the browser is made to work every style out again, and the header, the stage, the wheel, the side column, the card and the list all have to be where they were. A part that moves had been left in a stale layout, which is what a visitor sees until something else redraws the page; a screenshot does not show it, because taking one makes WebKit lay the page out again. |
| | every control is big enough to press | 44px each way under a finger, 24px each way under a pointer (WCAG 2.5.8): a control that is high enough and too narrow is missed as easily. A control is measured where it shows, so one page is taken through every state that shows some: as opened, the draw menu (where the header has no room for its bar), the search with its suggestions, a match card, a player card, the seed and Elo lists, a nation's players, a zoomed section, Help. Measured are buttons, Help's sections, the search's field and suggestions, and links that are a box of their own; a link in a sentence is not, nor a corner of the wheel. Each state has to have had its own controls among those measured. The search is pressed for real on the way: it offers six players under a finger and eight under a pointer, a press beside its field leaves the field the focus (and a phone its keyboard), and a pressed suggestion opens that player's match. Also that double-tap zoom is off, so two quick presses are two presses. |
| | the keyboard never loses its place | A redraw replaces the element that had focus, so the app has to hand it on. After zooming, opening and closing cards, stepping through the years and changing the lens, focus is where the app promises it, step by step: back on the control that was pressed while that is still there (a corner, a year step, the lens switch); when it is gone or disabled, on its region's landing place (a card's close button, the slam on screen); with nothing to land on, on the wheel. The draw menu takes focus in with it and gives it back to its trigger. "On something visible" is not enough: every fallback can be seen, so a page that stopped handing focus back would pass. |
| | Help opens with the keyboard inside it, and gives it back | Focus moves into the Help sheet and returns to the Help button on Escape. Help is a lazy chunk: the test waits for `.help-sheet`, not for a length of time. |
| | a picked row stays readable, and a redraw never changes the scroll position | A picked row inverts its colours and no part of it may vanish into its ground. Pressing something at the end of a scrolled list must not throw the list back to the top (WebKit did, when the list was a size container). |
| `names.spec.ts` | every name shows in one form, whole | A name is written in a long and a short form and CSS shows whichever fits. In every list and card: exactly one form shows, it is not cut, and it does not run into anything that comes after it on its line in its row. It is held against all of that, and the one it reaches furthest into is named: the bar and the time in the court-time list, the figures in the seed list, the round in a nation's list, and on the match card the seed, the tick and every set's score. Every name in the rows a place is looked at for has to have had something after it to be held against, and every name on a match card a set's score: a name with nothing found after it cannot be seen to run into anything. With a draw in play the cards are those of the match held over and of every match in play, in its first, second and third set; the third has to be the one with "break point" over its points, the narrowest card there is. With the finished draw they are its longest match (five sets, three of them with a tiebreak) and the final. Also at the five sizes where the side column is at its narrowest beside the wheel, with the same two cards. Not judged here: a name written in one form only (the top line of a player's card, the opponents on the road: `cut-text.spec.ts`), what stands over or under a name's line, and the names on the wheel. |
| | a name steps down through its forms, one whole form at every width | On the match card a family name of several parts has a third form ("D-Fokina"), for a line that holds neither of the others. Whether a screen gets that far depends on its font, so here the line of each name on one card is narrowed a pixel at a time, from 40px more than the whole name needs: the whole name, the family name, then the third form, in that order, never two at once. And each gives way where its line runs out, not before: at every width the form on show has to be the longest whose own width fits the room the line has (each form is measured on a line to itself, in the box's type), and one that steps down or is cut while a longer one fits is reported with the width it happened at. The name is asked about alone, so what it lies over while its line is made wider than its row is not judged. |
| `cut-text.spec.ts` | no text is cut, in any state of the page | A sweep of everything that shows, in twelve states of the page: as opened, the search with its suggestions, a match found by name, a player's card, that card closed, a zoomed section, an arc pressed in it, the seed list, the card of the player with the longest name, the Elo list, a nation's players, Help with every section open. Three draws, eight screens (the full-HD one has the columns of the two desktops), two of them in the light theme. Three things are judged. A box whose own lines hold text, whatever else it holds (a flag, a seed, a letter in bold), or that ends its text in an ellipsis: it is CUT when it clips sideways, with an ellipsis or without one, and holds over 1px more than it shows, and it SPILLS when it does not clip and what it holds runs over 1px out of it. Anything that clips or scrolls sideways and holds something over 1px wider than itself is WIDER (the page, the stage and the side column by name): `window.e2e.wider()` gives these alone, for a test that is not about text. And text that reaches over an edge of a box that cuts it off, at the left, the top and the bottom too, through every box round it that clips, up to the screen. Cut by design, and judged by a rule of their own: a name box, whose shortest form has to fit, and the draw's title, whose short form has to. The one exemption: a block of code in Help scrolls sideways where a line is longer than the sheet. The finished draw's champion has a five-set match on the road, and the player with the longest name the longest score of the draw, where a name has least room; the top line of that player's card is the longest a card has to hold. Not judged: text for a screen reader alone, the wheel's own text (`wheel.spec.ts`), text that something else lies over, and whether a line wraps. |
| `wheel.spec.ts` | the wheel is drawn in real pixels, fills its box, and can be read | One unit of the drawing is one screen pixel, and no label is under 11px. A label written straight (outwards along a spoke, as most names are, or across the centre) has the box of its letters over its own arc: the four corners and the two ends of its middle line, half a pixel in from each end and 0.36 of the type's size above and below the middle. That is a capital letter or a digit; the tails of g and y and the accents are not counted, because the tightest label in the app as it is has 0.42 of its size there. Its letters also stand on the line it is set on, within 1px. A label along its ring is at most half a pixel longer than its path, every letter of it is drawn, and every letter is over the label's arc. Every label runs from left to right on the screen, the right way up. Each screen has a floor for the labels it carries, straight and along a ring, and each of the four other views one of its own (the country lens writes no names: its floor is for the flags): about half of what the app draws, so that another font has room. The wheel's box is at least 280px and at least 85% of the screen's shorter side, the arcs themselves are drawn out to 2px from that box on every side, give or take half a pixel (the room for the selected match's outline; up to 4.5px at the top, where the wheel opens), zoomed in as well, and all 255 arcs are there. Not judged: whether the letters along a ring stand on their line (WebKit gives the same boxes for them either way; a style that takes labels off their line shows on the straight ones), the rounds' names at 12 o'clock beyond their size, where a flag lies, and any colour. |
| | the final's time is found in the centre disc wherever the wheel is on the screen | The check above, not the app. The final's time is written along the level line through the middle of the centre disc, and Chromium does not always say that a point on that line is in the disc: whether it does depends on where on the screen the wheel is. The check asks about such a point twice. Here the header is made a fraction of a pixel higher and the wheel under it 12px smaller, which is how it was seen: the time, 79px long in a disc 93px across, must not be reported. |
| `screenshots.spec.ts` | screenshot | Nothing, by itself: 42 pictures of the states worth looking at. See below. |
| `smoke.spec.ts` | the default draw loads, and selecting a match leaves the wheel where it is | The page as served, with real data and the real clock. The only file `pnpm e2e:prod` runs. |

Every test also fails if the page logs an error or throws.

## What the page is served

`support/draws.ts` winds the committed Wimbledon 2026 men's draw back, so the page can be seen in three states:

- `done`: the seed as it is, a finished tournament.
- `mid`: the round of 16 a quarter played, with three matches live, one suspended, the rest scheduled.
- `early`: the first round a third played.

The snapshot and the live feeds of a wound-back draw are stood in for at the network (`support/app.ts`), and
the page's clock starts at 10:00 in London on 14 July 2026 every time, so "in 2 hours" always reads the same.
The manifest is stood in for with every draw, `done` too: it ends at Wimbledon 2026, as it did at that
moment, so a seed that has gained a season since gives the page no later year to step to. A test fails if
the page never asked for one of its stand-ins, because it then saw the real file.
Only `Date` is replaced. Timers and animation frames stay the browser's own, because the redraw and scroll
checks are about what the browser really does.

The measuring is done inside the page by `window.e2e` (`support/probes.ts`), which each test calls and then
asserts on.

## A press is a finger's where the screen is touched

Six of the screens are touch screens, and the app treats a finger differently from a mouse: the tip stands
above a finger, what is under it is found from where it is, and a lifted finger is done looking
(`controllers/hover.ts`); the search offers fewer players and keeps a phone's keyboard up
(`controllers/search.ts`). So a real press is made with what the screen has: `pressArc`, `pressAt` and
`press` in `support/app.ts` tap on a touch screen and click with the mouse on any other. `click` there is
not a press: it sends a click straight to an element, for a test that is about what the page shows next.
The slide of a finger is sent to the page as pointer events of the touch kind, all of them to the arc the
finger came down on, as a browser sends them: Playwright has taps, but no finger that moves.

## Nothing waits for a length of time

A test waits for the thing it needs: `settled()` for a wheel drawn at the size of its box (the app redraws
120ms after a resize), `.help-sheet` for the lazy Help chunk, the document title for a change of year, a
`MutationObserver` for the redraw after a press in a scrolled list. Do not add a sleep; find what changes.

## Screenshots

Saved to `e2e/.output/screenshots/<engine>/`, with contact sheets in `sheets/`, and uploaded by CI as the
`e2e-screenshots-<engine>` artifacts. The folder is emptied when a run starts, so it only ever holds the
last run's pictures: a run of one file leaves only that file's. They are **for a person to look at and are never compared** with a
stored picture: fonts differ between a Mac and the CI runner, and a pixel comparison would fail for
reasons that are not bugs. The HTML report (`e2e/.output/report`, the `e2e-report-<engine>` artifacts) has
each test's pictures and, after a failed retry, its trace.

## Fonts

The app uses the system font, so what is measured depends on the machine. On a Mac both engines draw
Apple's font. On the CI runner Chromium falls back to Liberation Sans, whose letters and figures are a
little narrower, and WebKit to DejaVu Sans, which is much wider. That makes CI's WebKit the strictest judge
of whether text fits: a check that is green on a Mac can be red there, and the failure is real for anyone
whose system font is wide. `wideFont()` in `support/app.ts` says whether a run is that one.

A known finding is excused with the room its text has, and that room is a matter of the font: a score in
narrower figures leaves the name beside it more. So `cut-text.spec.ts` and `names.spec.ts` keep their
findings by font (`fontOf()`: Apple's, Liberation Sans, DejaVu Sans), and a font that is not listed for a
finding gets no excuse for it.

Both CI runs can be rehearsed on any machine that has the fonts as files:

```bash
E2E_FONT_DIR=/folder/with/DejaVuSans.ttf-and-DejaVuSans-Bold.ttf pnpm e2e --project=webkit
E2E_FONT_DIR=/folder/with/Arimo-under-those-two-names pnpm e2e --project=chromium
```

The whole page is then written in the font of that folder, the wheel's own text too (the page's data is
held back until the font has loaded, so nothing is drawn or measured in the machine's font first). In
WebKit `wideFont()` is true, so the findings that are known in DejaVu Sans are expected as they are on CI,
and widths come out to the pixel as on the runner. In Chromium the two files that keep findings by font
take the run for CI's Chromium. Arimo has the widths of Liberation Sans, letter for letter; saved as
`DejaVuSans.ttf` and `DejaVuSans-Bold.ttf` (the two names the folder is read for) it stands in for it.
How close that comes to the runner has not been measured, so where the two disagree the runner is right.
A run of Chromium in DejaVu Sans itself is a run that exists nowhere: the excuses for a wide font are
WebKit's, and it has none.

## Known findings

Things that are wrong in the app as it is, found by a check and left for a fix of their own. Each is
excused by one narrow pattern next to the check that finds it: one kind of element with its text or its
size, in the one state of the page, on the screens, the draw and the engine where it happens. The check still catches
anything else, and an excuse that no longer finds its fault fails the test, so it cannot outlive the fix.
Take the pattern away with the fix.

1. **A player's road: the opponent's name beside a long score** (`KNOWN.roadFiveSets` and
   `KNOWN.roadFourSets` in `cut-text.spec.ts`). A row of the road gives the score the room it needs and
   the name what is left, cut with an ellipsis. On the champion's card of the finished draw, the
   first-round row has five sets and a tiebreak beside "Kecmanović", which needs 93px in Apple's font:
   - 320px screen, both engines: it has 52px, and reads "Kec…".
   - 820px tablet held upright: 64px while the card is the narrow one of finding 5, and room enough
     once the column is as its styles say. Whether it is narrow is measured before each sweep (a side
     column 640px wide with the card in it), so the excuse follows the cause and not the engine's name.
   - WebKit on the CI runner (DejaVu Sans), where the name needs 105px: 44px on the 320px screen, 84px on
     the 360px one, 56px on the tablet's narrow card. On the 320px screen the final's row loses its seed
     too: "Zverev 2" beside four sets and a tiebreak, 80px in 72px.
   - Chromium on the CI runner (Liberation Sans), rehearsed with Arimo: 94px in 76px on the 320px screen,
     and nowhere else.

   Each excuse holds the room the name has there. A name with less is cut worse than this says and is
   reported; with more, it is still the finding. For CI's Chromium the room is pinned at Apple's 52px,
   under the 76px of the rehearsal, because the runner's own figures have not been seen.
2. **A search suggestion on one line, in a wide font** (`KNOWN.suggestion` in `cut-text.spec.ts`). On a
   screen wider than 560px a suggestion is one line: flag, name, where the player stands. "Alejandro
   Davidovich Fokina" needs 214px in DejaVu Sans and has 208px beside "In the fourth round" (the draw in
   play: 844x390, 820x1180, 1180x820, 1280x800, 1440x900) and 180px beside "Out in the fourth round" (the
   finished draw: 1280x800, 1440x900), so it ends in an ellipsis. Seen only in WebKit on the CI runner; in
   Apple's font it needs 194px and fits.
3. **The card of a match in play in its third set, in a wide font** (`KNOWN.thirdSet` in
   `names.spec.ts`). With three sets and "break point" over the points, a name has 67px on the 320px
   screen, and 79px on the 820px tablet held upright while its card is the narrow one of finding 5
   (measured before each look, as in 1). "de Minaur" needs 85px in DejaVu Sans and has no shorter form,
   so it is cut with an ellipsis. Seen only in WebKit on the CI runner; it fits in Apple's font and in
   Arimo.

   3b. **A player's road: a seeded opponent beside the longest score of the draw**
   (`KNOWN.roadThreeTiebreaks` in `cut-text.spec.ts`). Found when the sweep began to open the card of
   the player with the longest name. On Davidovich Fokina's road in the finished draw the fourth round
   is "6-7(4) 7-6(8) 6-3 6-7(2) 6-1", and "Auger-Aliassime 3" beside it needs 132px in Apple's font. It
   has 21px on the 320px screen (one letter and an ellipsis), 61px on the 360px one, 91px on the 390px
   one, 115px on the tablet held upright (33px on its narrow card) and 121px on the tablet held
   sideways, in both engines. In DejaVu Sans it needs 149px and has 22px, 62px, 92px, 144px on the
   phone held sideways, 116px on the tablet (34px on its narrow card) and 122px on the tablet held
   sideways. In Arimo it needs 129px and has 44px, 84px and 114px on the three phones, and fits on the
   tablet; for CI's Chromium the three are pinned at Apple's rooms, as in 1. On the desktops the card
   is 440px wide and the name fits in every font.

   3c. **The card of the longest match: the last form of a name, cut** (`KNOWN.fiveSets` in
   `names.spec.ts`). Found when the look began to open the finished draw's longest match: the fourth
   round's five sets, three of them with a tiebreak. Beside that score the third and last form of
   "Felix Auger-Aliassime" has 87px on the 320px screen and "A-Aliassime" needs 90px in Apple's font,
   so it ends in an ellipsis, in both engines. In DejaVu Sans it needs 99px and has 85px on the 320px
   screen, and 97px on the tablet's narrow card and in the 300px side column beside the wheel (all five
   of those sizes). In Arimo it needs 86px and has 94px: it fits.
4. **The header's year steps under a finger** (`KNOWN_SMALL` in `behaviour.spec.ts`). In the bar the
   "Previous year" and "Next year" buttons are 30px wide and 44px high (`.slam-switch .icon-btn` in
   `header.css`). Under a pointer that is enough; under a finger the app's own rule is 44px each way. The
   bar shows from 900px up, so this is on a tablet held sideways (1180x820), in both engines, in every
   state of the page. In the menu that narrower screens get, the same steps are 44px wide.
5. **The side column of a tablet held upright, in WebKit** (`KNOWN_STALE` in `behaviour.spec.ts`). The
   column is 640px wide, and up to 880px while it holds a card, with the card and the list side by side:
   the three rules in `stage.css` that begin `.side:has(> [data-region="card"]:not(:empty))`. When the
   card's region fills, WebKit applies the one for that region (the card floats left, half the column
   wide) and neither of the others. On the 820x1180 screen the column stays 640px wide and the list keeps
   its full width: the card is 300px wide with nothing beside it, and the list starts under it, 404px
   further down. Chromium's card is 382px wide with the list next to it. Once WebKit has worked the styles
   out again (a change of theme does it) the column is 804px wide with the two side by side; and it stays
   804px wide when the card closes, where it should be 640px again. Found by having the page laid out
   afresh after each change; seen in Playwright's WebKit, on a Mac too, with a finished draw and with one
   in play. This is what is behind the tablet cases of 1 and 3.

## Adding or changing a check

- Prove it can fail. Break the app on purpose and watch the check go red, then put the app back. Every
  check here was tried that way: a `.fit` box without its own width, a size container on the scrolling
  list, text measured 15% short, a 9px label floor, padding that appears with the match card, Help without
  focus, a 36px close button, a clipped name, corners without their clip, a control wider than a phone,
  a redraw that drops focus, an Escape that leaves the card open, a picked row with ink in its ground's
  colour, a centre pill that takes presses, a third name form with room to show beside the second, a
  search suggestion with 60px for its name, a road with 30px for the opponent, a list 60px wider than the
  side column, spoke labels fitted to 30% more room than their arc has, a wheel drawn at 70% of its
  radius and one drawn with no room for the outline, a round pulled 40px over the name in a nation's
  list, a seed pulled 30px over the name on the match card, a "break point" label 120px wide, a close
  button 30px wide, a row of the draw menu 36px high, a redraw that no longer knows the control that was
  pressed (focus on the wheel or a landing place instead), a card without its landing place. The check that lays the page out afresh has
  its proof in the app as it is: WebKit's side column on a tablet held upright (Known findings, 5). For
  the finger: a lift that leaves the tip, a tip placed by the mouse's rule, a tip that stays with the arc
  the finger came down on, a tip shown on `mousemove` (it outlives a tap), one player lit for a match in
  play, eight suggestions under a finger, a search field that loses the focus to a press beside it.
  For text and the wheel: a road with 30px between the score and the name, a clipped name without its
  ellipsis, a name that is no longer clipped and spills, a score 520px wide in a card that cuts it off
  and in one that does not, a suggestion and Help's text 60px wider than their boxes, the top line of a
  player's card kept on one line and cut, a card's heading pulled 30px over the card's left edge, Help's
  heading pulled 20px over the top of its sheet, the search's count pulled 16px under its box, names on
  the match card that do not give way and sets pulled 60px over them, name boxes 24px narrower than their
  line, labels on the left half of the wheel not turned round, labels on its lower half run the wrong
  way round their ring, labels without `dominant-baseline`, labels along a ring begun at the end of their
  path, spoke labels fitted to 20px more than their arc is deep, a wheel with nothing written on it and
  one without its flags, the wheel's check asking only once whether a point is in an arc. One was tried
  and is not caught, on purpose: type as large as 13px on an arc 11px wide, whose capitals still fit.
- If a check finds something on `main`, report it. Do not loosen the check: excuse exactly what it found,
  as under "Known findings", and list it there.
- `@playwright/test` is pinned to the version of `playwright` the data scraper uses, so both share one
  set of browsers. Upgrade them together. Until then the CI job runs on `ubuntu-24.04`: Playwright 1.60
  has no browsers for the Ubuntu 26.04 that `ubuntu-latest` now is.
