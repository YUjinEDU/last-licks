# Last Licks

**One inning of baseball in your browser, against 40 teams.** Pitch to nine spots. Then put your bat on the ball. · [한국어](README.ko.md)

**[Play now](https://yujinedu.github.io/last-licks/)**: no install, no account, no ads. Phone or computer. A game takes a minute or two.

[![A splitter for strike three, then a home run to win it](media/last-licks.gif)](https://yujinedu.github.io/last-licks/)

- **Beat the teams**: hold them for half an inning, then bat for half an inning. If it is even, you go again with a runner on second. 10 teams in Korea, 30 in the US and Canada.
- **Batting challenge**: how many runs before three outs? In the 236,770 real half-innings we counted, nobody scored more than 13.
- **Pitching challenge**: how many batters in a row? 27 is a perfect game. It happened 9 times in 26,428 real starts.

No game tonight? [Rain Delay](https://yujinedu.github.io/rain-delay/) has three more things for baseball fans, made from real games.

## How to play

The strike zone has nine spots. The painted band is the way the bat will go, darker where it hits best. The ring is where the ball goes. Where the ring touches the band, bat meets ball.

**Pitching.** Hold a spot and let go in the green. The whole screen is split into nine, so you need not aim for the zone itself, and on a phone you can slide to another spot before you let go. In the yellow it misses the zone, in the red it hangs in the middle. Four balls and the batter walks, ten runs behind and the game is called.

| Hold | High | Middle | Low |
|---|---|---|---|
| short | **Fastball** | **Fastball** | **Fastball** |
| longer | **Slider**: heads for the wrong side, then breaks across | **Slider** | **Curve**: starts high and drops |
| longest | **Changeup**: straight, but slow | **Curve** | **Splitter**: looks like a strike, drops out of the zone |

- You see the way the batter's bat will go. Throw it above, below or past the end. Batters of the better teams hide it more often, and they notice your habits.
- Every pitch tires your pitcher, breaking balls more than others. The more tired, the less green.

**Batting.** On a phone, hold a thumb anywhere on the screen and drag: the bat moves along with it. Let go when the ball reaches the plate, and you swing. With a mouse, the bat follows the pointer and a click swings.

- The whole game slows down as the ball comes near, so you can see where it ends and bring the bat there. The better the team, the less it slows.
- Under the ball it goes up, over the ball it stays on the ground. At the handle there is no power, past the end you miss.
- The catcher, 2, sits on the side where the ball will go. Watch the ball for high or low.
- A yellow ring is a ball. Do not swing: on a phone, just keep holding until it has gone by. After four of them you walk. Their pitcher tires, too, and then he misses more often.

**Keyboard**: arrow keys move the spot or the bat, space pitches and swings, `0` goes to the middle.

## Run it

There is nothing to install and nothing to build. `npm start` (it needs Python) and open http://localhost:8000. Tests: `npm test`, with Node 24. How hard it is, played thousands of times without a page: `node tools/balance.mjs`. The whole game in a real browser: `uv run tools/check.py` ([uv](https://docs.astral.sh/uv/) fetches the rest). After a change of a Korean text, `uv run tools/font.py` cuts the font again. What comes next: [PLAN.md](PLAN.md), in Korean.

| File | What it does |
|---|---|
| `js/rules.js` | What a swing does. There is no luck in here |
| `js/bot.js` | What the other team waits for, swings at and throws, and which pitch comes out of your gauge |
| `js/match.js` | The three games: score, sides, stamina, the end |
| `js/direct.js`, `scene.js`, `pen.js`, `field.js`, `play.js` | Turn one line of a scorebook into movement. From By the Numbers in [Rain Delay](https://github.com/YUjinEDU/rain-delay) |
| `js/main.js`, `view.js`, `sound.js` | The page, the picture, the sound |
| `js/words.js` | Every word, in English and Korean. Another language is one more object in there |

## The teams

Contact, power, pitching and fielding, each from 1 to 5, from the regular season of 2026. Where the numbers come from and how they are made: [SOURCES.md](SOURCES.md). This project has no connection with any club or league. Teams are called by their place and a colour, and there are no player names and no logos.

The information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at "www.retrosheet.org".

Code: [MIT](LICENSE). Fonts: SIL OFL ([National Park](fonts/NationalPark-OFL.txt), [Jua](fonts/Jua-OFL.txt)).
