# Where the team data comes from

`js/teams.js` is written by `node tools/teams.mjs 2026csvs.zip`. The rule for the marks from 1 to 5 is at the top of that file.
Both leagues: regular season 2026, complete. Collected on 27 December 2026.

## MLB, 30 teams

[Retrosheet, 2026 CSV files](https://www.retrosheet.org/downloads/2026/2026csvs.zip) (files dated 6 December 2026). Retrosheet asks for one thing: this
notice must appear prominently wherever the data is used. **It has to be in the game or its README too, not only here.**

> The information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at "www.retrosheet.org".

Checked:

- Each of these balances over the league: 5,575 home runs hit and allowed, 40,700 strikeouts, 16,337 walks, 39,849 hits, 21,769 runs, 2,429 wins and
  2,429 losses.
- 2,429 games is 2,430 less one: Baltimore at New York on 27 September was rained out and never played.
- All 30 records equal the standings on [Wikipedia](https://en.wikipedia.org/wiki/2026_Major_League_Baseball_season).
- Eleven totals per team, counted again from Retrosheet's [play-by-play files](https://www.retrosheet.org/events/2026eve.zip), came out the same for all
  30 teams. One game (Kansas City at Detroit, 15 April) was left out of that count because our reader could not replay it.

## KBO, 10 teams

All numbers: the [team records page of the NC club](https://www.ncdinos.com/record/majorRank.do), which lists all ten teams. The site has no robots.txt, and
its [terms](https://www.ncdinos.com/term/agree.do) cover membership and say nothing about copying figures. Typed in by hand; the table is in `tools/teams.mjs`.

Checked:

- Home runs (1,366), strikeouts (11,054), walks (5,319), hits (13,277), runs (7,301) and wins and losses (703) balance over the league; 720 games in all.
- Wins, losses, draws, home runs and batting average equal the 2026 row in all ten club articles on Wikipedia:
  [Suwon](https://en.wikipedia.org/wiki/KT_Wiz), [Daegu](https://en.wikipedia.org/wiki/Samsung_Lions), [Gwangju](https://en.wikipedia.org/wiki/Kia_Tigers),
  [Seoul Red](https://en.wikipedia.org/wiki/LG_Twins), [Seoul Navy](https://en.wikipedia.org/wiki/Doosan_Bears), [Incheon](https://en.wikipedia.org/wiki/SSG_Landers),
  [Busan](https://en.wikipedia.org/wiki/Lotte_Giants), [Changwon](https://en.wikipedia.org/wiki/NC_Dinos), [Daejeon](https://en.wikipedia.org/wiki/Hanwha_Eagles),
  [Seoul Burgundy](https://en.wikipedia.org/wiki/Kiwoom_Heroes).

Both may go back to the same official scorer, so this guards against slips, not against an error at the source.

Weak points:

- No field in `js/teams.js` is null. One number is missing at the source: batters faced. So `glove` is a close stand-in for the share of balls in play turned
  into outs. On the MLB teams it follows the exact share with r = 0.99, and two of 30 teams land one mark away.
- Strikeouts, walks, runs, errors and everything about pitching have one source only.
- Team ERA differs a little between the two sources for nine teams (Suwon 4.17 and 4.14, Seoul Burgundy 5.37 and 5.30). We do not know why. No mark or fact uses it.

## Colours

Published club colours from the Wikipedia articles and [its colour table](https://en.wikipedia.org/wiki/Module:Sports_color/baseball), darkened until they read at
4.5:1 or better on #dbe7d2, then moved apart by hand. Not always the first colour of the club: Incheon has its yellow because its red is almost that of Gwangju;
Busan its sky blue; Philadelphia and San Diego an older maroon and brown; Arizona its teal. The closest KBO pair, Seoul Navy and Changwon, can be
told apart. Some MLB pairs are hard to tell apart: Chicago NL and Texas, Atlanta and Cincinnati, Cleveland and New York AL, Cincinnati and St. Louis, New York NL and Toronto. Always show the name with the colour.

## Names

Teams are called by their place, and by one colour where a place has more than one team. The game is not connected with any league or club and uses no
nicknames, company names, logos, uniforms or player names. The Athletics have no city in their name; they played 75 of 81 home games in Sacramento.

## The two challenges

`js/real.js` counts the 13,214 regular-season games of 1981, 1988, 1998, 1999, 2010 and 2012 in Retrosheet's [play-by-play files](https://www.retrosheet.org/game.htm):
runs in 236,770 half-innings, and how many batters a team retired before the first one got on base in 26,428 starts (`tools/first-runner.mjs`). Nine of them are perfect games,
as they should be: Barker, Browning, Wells, Cone, Braden, Halladay, Humber, Cain, Hernández.
