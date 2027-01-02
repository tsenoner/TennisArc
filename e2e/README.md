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
`.github/workflows/ci.yml`. There a run ends itself after 40 failed tests or 25 minutes, so that even a
badly broken build leaves a report.

The preview is served on a port worked out from the checkout's path, so two checkouts on one machine (git
worktrees) never answer for each other; `E2E_PORT=4319 pnpm e2e` picks one by hand. If a run says its
address "is already used", a run that was killed has left its preview behind: stop that `vite preview`.

## What each check protects

| File | Test | What breaks if it goes red |
| --- | --- | --- |
| `status.spec.ts` | a finished draw's foot says 'Final results' with its day; live scores that stop answering are owned up to | The foot of the list stops saying how far the scores can be trusted: a finished draw gets an age or a refresh button back, or a draw in play keeps showing half-hourly scores as if they were live when `/api/live` answers with an `upstream` failure three reads in a row (the check waits those reads out, about 30 seconds, then for the notice to go once the feed answers). Each line of the foot has to fit the screen at 320px and at 1280px, and on a touch screen the chip under the notice stays 44px high. Not judged: the notice for an archived copy of the data, which needs a build made for a data host (unit tests: `src/app.interaction.test.ts`, "when the data host doesn't answer"). |
| `behaviour.spec.ts` | an arc is pressed at its middle, and no corner covers one | A press on a match lands on something else: a label, the centre pill, a flag, or the corner buttons, whose square boxes reach over the wheel. Checked on the full draw and zoomed in, and both again in the Nations lens, where an arc wears a flag in place of a name. The corner that is pressed to zoom in says where it leads, and the wheel has to show that section. On a touch screen a finger is also slid over the wheel, twice. Across four arcs at its foot: the tip names the player under the finger, is over the finger (not beside it, as it is a mouse) and 44px above it, and follows from arc to arc; each player's path is lit in turn and every other arc is drawn fainter (read from what is drawn, the arcs' opacity, not from a class name), and tip and light are gone when the finger lifts. And at the top, in from the rim ring by ring and over the wheel's opening, where the screen's edge is near: the tip is kept on the screen, so there it has less than 44px above the finger, has to be as high as it goes (8px from the edge), and has to end above the middle of the touch (Known findings, 9). That slide ends as one does that the browser makes a scroll of, with the touch cancelled, and tip and light have to go just the same. On a screen with a mouse the pointer is laid on an arc: the tip names its player and stands 14px from the pointer each way, on the screen, the path is lit, and both go when the mouse leaves the page. Not judged: what the tip says after the name; the tip of a mouse close to an edge of the screen, where it changes sides; a finger on an arc at the wheel's left or right rim, where the tip is kept in from the side of the screen (both slides stay near the middle); a mouse over a row of a list, which lights that player's path too; the arcs in the Seeds lens; and in the Nations lens no arc is pressed: it is asked what answers at its middle. |
| | the wheel never moves or resizes, and every control is big enough to press, in any state of the page | **The owner's first rule**, and the size of every control, asked of one page that is taken through every state with real presses: as opened, zoomed in, a match card (with a draw in play also the card of a match being played, and of one that is over), the card put away with Escape, a player card, the seed list, its Elo order, the nations list, a nation's players, the tournament browser (opened from the draw's title, on every screen: its season view as the seed's manifest fills it, Grand Slams alone), the search with its suggestions, the match of a player found there, that card put away with its close button, Help. Each is measured once the page has come to rest ("Nothing waits for a length of time"). **The wheel, in each state:** its box is where it was on the page and the size it was, to a tenth of a pixel. On the page, because a real press on a control below the fold scrolls to it, and the app scrolls back up to the wheel when a row is picked. So beside that, in the states that a press on the wheel itself or a key brings (zoomed in, each match card, the card put away with Escape), the stage and the page have to be scrolled exactly as they were just before that press: there the wheel is where it was on the screen. In the other states how far the page is scrolled is held to nothing. A card is put away in both ways, with Escape and with its close button, and the wheel is held after each. And the wheel is drawn in its box as it was: as big, one unit a screen pixel, stopping as far short of its box on every side. (A wheel can keep its box and be drawn smaller in it. A zoomed section has rings of its own: at the top, where the wheel opens, it is held to the 1.5 to 4.5px that `wheel.spec.ts` allows any wheel.) After the press on an arc what is lit is the pin: the player on the arc, or both players of a match in play. A finger leaves no tip behind; a mouse keeps its own, on the screen, naming the arc's player or, on an arc nobody has won yet, both sides of its match. With a card put away, either way, and with a nation picked (which lets the player go), nothing is lit and no arc is drawn fainter. With a player picked in the list that player's path is lit and every other arc fainter, and so with the player found in the search. For these the pointer is taken off the page first, so that what shows is the pin and not what a mouse is over. A row the list shows as picked has nothing written in the colour of its ground (here that is a row of the court-time list). The card is clear of the wheel. And nothing holds something wider than itself, in any state: not the page, the stage or the side column, to the pixel (they would scroll sideways), and no other box that clips or scrolls (`window.e2e.wider()`, the rule of `cut-text.spec.ts` without the text). **The controls, in each state:** 44px each way under a finger, 24px each way under a pointer (WCAG 2.5.8): a control that is high enough and too narrow is missed as easily. Measured are buttons, Help's sections, the search's field and suggestions, and links that are a box of their own. A corner of the wheel is measured as opened and zoomed in, and not by its box, which the wheel's rim cuts: by the largest square in which every point takes a press for it (Known findings, 8). That square is measured to the whole pixel, so one a fraction of a pixel under the least size can pass for it: a square of 43.2px by its geometry was reported for one corner of four in Chromium and for none in WebKit, one of 42.7px for all four in both. A box of the right size has to be the control's own as well: its middle has to answer for it, whether or not a test presses it ("... takes no press at its middle: ... answers there"), and at the four points half that size from its middle nothing else may answer, be it another control or anything that lies there, and the finding says how many pixels are left ("... is covered by ...: 28px of its 44px can be pressed across"). Let through are the things the app lays over the page on purpose, by name (the lens bar that stays while its list scrolls, the tournament browser, the search, Help: `OVERLAYS` in `support/probes.ts`, where a new one has to be added), and a point that is scrolled out of sight. The lens bar is let through only over what has been scrolled under it: from the foot of its own place at the top of the side column down, and only while it stands where it can: at that place, or stuck at the top of what scrolls it, and nowhere lower. With nothing scrolled that is nowhere, so a bar that covers the top of its list or of the card at rest is reported, whether the list was pulled up under it or the bar moved down over the list. Anything else over a control is reported, however it is placed. A link in a sentence is not measured, as WCAG leaves it out: those are the links that are `display: inline`, and the test holds the ones it left out against a list, the footer's "Tennis Abstract", "Flashscore" and "Report a problem", so a fourth is noticed (a link that is laid out in a row or a grid can never be one). Each state has to have had its own controls among those measured. The search, on the way: six players under a finger and eight under a pointer, a press in its field leaves it open with what it found, a press beside its field leaves the field the focus (and a phone its keyboard), a pressed suggestion closes the search and opens that player's match, with the keyboard on that card's close button. On the way too: the corner pressed to zoom in says where it leads and the wheel shows that section, and the lens switch shows the lens that was pressed as the one taken. A closed section of Help opens under a press. Double-tap zoom is off, so two quick presses are two presses. And the wheel asks the browser to leave a finger's slide to it: its `touch-action` is `pinch-zoom` where it is beside its list and `pan-y pinch-zoom` where it is on top of it. That is a style read back, once for each way a screen is held: no test moves a real finger, so whether the browser then makes a scroll of the slide is not seen. Not judged here: whether the page is laid out as its styles say (the next test: this one takes the page as the browser left it, which is what a visitor has); something over a control that reaches none of those four points; the arcs (the test above); the corners in any state but those two; where the page is scrolled to after a press that is meant to scroll; anything of the page that is painted over Help or the search while one is open; and every state the walk does not go through. Those are under "What the presses and the walk do not see". |
| | the page is laid out as its styles say, after every change | A part of the page left in a stale layout: drawn where its styles no longer put it, which is what a visitor sees until something else redraws the page. In every state of the same walk the browser is made to work every style out again and lay the page out by the result, and once more after it: the walk puts its card away with Escape, so a card is opened again and put away with its close button, and what that leaves is asked too. Every element of the page is compared before and after, and none may be anywhere else or another size; the outermost ones that are get reported by name, with both sets of numbers ("the side column is 640px wide (at 90, 784, 1083.4px high), and 804px wide once laid out afresh (at 8, 784, 684.8px high)", "button.ctrl "Seeds" in the lens bar is ..."). What is inside one of them moved with it and is not listed, so behind a known finding a second fault inside the same part is not seen (Known findings, 7). A screenshot does not show such a fault, because taking one makes WebKit lay the page out again. An animation, a transition or a scroll on its way is not taken for one as the suite is run: both measurements are made in one go, with no frame drawn between them, and every run asks the browser for reduced motion. With motion allowed that does not hold in WebKit, where Help's sheet sliding in was reported as stale ("What the presses and the walk do not see"). On the tablet held upright, in WebKit, the side column has to be found stale in the four states of finding 7: found as its styles say, the test fails with the excuses to take away. Asking repairs the page, so every step starts from a page that is right and makes one change: a fault that needs two changes in a row with nothing between them is not seen here. Asked with the finished draw and with the one in play, which has two cards more. |
| | the keyboard never loses its place, and Help gives it back | A redraw replaces the element that had focus, so the app has to hand it on. Step by step, focus has to be where the app promises it: back on the control that was pressed while that is still there (a corner, a row, a switch, the theme switch whose label changes); when it is gone or disabled, on its region's landing place (a card's close button, the draw's title); with nothing to land on, on the wheel. "On something visible" is not enough: every fallback can be seen, so a page that stopped handing focus back would pass. Help takes focus into its sheet and gives it back to its button, opened with Enter and closed with Escape, and again opened with a real press and closed with one on its cross. The tournament browser takes focus in with it, to the draw on screen, and gives it back to the draw's title, which says in `aria-expanded` whether it is open; the search gives it back to what opened it, closed with Escape or with its cross. With Enter, in both draws: zooming in, across and out, a name on the match card, a match on a player's road, a match at the top of the list, the lens switch, the draw's title (which opens the tournament browser), Escape on the card and on the browser. After a corner the wheel has to show the section that corner named, and after the lens switch the switch has to show that lens as taken. The wheel's own keys, in both draws: with the keyboard on the wheel, Home and the down arrow put its keys on the first finalist's arc, which then wears the double line of the arc the keys are on; Enter opens the match that arc stands for (the page's address names it, and the wheel outlines its two players' arcs) and the keyboard stays on the wheel; Escape puts the card away and the wheel has the keyboard still. One control of the page is asked whether it shows that it has the focus: the lens switch has an outline, once the Tab key has moved the focus (to wherever that engine takes it) and Enter has redrawn the switch. With the finished draw also, most of it with real presses, where nothing has put the keyboard on the control first (WebKit does not focus a button it is told to press, so the app does): Help, "Zoom in here", the card's close button, Escape on the zoomed wheel, rows of all three lists, the sort and lens switches, a nation and a player of it, the theme, the search, the browser's cross, another Grand Slam of the year picked in the browser (the address is the one its link has, and the title names it), the other tour, and on every screen wider than a phone a press beside the open browser, which closes it and does nothing else: the address, the card and what the wheel lights are as they were. Not judged: the order Tab goes through the page in; an outline on any other control (a corner of the wheel has a rule of its own for it); the arrows left, right and up and the Space key on the wheel; what a screen reader is told; and the real presses in a draw in play, so a fault in them is red with the finished draw and green with the other. |
| | a picked row stays readable, and a redraw never changes the scroll position | A picked row inverts its colours and nothing of it may vanish into its ground, its own text or any part of it: asked of a player who is still in and of one who is out in the seed list, of a player in a nation's list and of the lens taken in its switch, and of those last two again in the light theme, after a press on the theme switch (a row of the court-time list is asked on the walk of the second test). Pressing something at the end of a scrolled list must not throw the list back to the top (WebKit did, when the list was a size container). The presses are real ones: whatever scrolls on this screen (the side column, the stage, or the page) is scrolled to its end, and the last control of its kind that a finger can reach there is pressed: a picked row to let it go; with a card open the lens switch, there and back; and a nation, which lists its players under it. After the redraw the list has to be where it was, to 2px, or as far down as it still goes. Each of those has to have found something to scroll, on every screen, but the way back to the seed list: the court-time list is short, and where it and the card fit the report says "not asked". After each press on the lens switch the switch has to show that lens. Before the nation the card is put away with a press on a part of the wheel where nothing is drawn: no card after it, and nothing lit. Not judged: a press that is meant to scroll (picking a row brings the wheel back into view); what a nation picked with a card open does to the scroll (the card above the list goes, and the page is shorter by it); the redraw that a changed score brings. |
| | the wheel is drawn again for the size its box has now | Two pages that change size under the wheel: a phone turned on its side and back, a desktop window made smaller. The wheel is drawn in real pixels, so it has to be drawn again for its new box; left as it was it would only be scaled, its 11px type with it. After each change: one unit a screen pixel, at least 85% of the screen's shorter side, all 255 arcs, out to 2px from the box (4.5px at the top), nothing holds something wider than itself, and the wheel's box is the one a page opened at that size has. A wheel that is never drawn again fails with what it saw: "a wheel drawn 374 wide in a box of 382px". |
| `names.spec.ts` | every name shows in one form, whole | A name is written in a long and a short form and CSS shows whichever fits. In every list and card: exactly one form shows; its own box cuts it in its width alone, and only when its last form is too long for the line: that box is at least as high as the name's letters ("is 17.0px high, in a box of its own 8.0px high"); nothing round that box cuts the name off, at the left, from above, from below, or short of where the form on show ends; it does not run into anything that comes after it on its line in its row; and nothing that stands before it there, a flag or a rank, lies over any of it. It is held against all that comes after it, and the one it reaches furthest into is named: the bar and the time in the court-time list, the figures in the seed list, the round in a nation's list, and on the match card the seed, the tick and every set's score. Every row of the kind a place is looked at for has to have had its name looked at (as many names as there are such rows on the page), every one of those names has to have had something after it to be held against, and every name on a match card a set's score: a name with nothing found after it cannot be seen to run into anything. A list that is reached by a click sent straight to its control is looked at once the control says it is chosen (the lens or the Elo switch pressed, the nation's row expanded), so that no list is looked at twice in place of the next. With a draw in play the cards are those of the match held over and of every match in play, in its first, second and third set; the third has to be the one with "break point" over its points, the narrowest card there is. With the finished draw they are its longest match (five sets, three of them with a tiebreak), a match that ended with a player retiring, where "ret." stands after that player's name and the name has to have been held against it (the one furthest into the draw, found in the seed and not by a number), and the final. Also at the five sizes where the side column is at its narrowest beside the wheel, with the same three cards. Not judged here: a name moved sideways in its own box (one pulled over its box's left edge is cut there, and passes: where the letters of a short form are cannot be measured, only where their box is); a name written in one form only (the top line of a player's card, the opponents on the road: `cut-text.spec.ts`); whether a name in a list steps down no sooner than it has to (a list that shows the family name where the whole name would fit its line passes: only the names of one match card are narrowed, in the test below); what stands over or under a name's line, and anything that is laid over the name from elsewhere on the page; the room between the sets of a score, which may run together; and the names on the wheel. |
| | a name steps down through its forms, one whole form at every width | On the match card a family name of several parts has a third form ("D-Fokina"), for a line that holds neither of the others. Whether a screen gets that far depends on its font, so here the line of each name on one card is narrowed a pixel at a time, from 40px more than the whole name needs: the whole name, the family name, then the third form, in that order, never two at once. And each gives way where its line runs out, not before: at every width the form on show has to be the longest whose own width fits the room the line has (each form is measured on a line to itself, in the box's type), and one that steps down or is cut while a longer one fits is reported with the width it happened at. The name is asked about alone, so what it lies over while its line is made wider than its row is not judged. Nor are the words of one message: with the mark of the third form taken away the test is red, as it has to be, and says the family name is cut to nothing ("Davidovich Fokina" (130px in 0px)) where what shows is the third form. |
| `cut-text.spec.ts` | no text is cut, in any state of the page | A sweep of everything that shows, in thirteen states of the page: as opened, with a pointer on an arc and its tip on screen, the search with its suggestions, a match found by name, a player's card, that card closed, a zoomed section, an arc pressed in it, the seed list, the card of the player with the longest name, the Elo list, a nation's players, Help with every section open. A state that is reached by a click sent straight to an element is swept once the page shows it: the card of the arc pressed in the zoomed section (there was none before), the rows of the seed list, the Elo switch pressed, the players of the nation. Three draws, eight screens (the full-HD one has the columns of the two desktops), two of them in the light theme. Three things are judged. A box whose own lines hold text, whatever else it holds (a flag, a seed, a letter in bold), or that ends its text in an ellipsis: it is CUT when it clips sideways, with an ellipsis or without one, and holds over 1px more than it shows, and it SPILLS when it does not clip and what it holds runs over 1px out of it. Anything that clips or scrolls sideways and holds something over 1px wider than itself is WIDER (the page, the stage and the side column by name): `window.e2e.wider()` gives these alone, for a test that is not about text. And text that reaches over an edge of a box that cuts it off, at the left, the top and the bottom too, through every box round it that clips, up to the screen. Cut by design, in their width, and judged by a rule of their own: a name box, whose shortest form has to fit, and the draw's title, whose short form has to and whose form on show has to be whole (a title that stays whole on a line too short for it is cut, and says by how much). Their own box is the only one that may cut them: a name or the title that reaches over the left, the top or the bottom edge of a box round it that clips is reported like any other text (at the right such a box holds something wider than itself, which is WIDER). The tip is the one that takes the most room of all the wheel's: a pointer is taken over every arc and left on that one for the sweep, a mouse on the screens that are pointed at and a finger on those that are touched. Its events are sent to the page by the suite, in one go with the sweep, so that no redraw comes between; that a real mouse or finger brings the tip, and where it stands, is `behaviour.spec.ts`'s. The one exemption: a block of code in Help scrolls sideways where a line is longer than the sheet. The finished draw's champion has a five-set match on the road, and the player with the longest name the longest score of the draw, where a name has least room; the top line of that player's card is the longest a card has to hold. Not judged: text for a screen reader alone, the wheel's own text (`wheel.spec.ts`), the tips of the other arcs, and whether a line wraps. Text that something else lies over: a list slid 22px up under the lens bar, its first row's name and score covered, passes. A figure that is moved over its neighbour without taking its room along (a tiebreak's number shifted 12px over the next set with `position: relative`): Chromium counts it in what its cell holds and the cell SPILLS, WebKit does not count it and reports nothing. The room between the sets of a score. |
| `wheel.spec.ts` | the wheel is drawn in real pixels, fills its box, and can be read | One unit of the drawing is one screen pixel, no label is under 11px, and none is over the size the app writes at most: 13px written straight, 15px along a ring. Everything written on the wheel is painted: a label, a round's name, a flag or the pill at the centre that is not displayed, hidden or fully transparent is reported, so is a label whose letters have no fill or a fully transparent one, and so is one that comes before the arcs in the drawing, where they are painted over it. A label written straight (outwards along a spoke, as most names are, or across the centre) has the box of its letters over its own arc: the four corners and the two ends of its middle line, half a pixel in from each end and 0.36 of the type's size above and below the middle. That is a capital letter or a digit; the tails of g and y and the accents are not counted, because the tightest label in the app as it is has 0.42 of its size there. Its letters also stand on the line it is set on, within 1px. A label along its ring is at most half a pixel longer than its path, none of its letters is past an end of that path (such a letter is not drawn at all), and every letter is over the label's arc. Its letters also stand on their line, within the pixel a straight label has: every letter begins on the line, and in Chromium the middle of each letter's box is as far from the middle of the wheel as the line is. WebKit's boxes for the letters of a label on a curve do not follow the style that sets them on the line (`dominant-baseline: central`), so there the label is asked for that style. Every label runs from left to right on the screen, the right way up. A name is on an arc of its own player: with the suite's own draw, on the whole wheel and zoomed in, every letter of a label is in the name of the player whose arc it is on, in the order it is written there. The players named are counted to the last one, by screen and draw, because no font changes that number (a name gives way to a shorter form of itself, down to three letters): 15 or 16 on the two smallest wheels, 31 or 32 on the two other phones, 127 or 128 from the tablet up, none on a phone before the rings it writes on are decided; and all 127 flags of the country lens. A finished draw has its champion's pill at the centre, with its middle on the wheel's to a pixel. How many labels are written straight and how many along a ring does change with the font, the times of matches to come among them, so for those each screen has a floor, and each of the four other views one of its own: about half of what the app draws, so that another font has room. The wheel's box is at least 280px and at least 85% of the screen's shorter side, the arcs themselves are drawn out to 2px from that box on every side, give or take half a pixel (the room for the selected match's outline; up to 4.5px at the top, where the wheel opens), zoomed in as well, and all 255 arcs are there. Not judged: in WebKit, the letters of a label along a ring moved off their line with a `baseline-shift` on its path (a shift written on the label itself, a `dy`, is seen in both engines); a straight label that is a few pixels off the middle of its arc and still inside it, a label made of letters of its player's name that is no form of it, what the pill says and what it lies over, the rounds' names at 12 o'clock beyond their size and that they are painted, where a flag lies, and any colour: a label in the colour of its arc passes, and so does one that is all but transparent (`opacity: 0.01`). |
| | the final's time is found in the centre disc wherever the wheel is on the screen | The check above, not the app. The final's time is written along the level line through the middle of the centre disc, and Chromium does not always say that a point on that line is in the disc: whether it does depends on where on the screen the wheel is. The check asks about such a point twice. Here the header is made a fraction of a pixel higher and the wheel under it 12px smaller, which is how it was seen: the time, 79px long in a disc 93px across, must not be reported. |
| `times.spec.ts` | the card of a match still to come says when it starts, in the visitor's zone | A start is one moment, and the card says what the visitor's own clock will show then. The unit tests run in UTC, where a time written in UTC and one written in the visitor's zone are the same, so this is the one check there is of it. On one phone, with the draw in play, every match that is still to come today is pressed (there are two), and its card has to say its start as the draw the page is served gives it: once in the suite's own zone, London in summer, an hour ahead of UTC ("Today 16:00"), and once in a zone 12¾ hours ahead (`Pacific/Chatham`), where the same start is at another hour, at other minutes and on the next day ("Tomorrow 03:45"). What is expected is worked out from the draw's start and the suite's clock, not kept as a number, and the browser is asked which zone it is in. Not judged: the times on the wheel, in the list and in the tip, when a match that is held over resumes, a start further off than tomorrow (it has its weekday or its date for a word), and the court. |
| `browser.spec.ts` | it opens on the season of the draw on screen, keeps the keyboard in, and gives it back | The tournament browser (the draw's title opens it), served the `season` manifest, on all nine screens. A real press on the title: a modal dialog named "Tournaments", the page behind it inert, the title saying it is open. It shows the season view of the tour and the year on screen; the rail holds every year the tour has a draw for, oldest first, with that year chosen and in view on it (the rule is the next test's); the one link marked as the draw on screen (`aria-current="page"`) leads to it, has the keyboard and is in sight. With the chips on the 1000s (a short round), Tab and then Shift+Tab are pressed once for every stop and twice more: the focus is in the dialog after every press, and at more than three different places. Escape closes it, with its scrim, gives the page back and puts the keyboard on the title; so does a real press on its cross; the address never changed. Not judged: which stops an engine's Tab takes (a WebKit may pass links by), nor that the focus can be SEEN on each. |
| | the year rail steps through the seasons, and the chips pick a tier | The season's list holds every tournament of the year that is no Grand Slam (counted against the fixture), under month headings in the order of the calendar, each once, below the four Grand Slams. Each chip (1000, 500, 250) leaves exactly the fixture's tournaments of that tier and no row that says another; All brings them back. "Next year" is disabled in the latest year. **The rail is full of years**: as opened, on the latest year, it is at its end, no pixel of it is without a year, and as many years are whole in sight as its width has room for; on the panel that is 720px wide that is at least twelve. After every step and key the chosen year is whole inside the rail and within 3px of its middle, or short of the middle only where the rail has reached the end of its years on that side, and the rail never has room left empty while years are out of sight. A real press on "Previous year": the year before is chosen and placed so, its Grand Slams are shown, the list says in words that the year has no other tournaments, nothing is marked as the draw on screen, and the focus is still in the dialog. Enter on a step: the year moves and the step keeps the focus. With the keyboard on the rail: the arrows move the choice a year, Home to the oldest, End to the latest, and stop at the ends; after each key one year is chosen, it has the focus, it is placed by that rule, the Grand Slams shown are that year's, "Previous year" can be pressed unless the year is the oldest and "Next year" unless it is the latest, and the rail is one Tab stop. Not judged: the rail under a finger (dragged, with its snap), the fade at an edge of the rail that has years beyond it (a mask: seen in the screenshots only), and the rail after the window changes size. |
| | the Grand Slam champions lead to their draws, and every draw is a real link | Every draw in the season view (four Grand Slams and every other tournament) and on the board (every Grand Slam the tour has) is a link whose `href` is its own draw's address, so a middle click or a copied link goes where a press does. The board: a row for every year with a draw, newest first, five columns; the champion by family name where the manifest names one ("Sinner"), "View" where it does not, a dash that is no link and says "No draw" for the Grand Slam that was not played (Wimbledon 2020); one cell marked as the draw on screen; its head stays where it is with the board scrolled to its end. A real press on Wimbledon 2019: the browser is gone, the address is `/atp/2019/wimbledon`, the page's title and the header's title name it, the keyboard is on the title; the browser opened there is on 2019 with that draw marked. The other tour, from inside the browser: its own draws, nothing marked, and the page's address unchanged. Not judged: a middle click itself, and what any tournament that is no Grand Slam opens (the seed has no draw for one). |
| | nothing in it is cut, too small or wider than its box, and the page behind stays put | Five states of the open browser (the season view, that scrolled to its end, the other tour's season, the board, the board scrolled to its end), each swept inside the dialog alone: no text cut or spilt and nothing wider than its box (`cutText(within)`; the rail of years scrolls sideways by design and is let through by name in `support/probes.ts`), every name box shows one form whole and runs into nothing (`names(within)`), no link or button under 44px each way under a finger or 24px under a pointer, the list no wider than its box, the dialog on the screen. The wheel's box is where it was and the size it was with the browser open. The page behind: with the stage and the side column scrolled 60px first, a wheel event and a touchmove sent to the scrim and to the browser's head are cancelled, and ones sent to the list (which scrolls) are not; and a real wheel turned over the head, and over the scrim where the page shows beside the browser, leaves the page, the stage and the side column where they were (not in a mobile WebKit, which has no wheel to turn). Not judged: a real finger dragged over the scrim, and the list handing its scroll on at its end (`overscroll-behavior`). |
| `match-states.spec.ts` | a match nobody is in yet opens a card that names its round, and picks nobody | An arc nobody has won yet is drawn for the player the ratings expect there, and a press on it picks nobody: they have not got that far. On the smallest phone and a laptop, with the draw in play, the final is pressed: its card is headed "Final", both its sides read "To be decided" as text (no button, flag, seed or tick), no path is lit, no row is picked, and the page's address names no player. |
| | a match still to come lights both its players, not the one the ratings favour | The same press on a match to come whose two players are known: the card is theirs, both their paths are lit, and nobody is picked. The match is found in the draw the page is served, not kept as a number. |
| | a walkover is said as one, and shows nothing of a match that was played | The seed's draw has no walkover, so the finished draw is served with one match of its fourth round made one, with a score and a length left on it as a feed may send them. Its card says "Walkover", has no set columns, counts or length of play, marks the player who withdrew with "w/o" (named "walkover") and names the winner's tick "won by walkover"; the road on that player's card says "Walkover" after "lost to". |
| | a retirement's tick says how the match was won | On the card of the seed's retirement the tick is named "won by retirement" and "ret." is named "retired": a tick named "won" alone reads out as a match played to its end. Not judged in this file: the tip over these arcs, the other lists, and what the keyboard says of them. |
| `qualifying.spec.ts` | a qualifier's card has their qualifying matches above the main draw's, every name whole | Qualifying (#1) on the card of every player the draw marks as a qualifier, on the smallest phone and on a desktop: a row per round, first round first, above the main draw's road and under its own heading; every name in one whole form; nothing cut and no row wider than the card, with the longest score a row can hold (five sets, four tiebreaks). The seed has no qualifying, so `support/qualifying.ts` makes one for the draw's own qualifiers and lucky losers and hands it to the page with the draw. |
| | a lucky loser's qualifying ends with the match they lost | The last row says "lost to", in words, and is not drawn as a win. |
| | the list's qualifying line opens who came through, and a name there picks that player | The line says how many qualified; a real press opens a block per qualifying place and the lucky losers, latest round first; the wheel keeps its size; every control of the list is big enough to press; a press on a qualifier brings their card and leaves the list open. |
| | has no qualifying line, and a qualifier's card is as it was | A draw without the data (the seed as it is) shows nothing of qualifying. |
| `court-time.spec.ts` | the court-time switch changes the list, the key and the wheel, and the address brings the view back | The switch over the court-time list, "Total so far \| This match", on a 320px phone and a desktop, with the finished draw. A real press on "This match": the list is headed "Longest matches" and holds the draw's ten longest, longest first (their lengths are read from the draw, not kept here), the key has the steps of a single match, some arc of the wheel has another colour, and the address ends in `?sub=match`. The wheel is then where it was and the size it was, nothing is cut and nothing holds something wider than itself. A reload at that address brings the same list and the same colours. A press on "Total so far" brings the list of players, the first key, the first colours and the bare address; the browser's Back and Forward go between the two; a reload at the bare address stays there. Last, a card of that draw, whose sets were never timed, has no row of minutes. Not judged: the switch under another lens and `?sub=match` there (the unit tests), the rows' own text, a press on a row, a draw in play. |
| | a match whose sets were timed has their minutes under the score, and the names keep their room | The same two screens, with the `timed` draw. The card of its longest five-set match has a row headed "Minutes" with one figure under each set, the draw's own, and the line of both players' time on court under it; the wheel has not moved. Then the row's cost: it is part of the scoreboard, so a figure wider than a set's games widens that set's column and the names pay for it. The card is measured as it is and again with the row taken out: each figure ends where its set's games end, and every set's width, every name's room, the form each name shows and what is cut are the same either way. (Written as "1h 04m" the row took up to 12px a set, and cut "Djokovic" on the 320px phone.) Not judged: a set of 100 minutes or more, which has three digits and may widen its column by a pixel or two; the road of a player's card. |
| `screenshots.spec.ts` | screenshot | Nothing, by itself: 55 pictures of the states worth looking at. See below. The states are reached with clicks sent straight to the element, not with real presses: a picture is of the state alone, and a real press with a mouse would leave the pointer's tip and its hover in it. So a control that cannot be pressed still gets its picture: that it can be is `behaviour.spec.ts`'s to show. |
| `smoke.spec.ts` | the default draw loads, and selecting a match leaves the wheel where it is | The page as served, with real data and the real clock, on a phone upright and sideways, a tablet and a desktop: it has a title with a year in it and arcs on the wheel, a real press on the arc of a semi-final (a tap where the screen is touched) opens a match card, and the wheel's box is then where it was on the screen, to a tenth of a pixel. Nothing else of the page is judged: with real data there is no telling what it holds. The only file `pnpm e2e:prod` runs. |
| `small-draw.spec.ts` | a sheet of 32 with four byes; a sheet of 64; a picture of the draw, and of a bye's player picked | A tournament that is no Grand Slam breaks the wheel. Two draws built in memory (`makeSyntheticTourSnapshot`: 32 lines with four byes and a rebuilt line order, 64 lines with eight byes, both best of three for the men) are handed to the page in place of the seed's file, by a route of the page. The wheel has to be the whole sheet (63 and 127 arcs) with its rounds named for their own sizes (no R128 on a sheet of 32). A bye's empty line has no fill, no occupant and is not a slot still to be played, carries the word "Bye" at 11px or more, is counted in the wheel's name for a screen reader, and does not make the key of a finished draw say "Not played yet" in either lens. A real press on it, and on the first-round arc of the player beside it, opens that player's card and no match card; the bye is one row of their road and not a button; a link to a bye does the same. By keyboard the empty line is said as "Bye. … goes through to the round of 16 without a match". The final's card has two or three set columns and the key of court time reads the best-of-three hours. The foot says once that the line order is rebuilt, and says nothing for the draw that has its real one. A quarter of the 64 can be zoomed into and left, and the Elo list is as long as the draw has seeds. Then 36 pictures per engine (`small-*`): both sheets on 320x640, 390x844 and 1280x800, dark and light, each as the page, as the wheel alone and with a bye's player picked. They are not compared, they are for a person to look at; with each, every text on the wheel has to be 11px or more. Not judged: fit and cut of names on the small sheets (the sweeps of `names`, `cut-text` and `wheel` run on the Grand Slam draw only). |

Every test also fails if the page logs an error or throws.

## What the page is served

`support/draws.ts` winds the committed Wimbledon 2026 men's draw back, so the page can be seen in three states:

- `done`: the seed as it is, a finished tournament.
- `mid`: the round of 16 a quarter played, with three matches live, one suspended, the rest scheduled.
- `early`: the first round a third played.
- `timed`: `done` with a time for every set (`Match.setSec`, which the seed was written without): each
  match's length shared out over its sets by their games. `court-time.spec.ts` alone asks for it.

And a fourth thing to be served, which is the finished draw in another manifest (`Stand` in `support/draws.ts`):

- `season`: `src/fixtures/season.ts`, a manifest with a whole season in it. Both tours' 2026 calendars
  down to the 250s, with their tiers, days, surfaces and champions, on top of the Grand Slams from 2009 to
  2025 as manifests held them before those fields existed (no tier, no days, no champion; no Wimbledon
  in 2020). Only the Grand Slams have a draw in the seed, so a test may open only those. The manifest holds
  all of 2026 although the page's clock says July: the tournament browser reads no clock.

The snapshot and the live feeds of a wound-back draw are stood in for at the network (`support/app.ts`), and
the page's clock starts at 10:00 in London on 14 July 2026 every time, so "in 2 hours" always reads the same.
(`times.spec.ts` is the one file that puts the browser in another zone as well: the moment is the same.)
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
(`controllers/search.ts`). So a real press is made with what the screen has: a tap on a touch screen, a
click of the mouse on any other. `support/app.ts` has five of them:

- `press`, for a control. Playwright brings it into view, as a visitor would, and presses its middle only
  when the control answers there. When something else does, the test stops and says what:
  "button.icon-btn.card-close "Close match" does not take a press at its middle (352, 422): div.card-hd
  answers there".
- `pressAt`, for a point of the screen.
- `pressArc`, for the middle of an arc, `pressCorner`, for a corner of the wheel where its name is
  written (a corner's box reaches over the wheel, so its middle is an arc's), and `pressBare`, for a part
  of the wheel where nothing is drawn (a press there lets go of what is picked). All three bring the wheel
  back first when the page was scrolled down to its list (`wheelBack` in `support/probes.ts`), as a
  visitor has to. The first two say what was scrolled just before the press, for the test that holds the
  page to it afterwards: a press on the wheel scrolls nothing.

`behaviour.spec.ts` and `smoke.spec.ts` get to every state with these, on every screen: the two upper
corners, the arcs, a part of the wheel where nothing is drawn, a card's close button, the rows of the
three lists, the lens and sort switches, a nation and one of its players, the theme switch, the search
with its field, the line under its suggestions and one of them, Help with a section and its cross; on
every screen the draw's title, which opens the tournament browser; with the finished draw also a name and a
road on a card, the search's cross, the browser's cross, the scrim beside it, another Grand Slam picked in it
and the other tour. `browser.spec.ts` presses what is inside the browser: its views, its tours, its chips,
its year steps, a cell of the board. A press at the end of a scrolled list is one too (`toEnd` finds the
place, `pressAt` presses it). What the keyboard test does with Enter, Escape, Tab, Home and the down arrow is
a keyboard's, and so is the Escape that puts the first card of the walk away. Not pressed for real: the
two lower corners, the match at the top of the list and "Zoom in here" (Enter only), the scrims behind
Help and behind the search (a press beside either closes it), Share (it hands the page to the system
and redraws nothing), the refresh button of a draw in play, "Try again", the mark that leads home, and
the links that leave the page.

`click` is not a press: it sends a click straight to an element, wherever it is and whatever lies over it,
for a test that is about what the page shows next. `screenshots.spec.ts` uses it, and the sweeps for text
and names.

The slide of a finger is sent to the page as pointer events of the touch kind, all of them to the arc the
finger came down on, as a browser sends them: Playwright has taps, but no finger that moves. It ends with
the finger lifting or, as when a browser makes a scroll of it, with the touch cancelled.

One thing here is the browser's and not the app's. Once the stage of a narrow screen has been scrolled,
the desktop WebKit this suite runs lays the stage's scrollbar over the outer 15px at the screen's right
edge, and it takes the presses there (a phone's scrollbar takes none). So `pressCorner` goes along the
name to the first place that answers for the corner, and the walk through the states zooms in before
anything has scrolled, which is where the corners are measured. The arcs are asked about in the Nations
lens on a page that nothing has scrolled, for the same reason: on the walk, which gets to that lens with
the page scrolled, the scrollbar answered for an arc at the wheel's right rim.

And a second. A mouse stays where it last pressed: on the arc or the row it clicked, which goes on
showing that player's tip and lit path, not the pin, once the card has gone. So the walk takes the
pointer off the page, over its upper edge, before it asks what is lit by a pick. Without that step the
screen with a mouse fails in both engines ("nobody is picked any more"). On the touch screens it changes
nothing as the suite stands: 36 runs of the walk in WebKit pass without it. While the walk was written,
that WebKit was seen once to go on telling the page about a pointer at the place of the last tap after
the app had scrolled; it has not been seen since.

## Nothing waits for a length of time

A test waits for the thing it needs: `settled()` for a wheel drawn at the size of its box (the app redraws
120ms after a resize), `.help-sheet` for the lazy Help chunk, the document title for a change of year, a
`MutationObserver` for the redraw after a press in a scrolled list (`toEnd` and `redrawn` in
`support/probes.ts`). A scroll the app has started, back up to the wheel when a row is picked, is waited
for by watching it: it is over when the scroller has been in one place for three frames (`atRest`). Three
and not two, because WebKit holds a scroll where it is for a frame before it begins to move it: two
frames in one place are also how a scroll starts. The walk through the states measures a page that has
come to rest in that sense (`rested`: the stage, the page and the side column, all in one place for
three frames), so what is on screen to be measured is the same on every run. It is given 15 seconds, and
a page still on its way then fails in words: "the page never came to rest: 15 seconds after the last
press it was still scrolling (the stage, the page and the side column were at 0, 31; 0, 0; 0, 0)". After
a press, "laid out and painted" is two frames (`frames(2)`), not a length of time. Every wait says in its
failure what the press should have brought ("match cards after a press on the card's close button"), and
is given 15 seconds for it, not Playwright's five (`expect.timeout` in `playwright.config.ts`): a busy
runner is slow, not wrong. A `press` gives its control 15 seconds to answer, not the rest of the test, and so do the two waits that
would otherwise take that long and say nothing: for the search's field to write in ("the search's field,
after a press on the Find button", "the search's field can be written in") and for the address of the
other tour ("the page's address after changing the tour"). A corner of the wheel whose name is read
before it is pressed is waited for in the same way ("the wheel's tr corner, which is to be pressed"), and
where a step says at once that its control is not there, the name is not waited for at all. Do not add a sleep; find what changes.

## What the presses and the walk do not see

**Open, 2027-01-02: the tournament browser's checks have not been shown to fail.** `browser.spec.ts`, the
browser's step of the keyboard test and its state of the walk were written the night the browser was, and
none of them has been run against a deliberate break of `src/` yet ("Adding or changing a check" asks for
one per check). Until that is done they are only known to pass and to report the faults listed with the
pull request. The breaks recorded further down that name the draw menu or a year step in the header were
made against the picker the browser replaced. One of its checks has been tried since: with the rail given
back half a rail of empty room at each end (the chosen year always centred), "the year rail steps through
the seasons" failed on all nine screens in words ("years whole in sight on a rail 212px wide that has room
for 4 of 18": 2).

Left open, in plain words. Each was tried as a break of the app and went unseen, or was measured.

- **Motion.** Every run asks the browser for reduced motion (`reducedMotion: "reduce"` in
  `playwright.config.ts`), so nothing the app does only where motion is allowed is ever seen, and that is
  what most visitors have: a wheel that jumps 14px in an animation each time a card opens went unseen.
  The suite cannot simply be run the other way. With motion allowed the app as it is turns
  `behaviour.spec.ts` red in WebKit on the three phones: Help's sheet sliding in is taken for a stale
  layout ("aside.help-sheet ... at 0, 132.9 ... and ... at 0, 126.4 once laid out afresh"), and its close
  button, 44x44, was reported as under 44px while the sheet moved.
- **States the walk does not go through.** The other theme (a wheel 3px lower in the light theme went
  unseen: two tests change the theme, and ask the focus and a picked row's colours only), another year,
  slam or tour, the first-day draw (`early`), and a page whose draw did not load: "Try again" 30px high
  went unseen, because no test shows that page.
- **A change of size with something open.** The two pages that change size are just opened. What a
  change of size does to an open card, a picked player, a zoomed section or the focus is not asked: a
  resize that puts the card away and lets the player go went unseen.
- **The redraw a changed score brings.** The stand-in for the live feed answers every poll with the same
  scores, so the commonest redraw during a slam is never made in a browser. The scroll and focus checks
  redraw with presses and keys only: a score that throws the page to its top and takes the focus away
  went unseen.
- **Anything of the page painted over Help or the search.** While one is open the page takes no press,
  so nothing of it answers at any point, and the cover check and a press see Help's own elements only.
  The lens bar drawn over Help's sheet went unseen; a picture shows it.
- **The corners while something is picked.** They are measured as opened and zoomed in: corners a third
  of their size while a match or a player is picked went unseen.
- **The keyboard test's real presses in a draw in play.** They are made with the finished draw alone.
- **A finger at the wheel's left or right rim.** A tip no longer kept in from the screen's sides was red
  only on the two smallest phones with the draw in play, where a tip is wide enough to reach the edge
  from the foot of the wheel. And **a mouse's tip at the right edge**, where it changes sides.
- **A mouse over a row of a list**, which lights that player's path.
- **The browser's Back and Forward.** One test goes back and forward, between the two sides of the
  court-time switch (`court-time.spec.ts`). For the rest the unit tests hold that: eight of them fail when
  Back changes the address and nothing on the page.
- **A press beside Help or beside the search**, which closes it: neither scrim is pressed.
- **Where a press that is meant to scroll leaves the page.** One thing was seen there and is not pinned,
  because it does not happen on every run. In WebKit on the 390px phone, with the draw in play, a player
  is found in the search whose match is being played, with the page scrolled down to its list. The app
  scrolls back up to the wheel (`showWheel` in `src/app.ts`), and that scroll does not come: the stage
  stays where it was, 1257px down, with the card and the wheel out of sight. On a Mac that was 3 of 8
  tries when it was first seen and every one of 30 since (three counts of 12, 12 and 6), and none of 8
  once the feed of points (`/api/pbp`) was kept from answering; never in Chromium (0 of 12), on the
  320px or 360px phone (0 of 20), on the tablet (0 of 8), or in the WebKit of the CI runner (no line in
  its log). So the walk brings the wheel back itself before it measures that state, and says so when it
  had to: the test's report carries "seen, not pinned: ... the app's scroll back up to the wheel did not
  come (it left the stage at 0, 1257 ...)", and on CI the job's log has that line. Nothing fails when
  the app is fixed: the line stops coming.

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
whose system font is wide. `fontOf()` in `support/app.ts` says which font a run's text is in.

A known finding is excused with the room its text has and the width it needs, and both are a matter of
the font: a score in narrower figures leaves the name beside it more, and the name itself is narrower or
wider. So `cut-text.spec.ts` and `names.spec.ts` keep their findings by font (Apple's, Liberation Sans,
DejaVu Sans), and a font that is not listed for a finding gets no excuse for it.

Both CI runs can be rehearsed on any machine that has the fonts as files:

```bash
E2E_FONT_DIR=/folder/with/DejaVuSans.ttf-and-DejaVuSans-Bold.ttf pnpm e2e --project=webkit
E2E_FONT_DIR=/folder/with/Arimo-under-those-two-names pnpm e2e --project=chromium
```

The whole page is then written in the font of that folder, the wheel's own text too (the page's data is
held back until the font has loaded, so nothing is drawn or measured in the machine's font first). In
WebKit `fontOf()` says DejaVu Sans, so the findings that are known in that font are expected as they are
on CI, and widths come out to the pixel as on the runner. In Chromium the two files that keep findings by font
take the run for CI's Chromium. Arimo has the widths of Liberation Sans, letter for letter; saved as
`DejaVuSans.ttf` and `DejaVuSans-Bold.ttf` (the two names the folder is read for) it stands in for it.
How close that comes to the runner has not been measured, so where the two disagree the runner is right.
A run of Chromium in DejaVu Sans itself is a run that exists nowhere: the excuses for a wide font are
WebKit's, and it has none.

## Known findings

Things that are wrong in the app as it is, found by a check and left for a fix of their own. Each is
excused by one narrow pattern next to the check that finds it: one kind of element with its text, its size
or its place, on the screens, in the draw and in the font or the engine where it happens, and in the states
of the page where it happens. For 1 to 5 that is one state. Finding 6 is there in every state, because the
header is; 7 in the four states where a card has just come or gone; 8 in the two where the wheel's corners
are measured; 9 on four arcs of one slide. The check still catches anything else, and an excuse that no
longer finds its fault fails the test, so it cannot outlive the fix. (The excuses that hang on finding 7
only go quiet when the side column is found as its styles say, so for 7 the layout test asks outright
that it is still stale, and fails with what to take away when it is not.) Take the pattern away with the
fix.

What a run excused is in its report, as "known finding" annotations on the test. A finding that is pinned
at a number (the room a cut name has and the width it needs, a corner's square) is in a CI job's log as
well, with the numbers that runner measured (`gh run view --log --job <id> | grep 'known finding'`). That log is where the pins
for the runner's two fonts come from: it is the one place its own figures can be read.

1. **A player's road: the opponent's name beside a long score** (`KNOWN.roadFiveSets` and
   `KNOWN.roadFourSets` in `cut-text.spec.ts`). A row of the road gives the score the room it needs and
   the name what is left, cut with an ellipsis. On the champion's card of the finished draw, the
   first-round row has five sets and a tiebreak beside "Kecmanović", which needs 93px in Apple's font:
   - 320px screen, both engines: it has 52px, and reads "Kec…".
   - 820px tablet held upright: 64px while the card is the narrow one of finding 7, and room enough
     once the column is as its styles say. Whether it is narrow is measured before each sweep (a side
     column 640px wide with the card in it), so the excuse follows the cause and not the engine's name.
   - WebKit on the CI runner (DejaVu Sans), where the name needs 105px: 44px on the 320px screen, 84px on
     the 360px one, 56px on the tablet's narrow card. On the 320px screen the final's row loses its seed
     too: "Zverev 2" beside four sets and a tiebreak, 80px in 72px.
   - Chromium on the CI runner (Liberation Sans): 94px in 76px on the 320px screen, and nowhere else. A
     rehearsal with Arimo finds the same.

   Each excuse, here and in 2 to 5, holds two numbers: the room the name has there, and the width the
   name needs in that font. A name with less room is cut worse than this says and is reported, and so is
   one that needs more in the same room, which shows fewer of its letters; with more room, or needing
   less, it is still the finding.
2. **A search suggestion on one line, in a wide font** (`KNOWN.suggestion` in `cut-text.spec.ts`). On a
   screen wider than 560px a suggestion is one line: flag, name, where the player stands. "Alejandro
   Davidovich Fokina" needs 214px in DejaVu Sans and has 208px beside "In the fourth round" (the draw in
   play: 844x390, 820x1180, 1180x820, 1280x800, 1440x900) and 180px beside "Out in the fourth round" (the
   finished draw: 1280x800, 1440x900), so it ends in an ellipsis. Seen only in WebKit on the CI runner; in
   Apple's font it needs 194px and fits.
3. **The card of a match in play in its third set, in a wide font** (`KNOWN.thirdSet` in
   `names.spec.ts`). With three sets and "break point" over the points, a name has 67px on the 320px
   screen, and 79px on the 820px tablet held upright while its card is the narrow one of finding 7
   (measured before each look, as in 1). "de Minaur" needs 85px in DejaVu Sans and has no shorter form,
   so it is cut with an ellipsis. Seen only in WebKit on the CI runner; it fits in Apple's font and in
   Arimo.

4. **A player's road: a seeded opponent beside the longest score of the draw**
   (`KNOWN.roadThreeTiebreaks` in `cut-text.spec.ts`). Found when the sweep began to open the card of
   the player with the longest name. On Davidovich Fokina's road in the finished draw the fourth round
   is "6-7(4) 7-6(8) 6-3 6-7(2) 6-1", and "Auger-Aliassime 3" beside it needs 132px in Apple's font. It
   has 21px on the 320px screen (one letter and an ellipsis), 61px on the 360px one, 91px on the 390px
   one, 115px on the tablet held upright (33px on its narrow card) and 121px on the tablet held
   sideways, in both engines. In DejaVu Sans it needs 149px and has 22px, 62px, 92px, 144px on the
   phone held sideways, 116px on the tablet (34px on its narrow card) and 122px on the tablet held
   sideways. In Liberation Sans, on the CI runner as in a rehearsal with Arimo, it needs 129px and has 44px,
   84px and 114px on the three phones, and fits on the tablet. On the desktops the card is 440px wide
   and the name fits in every font.

5. **The card of the longest match: the last form of a name, cut** (`KNOWN.fiveSets` in
   `names.spec.ts`). Found when the look began to open the finished draw's longest match: the fourth
   round's five sets, three of them with a tiebreak. Beside that score the third and last form of
   "Felix Auger-Aliassime" has 87px on the 320px screen and "A-Aliassime" needs 90px in Apple's font,
   so it ends in an ellipsis, in both engines. In DejaVu Sans it needs 99px and has 85px on the 320px
   screen, and 97px on the tablet's narrow card and in the 300px side column beside the wheel (all five
   of those sizes). In Arimo it needs 86px and has 94px: it fits.
6. **The header's year steps under a finger**: gone, with the header's bar of years and slams (the
   tournament browser took its place, 2027-01-02). The steps are now in the browser, as wide as a finger
   needs, and are measured there with every other control (`browser.spec.ts`, and the browser's state of
   the walk in `behaviour.spec.ts`). The excuse `KNOWN.yearSteps` is deleted. The number is kept so that
   7, 8 and 9 stay the numbers the code names them by.
7. **The side column of a tablet held upright, in WebKit** (`KNOWN.cardFills` and `KNOWN.cardEmpties` in
   `behaviour.spec.ts`). The column is 640px wide, and up to 880px while it holds a card, with the card and
   the list side by side: the three rules in `stage.css` that begin
   `.side:has(> [data-region="card"]:not(:empty))`. When the card's region fills, WebKit applies the one
   for that region (the card floats left, half the column wide) and neither of the others. On the 820x1180
   screen the column stays 640px wide and the list keeps its full width: the card is 300px wide with
   nothing beside it, and the list starts under it, 404px further down. Chromium's card is 382px wide with
   the list next to it. Once WebKit has worked the styles out again (a change of theme does it) the column
   is 804px wide with the two side by side; and it stays 804px wide when the card closes, where it should
   be 640px again. Found by having the page laid out afresh after each change, and excused by its numbers:
   "the side column is 640px wide (at 90, ...), and 804px wide once laid out afresh (at 8, ...)" in the two
   states where a card has just come into an empty region (a match selected, a player picked in the list),
   and the same the other way round, 804px at 8 to 640px at 90, in the two where the region has just
   emptied (the card closed, a nation picked, which lets the player go). A card that takes another card's
   place, the live match's or the played one's, leaves nothing stale. Seen in Playwright's WebKit on a
   Mac and on the CI runner, with a finished draw and with one in play. This is what is behind the tablet
   cases of 1, 3, 4 and 5.
   The excuse follows the fault and not the engine's name alone: in each of those four states the column
   is measured before the page is laid out afresh (`window.e2e.sideColumn()`), and the finding is expected
   where it is 640px wide with a card in it, or 804px wide without one. A WebKit that does not leave the
   column so has nothing excused, and whatever the check reports there is new. The same measurement
   decides the tablet's place in 1, 3, 4 and 5, and there a column found as its styles say only makes the
   excuse go quiet. So the layout test asks for the fault outright: in WebKit on this screen the column
   has to be found stale in each of the four states, and where it is not the test fails with what to do:
   take `KNOWN.cardFills` and `KNOWN.cardEmpties` away from `behaviour.spec.ts`, the "tab, narrow card"
   rooms from `cut-text.spec.ts` and `names.spec.ts`, and this entry. Tried with the fault fixed in the
   app (the three rules hung on a class that the app sets): red in WebKit on this screen alone, in those
   words.
   What the excuse hides: a finding names the outermost element that changed, and everything in the side
   column moves with it. So in those four states, on this screen in WebKit, a second stale fault inside
   the column (in the lens bar, the card or the list) cannot be seen. Tried: a stale gap between the
   buttons of the lens bar, and a stale margin on the list, went unseen there and were reported on every
   other screen.
8. **The corners of the wheel on the smallest phone** (`KNOWN.corner` in `behaviour.spec.ts`). A corner
   takes a press in what the wheel's rim leaves of its box (the `clip-path` of `.corner::before` in
   `wheel.css`). On the 320x568 screen that box is 122px a side, and the largest square in which every
   point answers for the corner is 42 or 43px: a pixel or two under the 44px a finger needs. In Chromium
   three corners have 43px and the lower right one 42px; in WebKit most have 42px. Both engines, a
   finished draw and one in play, as opened (the four quarters) and zoomed in (the ways out). On the
   360px screen the square is 48px, on the 390px one 52px. The excuse is for a square of 42px or more in a
   box of 122x122: a smaller one is reported.
9. **The tip under the finger, at the top of a phone held sideways** (`KNOWN_TIP` in
   `behaviour.spec.ts`). The tip stands 44px above a finger and is kept on the screen, 8px from its upper
   edge, so above a finger near that edge it has less than 44px. On the 844x390 screen the wheel's outer
   rings are so near the edge that the tip, about 70px high, has no room above the finger at all and lies
   under it. With the finger on the outermost arc at the top, 12px from the edge (Sinner's first round,
   and Zverev's across the wheel's opening), the tip reaches 66px below the finger; one ring in, at 21px,
   57px below; two rings in, at 47px, 31px below. Three rings in, at 91px, it ends 13px above the finger.
   Both engines, a finished draw and one in play. On the other touch screens the tip ends above the finger
   all along that slide: by 19 or 20px on the tablets' outermost arc, by 35px on the phones', by 44px wherever
   there is room. The excuse is per arc, with how far the finger is from the screen's edge there and how
   far the tip reaches down below it: 66.4, 57.3 and 31.1px, the same in both engines and in all three
   fonts. A tip under a finger that is nearer the edge than that, one that reaches further down (tried:
   a tip 10px deeper), or one on any other arc, is reported.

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
  its proof in the app as it is: WebKit's side column on a tablet held upright (Known findings, 7). For
  the finger: a lift that leaves the tip, a tip placed by the mouse's rule, a tip that stays with the arc
  the finger came down on, a tip shown on `mousemove` (it outlives a tap), one player lit for a match in
  play, eight suggestions under a finger, a search field that loses the focus to a press beside it, a
  cancelled touch that leaves the tip, a tip let off the top of the screen, a tip beside the finger. For
  the mouse: a tip that stays when the pointer has left the page, a tip 4px from the pointer, a tip hidden
  by the redraw a click brings, a tip moved off the screen by it, a tip that names the player the ratings
  expect on an arc nobody has won. For the wheel: one drawn 6px smaller while a match is selected, or
  while it is zoomed, one moved 3px while a player's card or the seed list is up, while the draw menu is
  open, and while the search or Help is. For the controls: corners a third of their size, the header's
  buttons pulled 16px over each other (and one pulled over its neighbour with a z-index of its own), a strip that is no control over the edge of one, a row of Help and
  a search suggestion made too low, Help without its sections, a fourth link in the footer's sentence, a
  close button and a section of Help that take no press, a layer over the list, the lens bar moved 18px
  down over its list (seen with nothing scrolled and with the page scrolled), the mark that leads home made deaf to presses (no test
  presses it). For the waits: a search field that cannot be written in, a zoomed wheel without the corner
  to its next section (said at once), the full draw without one of its corners (said in 15 seconds). For the layout: a gap in
  the lens bar and a margin on the list that only show once a card is up (stale in WebKit, on every screen
  but the tablet of finding 7), a side column of another width there, and an animation on the lens bar,
  which has to go unreported. For the keyboard: a control that is told apart by its label, a button that
  is not given the focus when pressed (WebKit), a search that keeps the focus when it closes, a menu that
  lets the press that closes it through to the arc under it, Help that keeps the focus when it closes.
  For a change of size: a wheel that is not drawn again. For what counts as being on screen: Help's
  sections made invisible (they keep their boxes), a tip faded to nothing, a close button made invisible.
  For text and the wheel: a road with 30px between the score and the name, a clipped name without its
  ellipsis, a name that is no longer clipped and spills, a score 520px wide in a card that cuts it off
  and in one that does not, a suggestion and Help's text 60px wider than their boxes, the top line of a
  player's card kept on one line and cut, a card's heading pulled 30px over the card's left edge, Help's
  heading pulled 20px over the top of its sheet, the search's count pulled 16px under its box, names on
  the match card that do not give way and sets pulled 60px over them, name boxes 24px narrower than their
  line, labels on the left half of the wheel not turned round, labels on its lower half run the wrong
  way round their ring, labels without `dominant-baseline`, labels along a ring begun at the end of their
  path, spoke labels fitted to 20px more than their arc is deep, a wheel with nothing written on it and
  one without its flags, the wheel's check asking only once whether a point is in an arc. For what is
  written on the wheel and not seen: labels made fully transparent, labels hidden, labels not displayed,
  labels with a `fill-opacity` of 0, labels written before the arcs in the drawing. For the wheel's names: the champion's pill moved up and
  moved left off the centre, straight labels let grow to twice their size (seen on the phone, where they
  still fit their arcs), two names in five left off the wheel (and two flags in five), each arc carrying
  the name of the arc before it, labels along a ring without `dominant-baseline` on the 320px screen
  with the finished draw, which has no straight label to show it. Labels along a ring written 4px off
  their line with a `dy` are seen in both engines; moved 4px with a `baseline-shift` on their path they
  are seen in Chromium and not in WebKit, as the table says. For a name and what
  is round it: the names of the court-time list pulled 21px over the left edge of a row that clips and
  cut to 8px of their height, by their row and by their own box, a flag pulled 14px over the start of the name after it in a list, the mark
  of a retirement pulled 30px over the name before it on the match card, the name of every other row of
  the court-time list not displayed. For the draw's title: cut from below, kept whole on a line 44px too
  short for it, and its short form given 84px. For a finding that is known: a name that is known to be
  cut made to need 44px more in the same room on a player's road, and 22px more on the match card
  (letters spaced out, on the 320px screen). For the states of the sweep: the tip of an arc kept on one
  line and cut at 120px, an arc of a zoomed section that takes no press, an Elo switch that does
  nothing. For the times: a clock time written in UTC, and the word for the day worked out in UTC (seen
  in the second zone alone, where the day differs). One was tried
  and is not caught, on purpose: type as large as 13px on an arc 11px wide, whose capitals still fit.
  From the last round of breaks. For the wheel: a stage scrolled 60px when a match is selected, a list
  scrolled into view when a card closes, a wheel moved 3px by Escape and one moved by the card's close
  button. For what is lit: a path left lit by the close button and one left by Escape, a pick in the list
  that lights nothing, arcs that no longer step back while a path is lit. For presses: a flag that takes
  the press at an arc's middle in the Nations lens, a corner that zooms to the opposite quarter, a lens
  switch that always shows "Court time" as taken, a search that closes under a press in its field, a
  wheel that no longer lets go under a press where nothing is drawn, a wheel whose `touch-action` gives a
  finger's slide to the browser, a lens bar pulled 18px over the top of its list, a tour switch and a
  Find button that do nothing. For the keyboard: a pick in the search that leaves the focus behind, Enter
  on the wheel that opens nothing, a down arrow that goes nowhere, the double line of the wheel's keys
  never shown, no outline on any control. For the picked row: ink in the ground's colour in the light
  theme, a time and a name in the ground's colour on a court-time row and on a nation's player, a nation
  that throws the page to its top when picked, a seed list and a nations list too short to scroll. For
  the known findings: a tip 10px deeper under the finger, and finding 7 fixed in the app. For the waits: a
  page that never stops scrolling.
- If a check finds something on `main`, report it. Do not loosen the check: excuse exactly what it found,
  as under "Known findings", and list it there.
- `@playwright/test` is pinned to the version of `playwright` the data scraper uses, so both share one
  set of browsers. Upgrade them together. The CI job runs on `ubuntu-24.04`, because Playwright 1.60 has
  no browsers for the Ubuntu 26.04 that `ubuntu-latest` now is: move it when an upgrade brings them.
