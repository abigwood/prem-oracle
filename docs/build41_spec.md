# Prem Oracle 1.10: build 41 feedback log (Adam's TestFlight review, 2 Dec 2026)

Build 40 is on TestFlight and the 1.10 worker is live (2a72c63b, rollback 4fb20ea0). Adam is reviewing screens on his iPhone. Each change is approved in chat, then added to the clickable prototype (https://claude.ai/artifact/ES929UJaS3BQGcxwqGVH5S) and the design PDF. Everything goes to Code as ONE build 41 slice once Adam says "that's all". Adam said go at 20:10: prompts in claude/V1.10_Build41_Code_Prompts.md.

The 1 Dec "you usually pick 6" vs a 4-game draft mismatch is now FIXED BY ITEM 10 (that text is removed), so it no longer needs a 1.10.1 fix.

## 14–17. New share cards and live Results (approved by Adam 20:10, "code all these new updates")
- 14. Board 12b "Share my week" card (19:02; trimmed 19:09 and 19:10): one purple image: slim header "League · MW13 / Name's week · 6 games · full time"; "MY WEEK +N pts" with this-week and season places; all 6 games (home circle, final score, away circle, "you 2-1", fixed-width badge); footer "PREM ORACLE · Think you can beat that next week?" plus join code and link. No exact/results summary line.
- 15. "Share this result" (19:27, board 07, opened played match): a green one-line 40px button under PICKS AND POINTS opens the share sheet with a purple card for that ONE fixture: header "League · MWN · FT", (HOME) score (AWAY) and "🎯 N exact · X of Y got the result"; every mate's name, pick and fixed-width badge ("you" in green); footer "PREM ORACLE · Think you can call it?" plus join code and link. Played games only (picks stay hidden before kick-off). The earlier "Share this round" button on the list was tried and REMOVED (19:25/19:27).
- 16. Results "as it stands" (19:39, boards 11b Sat 17:05 and 11c Sun 16:05): Results fills in WINDOW BY WINDOW. Until the last game of the last window settles: gold header badge "AS IT STANDS · DAY HH:MM" (not "WEEK N SETTLED"); lock bar names the next window ("Next results after the 17:30 game · LIV v AVL" / "Week settles after the last game · TOT v BHA 16:30"); "YOUR WEEK SO FAR +N pts" and "=2nd as it stands ›"; settled games show score and badge (tappable for mates' picks); games to come show "v" and their kick-off time in a dashed grey pill where the badge goes (your pick still shown); NO podium / Share my week row. When the final game settles it becomes board 12 (green "WEEK N SETTLED", final place, podium + share row). Uses the same settle events as the League tab.
- 17. League tab "Share" pill (19:52, boards 06, 06b, 11; new board 06c): a green "⇧ Share" pill at the right end of the This week / Season / 🏆 Trophy cabinet row (same 26px pill size). Shares WHICHEVER view is highlighted as one purple card: week table (all players + week points), season table (all players + season points), or Trophy cabinet (20:02: mirrors the real Trophy cabinet screen: header row PLAYER · 🏆 · 🥈 · 🥉 · PODIUMS; every player in cabinet order with position, name, frosted movement arrow, gold/silver/bronze counts and podium total, "–" for none; leader row gold); "you" in green; usual PREM ORACLE footer + join code. Season card is "SEASON · AS IT STANDS" with NO medal emojis (19:58: the season isn't finished) and a MOVEMENT column instead (19:59: green ▲N, red ▼N, grey –, green "NEW" for first week, same as the League tab, frosted at opacity .55 like the League tab, 20:00); only completed-week cards show medals. Week cards show 🏆 / 🥈 / 🥉 in a small column before the points (19:55); ties share a medal, and medals go to the top three DISTINCT scores (so =2nd gets 🥈 and the next score down gets 🥉). 1st-place row(s) get a GOLD highlight (19:56): gradient #FFE07A→#F2C14E, text #3D2A00, name weight 900; joint leaders all get it. To fit four pills on one line, the pills never wrap (11px, padding 3px 9px).

## 1. My Picks list (approved 11:03, prototype board 07; reconfirmed 14:41; card-size rule updated 15:38 and 18:50; grey darkened 18:52 and 18:53; FT moved 18:55; footer right-aligned 18:57; circles aligned 18:58)
- Remove the weather and the "N of M mates picked" pill from every card (weekend and midweek). Remove the "Forecasts: Apple Weather" credit from the list (it also overlapped the last card).
- Compact cards: 38px circles, 32px score boxes, a date and time column, and "Locks next" in small text above the date.
- ALIGNMENT (18:58): on every card, played or not, the team circles and the score boxes sit in exactly the same horizontal positions, so they line up down the list.
- Played card: background #C8CDD6, border and footer divider #AEB5C1 (darkened twice at Adam's request, from #E1E4EA / #CFD4DC). The final score sits in the same position as the prediction boxes (white boxes, #B7BDC8 border, dark digits).
- FT tag (18:55): a small "FT" pill sits IMMEDIATELY LEFT of the final-score boxes ("FT 2 – 0"), so it clearly marks the actual result, not the player's pick. Style: 10px, weight 900, #3A4152 text, white background, 1px #AEB5C1 border, 5px radius. It must NOT take space in the row layout (position it absolutely against the score group, 6px left of the first box), so the circles don't shift.
- Slim footer row (11px), RIGHT-aligned under the score boxes (18:57): "You 2-1 [badge]" in dark #141A26, weight 700 (was grey), using the pointsBadge colours. "FT" is no longer in the footer.
- CARD SIZE (final, 18:50): EVERY match card (unplayed, played, weekend, midweek, and the card at the top of the opened played view) is ONE uniform fixed height of about 70px. The played card fits its result row AND the slim footer inside the same 70px; it is NOT taller. Cards never stretch; a round with fewer games just leaves space at the bottom. Fixed 6px gap between cards.
- Six fixtures, all played, must fit on one iPhone screen (390×844) with no scrolling; more games scroll.
- Proposed, still to confirm: once all games are played, the lock bar reads "All 6 played · Your week: 14 pts".

## 2. Opened played match (approved 11:09; prototype board 07, tap the played Friday card; alignment 19:28)
- Top: the same compact played card as in the list (same 70px, grey, "FT 2 – 0" tag and right-aligned "You 2-1 [badge]" footer). No team-name text in the footer; screen readers still get the full names.
- Remove the weather, the Apple Weather credit, the mates pill, and the big "MATCHWEEK N · FINAL · score · Your pick … · N point" box.
- A "PICKS AND POINTS" list sits directly underneath, with pointsBadge colours. Summary: "🎯 N exact · X of Y got the result" (never "0 exact").
- ALIGNMENT (19:28): each pick sits in a fixed-width (about 34px), centred column with tabular digits; every points badge is ONE fixed size (56×24, centred text), so picks and badges line up straight down the list. The "you" row (#F1E6F5) gets a matching 1px border (#E3D2EC) so all row edges line up.
- No round tabs on the opened view; "‹ All picks" goes back.

## 3. Opened unplayed match / pick screen (approved 11:23, prototype board "Match card"; reconfirmed 14:39 for every match)
Top to bottom, fitting one iPhone screen:
- "‹ All picks". No lock bar on this view.
- Hero card: "Locks next" (only for the next lock), date and time at 15px, 52px team circles, 38px filled pick boxes (#420A42, white digits). NO "SAVED" label (it overlapped the boxes).
- One info line: "Matchweek N · 📍 venue · weather icon + temp°", plus a small calendar (＋/✓) button on the right.
- Teams and form card: 32px circle, full club name in bold, 6 round W/D/L form dots on the right; a small grey "vs" between the two rows. No HOME/AWAY labels.
- Oracle forecast card (moved ABOVE the pick, Adam's choice; percentages only, no scoreline): a three-part bar with "Home N% · Draw N% · Away N%".
- Row: 🔒 "Your pick is locked in" on the left (when a pick exists; otherwise "Tap + or − to set each score"), and the full "N of M mates picked ›" pill on the right, which opens Who's in.
- Steppers (− score +, − score +), white with grey borders.
- "Update pick" button (green #0B7A4B).
- Weather attribution at the bottom, small: KEEP Apple's OFFICIAL " Weather" mark plus the legal/data-sources link, exactly as WeatherKit requires (the app already uses the mark; don't replace it with plain text). Required wherever weather shows.
- Removed: the old Matchweek/date header strip, the separate "9°C FORECAST" and venue pills, the big HOME/VS/AWAY block, the "YOUR PICK IS LOCKED IN · Team 2-1 Team · Change it anytime…" panel, the dashed divider, and the "Hidden from your mates…" footnote.

## 4. My Leagues sheet (approved 14:28)
- Bug: "Done" shows a box/focus ring that overlaps the first league row (iOS draws the keyboard-focus ring because focus is put on Done when the sheet opens).
- Fix: "Done" is plain green text (16px), top right, with no border or box. Don't auto-focus it on open; the focus ring shows only with keyboard or switch control (`:focus-visible`), never on open by touch.
- Clear gap (about 14px) between the title row and the first league row.
- Slightly tighter rows so 6 leagues, the "One pick per match…" note and "Join or create a league" fit without scrolling.
- Check every other sheet for the same focus-box issue: the mates' sheet "Close", and the league switcher on League, My Picks, Results and Week complete.

## 5. Saving a pick: confirmation (approved 14:37, prototype board 07)
- Remove the large "Pick saved." banner at the top of My Picks (it pushed the whole list down).
- Instead, after saving, the card for that game shows small green text "Pick saved" (11px, #0B7A4B) in its TOP-RIGHT corner, above the pick boxes, mirroring "Locks next" on the left. It fades after about 2 seconds and doesn't change the card's size. VoiceOver announces "Pick saved" (role="status").
- No toast, no tick badge, no outline.

## 6. Results: mates' picks sheet (approved 14:47, prototype board 12)
- KEEP the existing points badges and the "PICKS & POINTS" heading exactly as they are in build 40: same size, width, bold weight, gold glow and position on the score row. Badges stay one fixed width so the column lines up.
- ADD a small "FT" tag after the second team circle (e.g. (SUN) 0-2 (TOT) [FT]): 11-12px, #5E6676 on a #ECEEF2 pill with a 6px radius.
- REMOVE the full-width "Close" button at the bottom (it was cut off behind the tab bar). Replace it with green "Done" text (16px) at the top right, on the same row as the grab handle. Swipe-down still closes. Same focus rule as item 4 (no focus box on open).
- The sheet must always end ABOVE the tab bar; nothing hidden behind it. In big leagues the sheet grows up to just below the header and only the picks list scrolls; the score, FT, Done and summary stay fixed.

## 7. Results list: uniform badges (approved 14:49, prototype board 12; bottom buttons reworked 19:02 and 19:05; lock bar 19:06)
- Lock bar (19:06): ONE line, "Week 14 opens when {admin} picks the games". Drop "· we'll ping you". No wrapping; a long admin name truncates with "…".
- The exact-score badge on the Results game cards reads "🎯 +5". DROP the word "exact" (this replaces slice E's "🎯 +5 exact" label everywhere it's used as a badge).
- EVERY points badge on the game cards (🎯 +5, +2, +1, 0) is ONE fixed size, the same as the mates' sheet badges (same width and height), so the column lines up and the "you 1-2" pick text never shifts. Gold, green, pale green and grey colours and the gold glow stay the same.
- Section label shortened to "YOUR 6 GAMES · TAP ONE FOR YOUR MATES' PICKS" (fits on one line).
- Screen-reader label stays "Exact score, 5 points".
- Bottom row (19:05): ONE row of two equal buttons, about 40px tall, 8px gap, 12px radius, 14px bold text. LEFT: "🏆 Week 13 podium ›" (gold outline style: #FFF4D6 fill, 1.5px #F2C14E border, #5A3D00 text), moved down from its old spot under the YOUR WEEK card. RIGHT: "Share my week" (green), one line only; the second line "Can you finish above me this week?" is dropped.
- The height saved (the old podium pill, the old 54px two-line share button and the second lock-bar line) goes to the 6 result cards, which grow to fill the screen between the section label and the button row.

## 8. Picks share card, drawRevealCard (approved 15:00 via artifact comment, prototype board 10b)
- Goal: ALL mates' picks on ONE card image. No more splitting into "1 of 2 / 2 of 2" swipe cards.
- Header shrunk to two slim lines: league name (bold, truncates with …) with "MW13" on the right; then small 20px team circles "(MUN) v (BRE) · picks locked · 15 players".
- REMOVE the big 52px team circles, the big league title, the "PREM ORACLE" eyebrow above it, and "1 of 2".
- Rows: name left, pick right ("No pick" in muted text), slightly slimmer rows. "you" is still highlighted in green.
- Footer on one line, "PREM ORACLE · Think you can call it?", plus the small "Join league CODE · link" line.
- Layout rule for the 1080×1920 image: a single column up to about 22 players; above that, TWO columns (name + pick) so it stays one card. Only fall back to a second image if a league is too big even for two columns (unlikely).
- Purple #420A42 body / #38003C header / #00FF87 bar stay (slice E). The group-chat preview shows one photo.

## 9. League tab: table first (requested 15:02 and 15:30 via artifact comments, prototype boards 06 and 06b)
Priority: show as much of the league table as possible (target: all 15 rows on a 390×844 iPhone, no scroll). Applies to every league the player switches to.
- "Your week" card becomes ONE slim bar (about 40px): "YOUR WEEK · 6 of 6 picked …… Season 15th NEW". Remove the big 26px heading and the "Beat Biggers: he won Week 12…" chase line.
- This week / Season / 🏆 Trophy cabinet pills are smaller (min-height 26px, padding 3px 10px).
- Table rows slightly tighter (6px vertical padding).
- Remove the "Scroll for all N mates/players" hint.
- Move "Invite mates · code · Share link ›" and "＋ Create your own league" OUT of the fixed area and INTO the end of the scrolling table, as ONE row after the last player: "Invite · CODE · Share link › · ＋ New league". Still shown for every player.
- Keep the lock bar. Applies to This week, Season and the Trophy cabinet views. When picks are owed, "Pick N more games" still shows (kept compact).

## 10. Admin League tab: main green button (requested 19:12, 19:14 and 19:15 via artifact comments, prototype board A1)
All three states of this button share one style: ONE line, about 44px tall (was 70px), 16px bold text, 12px radius, no second line.
- Admin, week not set: "Set matches for Week N" (Adam's wording); new league: "Set your first matches". (Was "Pick games for Week N" / "Pick your first games".) Second line "Sat 5 – Mon 7 Dec · you usually pick 6" removed, which also removes the 1 Dec draft-count mismatch. The "Not picked by Fri 12:30? We'll pick a random 6 for you." line below stays.
- Admin, week published: "Week N is live ›". Second line "N games · see who's picked" removed.
- Player in someone else's league (e.g. Kav's): "6 of 6 picked ✓". Second line "Kav runs this one · next lock Sat 15:00" removed (the lock bar already shows the next lock).

## 11. League tab during the weekend (live after a kick-off window) (requested 19:31 and 19:33 via artifact comments, prototype board 11)
- The purple "your place" bar becomes ONE line: big place ("=2nd"), then the latest game: (MUN) 2-1 (BRE) · you 2-1 [badge].
- REMOVE the first text line "N pts · behind {leader} / top of the table" ("no need").
- "See mates' picks ›" button: 40px tall (was 56px), one line, 12px radius.
- The space saved goes to the league table, which fills down to the tab bar (11 rows visible before scrolling on a 390×844 iPhone, up from about 9). Same table-first rules as item 9.

## 12. Who's in (requested 19:43 via artifact comment, prototype board 08)
- REMOVE the line "You see who has picked. Nobody sees what anyone picked until this match kicks off." The progress bar goes straight into the PICKED / NOT YET box.
- Nudge button (19:45): reads just "Share" (was "Send to the group chat" + "Opens your share sheet"); one line, 40px, 15px bold, 12px radius. Still opens the share sheet.
- Bug fix (included at 20:10): the nudge text said "Fourteen of us are" when 13 of 14 had picked; it must use the real picked count.

## 13. Week complete: the podium (requested 19:49 via artifact comment, prototype board P5)
- REMOVE the footnote "Medals go into each league's Trophy cabinet. Week N+1 opens when {admin} picks the games." The screen ends with the Share the podium / Full table buttons.
- Podium fills the screen (19:50): podium area 430px tall (was 360); blocks 1st 215px, 2nd 160px, 3rd 115px (were 150/108/76). The "You finished" card and the button row sit just above the tab bar; no empty space.

## Weather (house rule: weather is always free)
Decided by these screens: weather appears ONLY on the opened card of a game that has not been played yet (the info line plus Apple's official attribution). It never appears on lists or on played games.

## Build 42 additions (Adam's TestFlight 41 review, 3 Dec)

## 18. Opened pick screen fills the screen (Adam's TestFlight review of build 41, approved 09:47: option A)
- Build 41 left a dead band (about 110pt) at the bottom of the opened unplayed-match screen.
- Option A: keep every element the size approved in item 3. The content column is a full-height flex column with justify-content:space-between, so spare height is shared out as equal gaps between "‹ All picks", hero card, info line, teams/form card, forecast, lock row and steppers.
- "Update pick" + the Apple Weather line are ONE group pinned at the bottom, just above the tab bar (thumb reach). No dead band on any iPhone size; on a small screen gaps shrink to the normal minimum (8px) and nothing overflows.
- Options B (enlarge everything) and A+B were mocked and NOT chosen.

## 19. Picker title font (Adam's TestFlight review of build 41, approved 09:54)
- The picker sheet title ("Edit line-up" / "Pick your fixtures", `.picker-head h2`) uses Georgia serif. Change it to the app's main font: Inter, weight 800, letter-spacing -0.01em, same size. Nothing else on that screen changes.
- Not yet decided by Adam: the other Georgia leftovers in styles.css (`.day-card summary strong`, `.league-card h2`, `.action-card h3`, `.league-form h3`, `.pick-section-head h3`). Code: list where each one shows in the app, but change only `.picker-head h2` unless Adam approves the rest.

## 20. My Picks cards fill the screen (Adam's TestFlight review of build 41, approved 10:00; replaces item 1's "fixed 70px, never stretch")
- Every match card in a round (played and open) is ONE shared height, and that height GROWS to fill the space from the lock bar / round tabs down to the tab bar. Cards stay uniform with each other. Circles, boxes and text keep their sizes; content is vertically centred.
- Limits: never smaller than about 62–66px (more games than fit, so the list scrolls); never taller than about 100px (a short round, e.g. 4 midweek games, stops growing and may leave a small gap).
- The played card keeps its result row and footer together and centred, inside the same height. The 6px gap between cards stays.

## 21. Played card footer: "Full-time" (approved 10:00; replaces item 1's FT pill)
- REMOVE the small "FT" pill beside the final-score boxes.
- The played card's footer row now reads "Full-time" on the LEFT (11px, weight 900, #3A4152, letter-spacing .04em) and "You 2-1 [badge]" on the RIGHT (dark #141A26, weight 700, as now). Divider line stays.
- Same footer on the compact card at the top of the opened played match (item 2).

## 22. Admin "Week N is live" screen fits one iPhone screen (Adam's TestFlight review of build 41, approved 10:04)
Build 41 needed a scroll bar; the "N of M picked / Who's in" card was cut off behind the tab bar. Tighten so everything fits above the tab bar on a 390×844 iPhone with no scrolling (6 games):
- "‹ League" sits directly under the lock bar (remove the big gap above it, about 8px gap only).
- "Week N is live" banner slimmer: 36px tick circle, title 20px, subline "6 games · 11 players" 13px, padding about 10px 14px. Same purple banner + green bar, same wording.
- THIS WEEK'S GAMES card: header row padding about 9px 14px; game rows about 44–50px (they share the card's height, minimum 44px), team circles 34px, time 14px bold. More games than fit: rows stop at 44px and the list scrolls inside the card.
- "You can change these until the first kick-off": padding about 7px 14px.
- "N of M picked" card compact: title 17px, "Picks stay hidden until each kick-off" on ONE line (truncate with … if needed), "Who's in ›" button 40px tall. The card sits fully above the tab bar.
- No wording changes.

## Build 43 additions (3 Dec)

## 23. Small-iPhone League Share pill (approved 10:34, found on the iPhone SE in build 42)
- On narrow screens (iPhone SE / 13 mini width), the 4th pill "⇧ Share" is clipped to "Shar" because the four pills can't wrap.
- Fix: when the pill row can't fit "⇧ Share", the share pill shows the ⇧ icon ONLY (same green pill, 26px tall, square-ish), keeping all four pills on one line. aria-label stays "Share this table". Wider iPhones keep "⇧ Share". No sideways-scrolling row.

## 24. Admin "N of M picked" card wording (approved 10:34)
- "Picks stay hidden until each kick-off" is truncated even on an iPhone 17. Change it to "Hidden until each kick-off" so it fits on one line (keep the one-line + "…" rule as a fallback).

## Build 44 additions (3 Dec)


## 18 REOPENED: opened pick screen still has dead space on Adam's iPhone
- Adam's iPhone, build 42, opened MUN v COV (unplayed, picked, WITH weather 9°, venue, form dots, forecast bar 36/26/38): everything is packed at the top with small gaps; "Update pick" + Apple Weather sit mid-screen, and there's a ~450pt empty band above the tab bar. Item 18 did not apply.
- Your screenshot 04 (CHE v BOU: no weather, no form, "Forecast unavailable") DID spread out. So the rule works in that state but not with full data.
- Find the real cause before changing anything. Suspects: (a) weather / forecast / form arrive after first paint and re-render the detail into a wrapper that isn't covered by the `display: contents` chain, so main sees one block instead of the separate pieces; (b) opening by TAPPING a card in the list (not reload / deep link) leaves a different DOM or main scroll state; (c) main has no definite height in that path.
- Required: the item 18 result in EVERY state: tapped from the list and reopened; weather on and off; forecast present and unavailable; form dots present and missing; after the async data lands. Prefer a structure that doesn't depend on fragile `display: contents` chains (e.g. render the detail as its own full-height flex column).
- Proof: simulator screenshots on iPhone 17 and iPhone SE of MUN v COV-style data (weather + form + forecast), opened by tapping from the list, taken after data has loaded. "Update pick" + Apple Weather must sit just above the tab bar with the gaps spread evenly.
- Add a test that renders the full-data state and checks the bottom group is pinned.

## 25. My Picks cards: scores stay inside, bigger centred circles (approved 10:50)
- Bug in build 42: the row is wider than the card, so the pick boxes spill past the right edge (seen on Adam's iPhone).
- Each card: min-width:0 and overflow:hidden; nothing may sit outside the card's right edge.
- Date column 84px → flex:0 1 64px (min-width:0, no wrap), text 13.5px; "Locks next" still fits. It shrinks first if space is tight.
- Team circles 38px → 44px (code 11.5px, border 3px), in a middle group (flex:1, justify-content:center) so space either side is even and they line up down the list.
- Pick boxes stay 32px, flush right, ~10px card padding to the edge.
- Same widths on played cards (Full-time footer unchanged).
- Proof: screenshots on iPhone 17 and iPhone SE: no box clipped, circles centred.

## 26. Every screen opens instantly (Adam, 10:56; found on "Mates' picks")
- Adam's iPhone, build 42: tapping into "Mates' picks" (Dob3 Conf.) shows grey loading placeholders for a few seconds. Adam's rule: no screen may hang or take seconds to load, anywhere in the app. Not acceptable to ship as is.
- Step 1, measure: time every screen on a real network (simulator + throttled 4G), tap to content. List each screen, which requests it waits on, and how long each one takes (worker time vs network). Find why Mates' picks is slow (sequential calls? per-match calls? no cache? waiting on something unrelated?).
- Step 2, fix (client side):
  - Show the last-known data straight away from local cache, then refresh in the background and update in place (stale-while-revalidate). Skeletons only on the very first open, when nothing is cached.
  - Prefetch on app open and on tab switch: league table, my picks, mates' picks for open/played matches, results, so tapping in finds data already there.
  - Fire independent requests in parallel, never one after another. Don't block a screen on data it doesn't show.
  - Every request has a timeout (~4s) and one retry; on failure keep the cached view and show a small "Couldn't refresh · Retry" line, never a blank or stuck screen.
  - Hidden-until-kick-off rules stay exactly as they are: never cache or show mates' picks before kick-off.
- Targets: any screen opened before shows content in under 300ms; a first-ever open under 1s on good 4G; no screen ever stuck on skeletons.
- If the worker itself is slow (e.g. one request per match), write down the worker change needed with timings, but DO NOT change or deploy the worker in this build; Adam decides.
- Proof: a table of before/after timings per screen, plus a screen recording or screenshots of Mates' picks opening instantly after the first visit. Add tests for cache-first rendering, the timeout + retry, and the failure line.

## Build 45 additions (3 Dec)

## 27. Who's in, enhanced (approved 18:27; prototype board 08 "Who's in")
- Countdown: gold pill "🔒 Locks in 1h 37m" (#FFF4D6 fill, 1.5px #F2C14E border, #5A3D00 text, 13px 900) on the right of the team-circle row; ticks while the screen is open. More than 24h away: "🔒 Locks Sat 12:30". The old "Thu 20:00" text goes.
- Heading "N of M picked" (was "N of M mates have picked"; also fixes the has/have grammar). Progress bar unchanged, under it.
- Names as chips in ONE white card: "PICKED · N" label (green) then chips "✓ Name" (#F1FBF5 fill, #BFE9D0 border, #0B6B3A text; the "you" chip #DDF7E9 / #9FE3BD / #420A42); divider; "NOT YET · N" label (#8A3D00) then grey chips (#EDEFF3 fill, #DDE1E8 border, #3A4152 text). Chips 26px tall, padding 0 9px, 12px weight 800, no wrap inside a chip, rows wrap, 5–6px gaps. Counts must be right (PICKED count = the N in the heading).
- Screen fills to the tab bar: the content column spreads its sections evenly (space-between); Share button 44px and "Prem Oracle never messages your mates itself." sit just above the tab bar. Must still fit (or scroll cleanly) in a 21-player league on an iPhone SE.
- Nudge preview text: "{not-yet names, comma separated}: (TOT) v (FUL) locks in 1h 37m and you're not in. 1 of 7 picked so far 👀" with small 22px team circles inline in the preview. Link on one line under it without https:// (ellipsis if too long). Use names exactly as set in the league.
- SHARED nudge must mirror the new format (Adam): Share sends a PICTURE CARD plus the text, through the existing share sheet.
  - Team circles on the card are the real club circles (club colours, ring and code, 34px), same as the app; never blank or white.
  - Card (same purple family as the other share cards, #420A42 with the #14E77C top bar): league name (left) + "WHO'S IN" (right); team circles; the countdown pill; "N of M picked" + bar; "NOT YET · N" chips; footer "PREM ORACLE · Get your pick in".
  - Text sent with it: "{names}: TOT v FUL locks in 1h 37m and you're not in. 1 of 7 picked so far 👀 {link}" (team codes in the text, since chat apps can't show circles).
  - The card shows only WHO has/hasn't picked, never any pick. No lock-screen or league-name rules change.
  - If the target app drops the picture, the text alone still works.
- Proof: screenshots on iPhone 17 and SE (7-player and 21-player leagues), the share sheet preview, and the generated card image.

## 28. Results mates' sheet: "Share this result" (approved 18:37; prototype board 12, tap a game)
- Add a green "⇧ Share this result" button (42px, 12px radius, 15px weight 900, #14E77C with a 3px #0B8A4B bottom edge) at the bottom of the Results mates' picks sheet, under the list, above the tab bar. The list scrolls in big leagues; the button stays fixed. The sheet must still end above the tab bar (item 6 rule).
- It opens the share sheet with the SAME purple result card as build 41 item 15 ("Share this result" on an opened played match). Reuse that renderer; do not build a second one. Card: league · MWN + FULL-TIME; team circles + final score; summary; every mate's name, pick ("No pick" muted) and fixed-width badge; you in green; footer "PREM ORACLE · Think you can call it?" + join code and link.
- Text sent with the card: "BRE 1-1 ARS · 0 of 7 got it. Next one's TOT v FUL at 20:00 👀 {link}". Drop the "Next one's…" part when there is no next game.
- Settled games only. Works in "as it stands" weeks and settled weeks.
- Bug fix in this sheet: Adam's build 44 shows "0 of 7 got the result" correctly, but check every summary everywhere uses: "🎯 N exact · " only when N > 0. Never "0 exact".
- Proof: screenshots of the sheet with the button (7-player and 15-player leagues, iPhone 17 and SE) and the generated card.

## Build 46 additions (3 Dec)

## 29. Who's in nudge: circles on one line + bigger circles on the card (prototype board 08)
- Nudge preview text: "(CHE) v (LIV)" is ONE unbreakable group (white-space: nowrap on circle + "v" + circle). If it doesn't fit at the end of a line, the whole group moves to the next line. Never split the two circles across lines. (Adam's build 45 screenshot: CHE ended line 1, LIV started line 2.)
- Nudge picture card:
  - Card shape 4:5, 1080×1350 (was 1080×1920). WhatsApp cropped the 9:16 card in Adam's chat: the league name, WHO'S IN and the PREM ORACLE footer were cut off. 4:5 shows whole in WhatsApp and iMessage.
  - Team circles about double: ~180px each on the 1080-wide image (club colours, ring, code ~46px), centred on their own row with a "v" between.
  - Under them, centred: the countdown pill; then "N of M picked" centred with the bar; then the "NOT YET · N" chips in a white box; then the footer. Sections spread evenly top to bottom, no big empty bands.
  - Big leagues: chips shrink, then "+N more" (as build 45).
- Proof: Adam's case (CHE v LIV, "Locks Sat 12:30", 6 not yet) preview on iPhone 17 and SE, plus the generated card for 1, 6 and 15 not-yet players.

## 30. Result card (item 15 renderer, used by both result shares)
- Header keeps "MWN · FT" (Adam: keep FT, not FULL-TIME).
- Same 4:5 shape (1080×1350) so WhatsApp doesn't crop it.
- Fills its space: rows grow taller to fill the card (7 players must not leave the bottom third empty); big leagues shrink rows as today (two columns rule from item 8 if needed). Bigger team circles in the header, like item 29.
- Item 15's own share (opened played match) switches to the new text, so both shares send the same: "BRE 1-1 ARS · 0 of 7 got it. Next one's TOT v FUL at 20:00 👀 {link}".

## Keep
- Keep the build 45 fix to the 1.9-era "Your results" line (no "🎯 0 exact scores"). Adam accepts this exception to "1.9 byte-identical".

## 31. Results mates' sheet: Share pill in the header (approved 19:23; replaces item 28's bottom button)
- Score row: (HOME) score (AWAY) [FT] … then a green "⇧ Share" pill on the right, where "PICKS & POINTS" was: 32px tall, padding 0 13px, 999px radius, #14E77C with a 2px #0B8A4B bottom edge, #0B3D22 text 13.5px weight 900; aria-label "Share this result". Opens the same share as item 28 (item 15's card + text).
- "PICKS & POINTS" moves down to the summary line: "5 of 11 got the result" on the left, "PICKS & POINTS" right-aligned on the same line (10px, 900, .12em, #0B8A4B), just above the list.
- REMOVE the big "⇧ Share this result" button at the bottom of the sheet. The list takes that space (Adam's 11-player league must show all 11 rows on an iPhone 17 without scrolling).
- Settled games only, as before (no pill before a result).
- Proof: Adam's case (LEE 3-0 COV, Massive Prem, 11 players) on iPhone 17 and SE.

## 32. "Couldn't refresh." blank League screen (regression from build 44 · item 26) — MUST FIX
- Adam's iPhone, build 45, League tab (Massive Prem, SETTLED): the whole tab is just a card "Couldn't refresh." plus "Manage leagues". No table, no Retry, no last-known data. He sees it "quite a bit".
- Cause (from the code): item 26 put a 4s timeout + one retry on EVERY read (API_TIMEOUT_MS = 4000 in app.js). Production reads (the /state chain, Durable Object wake, KV) can take longer than that on a real phone network, so a first load that used to succeed slowly now fails, and the League tab has nothing cached to fall back on, so it shows only the error.
- Fix:
  1. A screen must NEVER be replaced by "Couldn't refresh." If anything was ever shown for that league (table, picks, results), show it from the phone's saved copy and put the small "Couldn't refresh · Retry" line under it. Keep a saved copy for the League tab (table, this week, season, cabinet) and Results per league, like Mates' picks.
  2. Timeouts: 4s only for a BACKGROUND refresh when a saved copy is already on screen. When nothing is on screen yet (first load, league switch with no saved copy, app launch), wait up to 15s with the skeleton/loading state, then retry once.
  3. If it still fails with nothing saved: show a friendly state with a real Retry button ("Couldn't load Massive Prem · Retry"), and auto-retry when the app comes back to the foreground or the network returns. Never a dead end.
  4. Measure real production times: read the build 44 diagnostics on a device/simulator against PRODUCTION for /state (season and round), /picks, /reveal-slot; put the numbers in the report. If any production read is regularly over ~2s, write down the worker fix (e.g. one combined /state, KV snapshot) for Adam to decide; do NOT change or deploy the worker.
  5. Check every other screen (My Picks, Results, Who's in, Mates' picks, Profile, admin screens) for the same "error replaces the screen" pattern and fix the same way.
- Tests: a slow read (6s, 10s) on first load still renders; a slow background refresh keeps the saved view with the Retry line; a failure with nothing saved shows the Retry state and Retry works; no screen ever shows only "Couldn't refresh.".
- Proof: screenshots of League with a slow network (first load, saved copy + failed refresh, nothing saved + failure) and the production timing table.
