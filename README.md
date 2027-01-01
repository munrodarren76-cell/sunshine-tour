# Sunshine Tour Golf Society app

Sign-up by tee time, hole-by-hole score entry, live results, playing partners and society handicaps.

- `docs/` is the whole website (plain HTML, CSS and JavaScript, no build step). It is served by GitHub Pages from the `docs` folder.
  Each merge to `main` starts a "pages build and deployment" run on the [Actions tab](https://github.com/munrodarren76-cell/sunshine-tour/actions), and the site updates when that run finishes, usually within a minute. If a run sits in the queue, the old site stays up. The next merge starts a fresh run, which publishes everything merged so far.
- `docs/config.js` holds the Supabase project URL and the public anon key.
- `schema.sql` sets up the database in Supabase (paste into the SQL Editor and run).
- Player names and handicaps are loaded separately and are not kept in this repository.

Handicap rules live in `docs/handicap.js` and match the 2026 workbook.

## Front page

The front page has four buttons: Events & sign-up, Enter score, Results and How to Use the New Web App. "Enter score" goes straight to the card of the event just played; it stops doing so once that event is final. The last one opens the players' guide, which is in `docs/guide/` with a note on how to update it.

Don't link straight to a PDF or picture that is part of this site. Opened from a phone's home screen, the app has no browser buttons, so players can't get back. Show it on a page of the app instead, as the guide, the handicap review and the photos do. Links to other sites, such as Google Drive, are fine.

## Calling out scores by voice (trial)

Nothing links to the trial. Send testers `https://munrodarren76-cell.github.io/sunshine-tour/#/voice`. Opening it turns the microphone on for Enter score in that browser only and shows a practice card that is never saved. `#/voice/off` turns it off again. Everyone else's Enter score page is unchanged.

It uses the phone's own speech recognition, so there is nothing to pay for or set up. Some iPhones open the microphone and then hear nothing (a known Safari fault), so the keyboard's microphone is offered as well. How spoken words become scores is in `docs/voice.js`.

## Ryder Cup score

The overall score at the top of Hall of Fame > Ryder Cup is typed in by hand: change `RYDER_SCORE` in `docs/archive.js` after each Ryder Cup event.

## Home screen icon

The Sunshine Tour badge shows when a player adds the app to their home screen. The pictures are in `docs/img/icons/`: `apple-touch-icon.png` is for iPhone and iPad, and `docs/manifest.webmanifest` lists the ones for Android. A phone may keep the icon it had when the app was added, so to see a new one, delete the old icon and add the app again.

## Changing an event's title or message

On the organiser's event page, the box near the top holds the event title and the message players see under it. Change either one and press "Save title and message". Leave the message empty to show none.

## Finding old events

The Events page and the Organiser page list every event, grouped by season. This season shows in full; tap an earlier season to open it. Nothing drops off the list as time goes on.

## Adding or removing tee times

On the organiser's event page, the Tee times section lists every tee time with how many are booked in it. "+ Add a 1st tee time" or "+ Add a 10th tee time" adds one more at the end of that tee. "Remove" takes a tee time away: anyone booked in it moves to "Any time" for you to place, and later groups on the same tee move up one tee time with their players, so the tee times stay evenly spaced. Nothing in the database needs changing for this.

## Weekly team games

Each event has a team game, picked on the organiser's event page (or when creating the event). Teams are the tee-time groups, and the results page works out each group's team score from the hole-by-hole Stableford points. The leading group is picked as the team winner by default when finalising.

Games so far: Total points, 3x Multiplier, 4x Multiplier, 543, Upbeat 543, Cha Cha Cha, Upbeat Cha Cha Cha, Irish Rumble, Sumstroke, 2 to Count, Less is More and Dusty Bin. 543 and Upbeat 543 use the par of each hole, and Sumstroke the stroke index, from the `courses` table (set up by `history.sql`). The rules live in `docs/teamgames.js`, one entry per game, so a new game is one short entry there.

To switch this on in an existing database, run this once in Supabase > SQL Editor:

```sql
alter table events add column if not exists team_game text not null default 'total';
```

## Blobs (dot holes)

Course stats > Blobs & points counts every hole scored 0 points (a blob), or 1, 2, 3, 4 or 5+ points if you change the points box, from the same rounds as the other course stats, so it replaces the DotHoles tab of the season sheet. Pick a season, the last 12 months, all time or a start date. It shows the most blobbed holes with the players who blobbed each one most, and a table of every player's blobs on each hole. Choose "All courses" to add every course together: it shows each player's total, each course's total and the most blobbed holes anywhere, instead of holes 1 to 18. The page always opens on WWGC, this season, with a minimum of 1 round; raise "Min rounds" to list only regular players.

## Playing partners

The Partners page starts with a top 10 of who has played with the most different people. It opens on this season, and the box above it changes it to an earlier season, the last 12 months, all time or a start date. It uses the tee-time groups in the app plus the team letters in the old score sheets, which start in September 2020. Letters with more than 4 players (Ryder Cup days, two-team days and mistyped letters) are left out. Below it, each player can see who they have and haven't played with this season.

## History and charts

The Results, Player history, Course stats and All-time pages show every round back to 2013, when the Sunshine Tour began, not just rounds entered in the app. They replace the Points by Date, Player History, Score byHole and Hole by Pts tabs of the Charts spreadsheet, and the All Time Appearances sheet. `history.sql` already holds every season's appearances up to 2026; from 2027 the app counts them itself.

The "Money winners" tab on Results (also linked from Hall of Fame) lists each season's players by money won, rounds, £ for £ or profit (tap a column heading to sort), from the winnings saved for each event. To show a link to a Google Sheet version next to it, paste the sheet's link into `MONEY_LIST_URL` in `docs/archive.js`.

Rounds from 2013 to 27 December 2018 come from the old Handicaps & Earnings spreadsheets: run `pre-2019-rounds.sql` once in Supabase > SQL Editor, after `history.sql`. Those rounds have each player's total, new handicap and (from 2016) earnings, but no hole-by-hole scores and no course, so they are all down as WWGC. Earnings weren't recorded before 2016.

To load the history (once):

1. Run `history.sql` in Supabase > SQL Editor. It adds the `courses` table (par and stroke index), the `history_rounds` table and the `all_rounds` view.
2. Follow the steps at the top of `google-sheets/HistoryExport.gs`. It reads Sunshine Tour (Charts) 2026 without changing it and saves `sunshine_history_rounds.csv` to Google Drive.
3. In Supabase > Table Editor > history_rounds, choose Insert > Import data from CSV and pick that file.

Rounds from 2013 to 2018 come from the old Traditional Excel spreadsheets: run `google-sheets/HistoryExportEarly.gs` the same way (it needs the Drive API service added) and import `sunshine_early_rounds.csv` into `history_rounds` too.

Rounds before 3 September 2020 have totals only. Rounds from then on have points for each hole.

## Putting the app on the Google Site

In Google Sites: Insert > Embed > By URL, paste the app's address (for example `https://munrodarren76-cell.github.io/sunshine-tour/#/history`), choose "Whole page", then Insert and drag it to full width. Each page of the app has its own address, so a Site page can open straight onto Results, Player history or Course stats.

## Divisions and prizes (23 Dec 2026)

Events listed in `DIVISION_DATES` in `docs/app.js` get a Divisions tab: the field split into two equal halves by handicap, each with its own leaderboard and prizes (1st to 4th, a booby for last, and nearest the pin on every par 3). A player can win a place and a nearest the pin, but only one nearest the pin. There is no countback: equal points share the position, so two players on the top score are joint 1st and the next player is 3rd. Players enter their distance from the pin in metres and centimetres on each par 3 with their score, and the tab shows the nearest three in each division on each hole. Nearest-the-pin prizes go hole by hole in order, and a player who already has one is skipped for the next nearest. The organiser can change any hole's winner on that tab when logged in. To switch this on, run this once in Supabase > SQL Editor:

```sql
alter table events add column if not exists ntp jsonb not null default '{}';
alter table scores add column if not exists pin jsonb;
```

## Spot prizes (31 Dec 2026)

Events listed in `SPOT_PRIZES` in `docs/app.js` get a Spot prizes tab and a line about the prizes on the sign-up page and in the night-before email and WhatsApp. For 31 Dec (Bert's prizes) that's nearest the pin in two on holes 1, 6, 10, 14 and 18, and longest drive on hole 15. Players enter their distance from the pin with their score, and the nearest on each hole wins. On 31 Dec there were no tape measures, so distances are in shoes (`shoes: true` on that event); without that line they are in metres and centimetres. The organiser picks the longest drive on that tab when logged in, and can change any other winner there. A player can win more than one, but must stay for the presentation to win: if a winner has left, the organiser picks the next nearest. The winners also start off the "Other prizes" box in the write-up. It uses the same two database columns as the divisions prizes, so there is nothing new to run.

## Night-before email and WhatsApp

On the organiser's event page, open "📣 Night-before email and WhatsApp". Pick the week's skins allowance (full shot allowance, a maximum of one shot a hole, or no shots for gross skins), and if you like add your own opening line and anything extra about the team game (such as "Declare in 9's"). The rest fills itself in: how many are playing and in what size groups, the team game and its rules, the skins line, the score link, a reminder to keep up the pace, and the start list.

- **📋 Copy email** copies the message with the start list as the usual table of boxes (blue for the 1st tee, yellow for the 10th), ready to paste into a new email in Outlook or Gmail. "Copy subject" and "✉️ New email" help with the rest.
- **💬 Send with start list picture** opens the phone's share menu with the start list picture and the message as its caption: pick WhatsApp and the group. On a computer it copies the message and downloads the picture to attach.

The skins allowance also changes the skins draw: the app takes the shots that don't count that week back off each card (using the course's stroke index and the handicap played off), so the right player wins each hole. Individual scores and the team game always stay on full handicap. A hole scored 0 points stays 0, since the card can't show by how much it was missed.

To switch this on, run `sendout.sql` once in Supabase > SQL Editor.

## Post-event write-up

On the organiser's event page, "📝 Write-up" drafts the weekly report from the results. Your own words, and any changes you type straight into the draft, save as you go and follow you to any device where you're logged in as the organiser, so you can write on an iPad and send from an iPhone. Once you've changed the draft by hand it stays as you left it; "↻ Rebuild from results" starts it again from the boxes and the latest results. If two devices have different words for the same box, the page shows both and lets you choose. Players can't see any of it until you show it to them.

Once the event is final, press "Show to players" under the draft and the write-up becomes the first thing players see when they open the event, on a Report tab. They get a copy of the draft as it was when you pressed the button, so later changes only show after "Update players' report". "Take it down" removes it. A finished event without a report opens on its results. The copy is kept in the event's `sendout` column (see `sendout.sql`), so there is nothing new to run.

At the bottom of the report, "Share this report" has buttons for WhatsApp and Email. Each opens a message with the headline, the opening paragraph and a link to the full report, ready for you to pick who gets it. "Copy full report" copies every word, with headings and bold in WhatsApp's style. Players see these buttons too.

Reports pasted in with `###` headings, `**bold**`, `*italic*` or `- ` bullets show as proper headings, bold, italic and bullet lists.

To switch the sharing on, run `writeup.sql` once in Supabase > SQL Editor. Until then the write-up is kept only on the device you type it on.

### Nicknames

On Organiser > Players, type a nickname under a player's official name. It is used only in the write-ups; scores, results, handicaps and the spreadsheets keep the official name. On the write-up page, Nicknames is set to "A few" (each player's nickname appears once, at their last mention), and can be changed to "Every time" or "None". The handicap changes always use official names.

To switch this on, run `nicknames.sql` once in Supabase > SQL Editor.

## Hiding results until the reveal

On the organiser's event page, "🤫 Hide results from players" keeps that event's leaderboard secret. Players can still send and correct their scores, and the Results and Divisions tabs show "Results are under wraps" with a count of scores in, but nobody except the logged-in organiser can see any points. The hidden scores also stay out of Results by date, Player history and Course stats. Press "🎉 Reveal results" when you're ready and everyone can see them straight away. You can finalise while results are hidden; they stay hidden until you reveal them.

The database does the hiding, not just the page, so nobody can peek. To switch this on, run `hide-results.sql` once in Supabase > SQL Editor.

## Winnings and skins

On the organiser's event page, "💷 Winnings and skins" opens the winnings page for that event. It adds up each player's winnings from four parts and saves the total to the Results page and their season earnings:

- **Team game and individual prizes** follow the paysheet (`PAYSHEET` in `docs/winnings.js`, from Sunshine Tour Paysheet.xlsx): £3 a head, shared out by the number of players and the size of the winning team (4-ball, 3-ball or 2-ball). The team pot is shared equally by the winning group, so £12 for a 4-ball is £3 each. The leading group is picked for you and follows the scores as cards come in or are corrected, unless you tick a different group yourself. "Change the amounts by hand" lets you set your own prize amounts for one event, and the paysheet only covers 5 to 52 players, so outside that you type them in. There is no countback: tied players share the money for the places they cover, so two players on the top score each get half of 1st plus 2nd, and the next player is 3rd.
- **Skins:** the pot is £1 a player, in whole pounds spread over the 18 holes, with the bigger amounts on the first holes drawn (24 players: £2 on the first 6 holes drawn and £1 on the other 12; 40 players: £3 on the first 4 and £2 on the other 14). Press "🎲 Draw a hole" for a random hole, or pick the hole you called yourself. The app reads every card: a unique highest Stableford score on that hole wins the pot, otherwise the money rolls on to the next hole drawn. If the last of the 18 holes is tied, keep drawing holes (in a fresh random order) until someone has the only top score on the hole drawn. If a card isn't in the app, set that hole's winner by hand. Players can follow the draw on the Results tab.
- **Other:** any extra amount for a player, such as a nearest the pin.

The draw is saved after every hole, so you can close the page and carry on.

To save time on the evening, press "🎲 Pre-draw all 18 holes" beforehand: each event gets its own random order. Only you can see it (it's kept in the `skins_plans` table, which players can't read), players can still send their cards, and the holes show on the printable sheet. At the event, "Reveal all 18 holes" plays the whole draw at once, or "Reveal the next hole" goes one at a time. Run `skins-plan.sql` once in Supabase > SQL Editor to switch this on.

"🖨 Printable sheet" on the winnings page gives a one-page A4 sheet laid out like the old Skins Payout tab: the money for each of the 18 draws, every group with its tee time and players for the team game, and the prize places from the paysheet. Whatever the app already knows (holes drawn, winners, team scores, prize winners) is filled in, and the rest is left blank to write on, so you can print it before the event and check your paper against the app afterwards.

Only the organiser can change any of this. The database lets players write only bookings and their own cards, never events or results, and once the first skins hole is drawn players can't send or change a card either, so nobody can alter a score to win a skin. The organiser can still correct any card from the event page.

To switch this on, run `winnings.sql` once in Supabase > SQL Editor (after `hide-results.sql` if you run that again).
