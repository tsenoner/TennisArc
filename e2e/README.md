# Browser tests

The unit tests run under jsdom, which lays nothing out. Everything here needs a real browser: where things
are on screen, how big they are, what a press lands on, where the keyboard focus goes, what scrolls. The
suite runs the built app in **Chromium and WebKit** on eight screens, from a 320px phone to a full-HD monitor.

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
| `behaviour.spec.ts` | an arc is pressed at its middle, and no corner covers one | A press on a match lands on something else: a label, the centre pill, or the corner buttons, whose square boxes reach over the wheel. Checked on the full draw and zoomed in. |
| | the wheel never moves or resizes when a match is selected or the draw is zoomed | **The owner's first rule.** The wheel's box is compared to a tenth of a pixel before and after a card opens, a live card updates, the card closes and the draw zooms. Also: the card never lies over the wheel, and nothing scrolls sideways. |
| | every control is big enough to press | 44px under a finger, 24px under a pointer (WCAG 2.5.8), with a match card and a player card open. Also that double-tap zoom is off, so two quick presses are two presses. |
| | the keyboard never loses its place | After zooming, opening and closing cards, stepping through the years and changing the lens, focus is on something visible, never dropped to `<body>`. A redraw replaces the element that had focus, so the app has to hand it on. |
| | Help opens with the keyboard inside it, and gives it back | Focus moves into the Help sheet and returns to the Help button on Escape. Help is a lazy chunk: the test waits for `.help-sheet`, not for a length of time. |
| | a picked row stays readable, and a redraw never changes the scroll position | A picked row inverts its colours and no part of it may vanish into its ground. Pressing something at the end of a scrolled list must not throw the list back to the top (WebKit did, when the list was a size container). |
| `names.spec.ts` | every name shows in one form, whole | A name is written in a long and a short form and CSS shows whichever fits. In every list and card: exactly one form shows, it is not cut, and it does not run into its neighbour. Also at the five sizes where the side column is at its narrowest beside the wheel. |
| `cut-text.spec.ts` | no text is cut, in any state of the page | A sweep of every piece of text for clipping, an ellipsis, or running out of its box, and for sideways scrolling, through search, cards, a zoomed section, all three lenses and Help. Three draws, two themes. |
| `wheel.spec.ts` | the wheel is drawn in real pixels, fills its box, and can be read | One unit of the drawing is one screen pixel, no label is under 11px or longer than its arc, the wheel is at least 280px and at least 85% of the screen's shorter side, and all 255 arcs are there. |
| `screenshots.spec.ts` | screenshot | Nothing, by itself: 41 pictures of the states worth looking at. See below. |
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
Apple's font. On the CI runner Chromium falls back to Liberation Sans, which is about as wide, and WebKit
to DejaVu Sans, which is much wider. That makes CI's WebKit the strictest judge of whether text fits: a
check that is green on a Mac can be red there, and the failure is real for anyone whose system font is wide.

## Known findings

Three things were already wrong on `main` when the suite was written. Each is excused by one narrow
pattern next to the check that finds it, so the check still catches anything else. Remove the pattern with
the fix.

1. **Court-time list** (`KNOWN` in `cut-text.spec.ts`): a time of ten hours or more with the star of a
   match in play, such as `11h52*`, is 49px wide in a 44px column and hangs 5px into the row's padding.
   Live draws only; nothing is cut or overlapped.
2. **Player card** (`KNOWN_SMALL` in `behaviour.spec.ts`): the matches on a player's road are 40px high on
   touch screens, where every other control is 44px.
3. **Card of a match in play, 320px screen, wide font** (`KNOWN_IN_A_WIDE_FONT` in `names.spec.ts`):
   "Davidovich Fokina" does not fit beside the points column even in its short form, and is cut with an
   ellipsis. Seen only in WebKit on the CI runner (DejaVu Sans); it fits in Apple's font. The pattern
   applies there alone.

## Adding or changing a check

- Prove it can fail. Break the app on purpose and watch the check go red, then put the app back. Every
  check here was tried that way: a `.fit` box without its own width, a size container on the scrolling
  list, text measured 15% short, a 9px label floor, padding that appears with the match card, Help without
  focus, a 36px close button, a clipped name, corners without their clip, a control wider than a phone,
  a redraw that drops focus, an Escape that leaves the card open, a picked row with ink in its ground's
  colour, a centre pill that takes presses.
- If a check finds something on `main`, report it. Do not loosen the check.
- `@playwright/test` is pinned to the version of `playwright` the data scraper uses, so both share one
  set of browsers. Upgrade them together. Until then the CI job runs on `ubuntu-24.04`: Playwright 1.60
  has no browsers for the Ubuntu 26.04 that `ubuntu-latest` now is.
