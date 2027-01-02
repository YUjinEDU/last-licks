# Last Licks / 야구 도장깨기

[![CI](https://github.com/YUjinEDU/last-licks/actions/workflows/ci.yml/badge.svg)](https://github.com/YUjinEDU/last-licks/actions/workflows/ci.yml)
[![Play Live](https://img.shields.io/badge/Play%20Live-last--licks--kr--26.web.app-bf241b?style=flat)](https://last-licks-kr-26.web.app)
[![License: MIT](https://img.shields.io/badge/License-MIT-16233f.svg)](LICENSE)

**Zero-framework browser baseball with real-time 1v1 PvP, ELO ranked tiers, 8 pitch types, pitcher over-the-shoulder view, and deterministic server-side replay verification.** · [한국어](README.ko.md)

**[Play Now (No Install)](https://last-licks-kr-26.web.app)**: Works on mobile (one thumb), mouse, and keyboard. Solo games run 100% offline; sign in with Google for 3-inning live 1v1 PvP, friend invite links, and verified leaderboards.

[![Pitcher view, skill cut-in, and breaking-ball flight](media/gameplay-v2.gif)](https://last-licks-kr-26.web.app)

---

## Screenshots & Gameplay

| Pitcher Mound View & 8 Pitch Types | Arcade Skill Cut-In |
| :---: | :---: |
| ![Pitcher view with home grandstand, scoreboard, and 8-pitch selector](media/pitcher-view.png) | ![Slash cut-in banner when activating a skill](media/skill-cutin.png) |

| 8 Fair Skills & Bat Cosmetics | Outfield Stadium & Scoreboard |
| :---: | :---: |
| ![Skills and cosmetics customization panel](media/skills-panel.png) | ![Catcher view with outfield bleachers, pennants, and scoreboard](media/stadium-view.png) |

| Main Menu & Floating HUD | Splitter Strikeout & Walk-Off HR |
| :---: | :---: |
| ![Main menu with top HUD bar for stats, skills, ranks, and online PvP](media/menu-hud.png) | ![Classic splitter strikeout and walk-off home run GIF](media/last-licks.gif) |

---

## Highlights

- **Real-Time 1v1 PvP & Ranked Mode**: 3-inning matches (tie-breaker runner on 2nd in extra innings), 6-tier ELO/MMR seasons (**Bronze → Master**), matchmaking queue, 1-click friend invite links (`?room=XXXXXX`), turn timers, and 30s disconnect grace/rejoin.
- **Free-Aim Borderline Zone & Statcast Tunneling**: Pitch and bat freely anywhere inside or outside the visual 9-box strike zone. **4-Seam, 2-Seam, Cutter, Slider, Curve, Changeup, Splitter, or Knuckleball** (with per-pitch flutter), **LHP/RHP + arm-slot release angles**, true fastball-tunneling late break, and unified count-aware bot pitcher AI.
- **Physics-Driven Batting & EV/LA Telemetry**: Symmetric launch-angle/exit-velocity contact physics, dynamic HR distance, pitch recap dots (`1–3`), post-pitch speed/type reveal, and color-coded `km/h · LA°` hit badges.
- **Pitcher Over-the-Shoulder View & Stadium**: Toggle between Catcher View and Pitcher Mound View with animated bleachers, ballpark pennants, live center-field/grandstand scoreboard, home run fireworks & distance (`m`), and walk-off confetti.
- **8 Fair Arcade Skills & Cosmetics**: Batter (*Hawk Eye, Big Barrel, Clutch Hitter, Speedster*) and Pitcher (*Ice Veins, Trick Pitch, Fireball 165 km/h, Reliever 100% heal*) with custom SVG badges and slash cut-ins. All 8 skills are selectable equally in Ranked PvP.
- **Pure Skill Challenges & Pro Rules**: Batting Challenge, Pitching Challenge (27-batter perfect game), and PvP disable pitch/bat previews for pure real-time 1x reaction skill.
- **Daily Missions, Titles & Match History**: Claim daily point missions, unlock titles (`Slugger`, `Doctor K`, `Champion`), and track recent PvP match history.

---

## Architecture

The client is **plain ES modules with zero build step and zero frontend dependencies**. Crucially, the pure game rules (`js/rules.js`, `js/match.js`, `js/bot.js`, `js/pvp.js`, `js/replay.js`) have **zero DOM dependency** and are imported directly by the Node.js Cloud Run server for server-authoritative PvP and deterministic solo challenge anti-cheat replay verification.

```mermaid
flowchart LR
  B["Browser / Android App (Vanilla ES Modules + Canvas)"]
  FH["Firebase Hosting (Static + /api/** proxy)"]
  CR["Cloud Run Seoul (Node.js REST + WebSocket /ws)"]
  FS["Firestore Native (Seoul)"]
  FA["Firebase Auth (Google)"]
  ENG["Shared Pure Rules (rules.js · bot.js · pvp.js · replay.js)"]

  B -->|"HTTPS Static & REST"| FH --> CR
  B -->|"WSS Realtime 1v1 PvP"| CR
  B -->|"ID Token"| FA
  CR --> FS
  CR -.->|"imports directly"| ENG
  B -.->|"imports directly"| ENG
```

---

## Run Locally (One Command)

No build step required (Node.js 22+):

```bash
npm --prefix server install
npm --prefix server start
```

Open **`http://localhost:8080`** — serves both the game and local dev API/WebSocket server (`AUTH_MODE=dev`, `STORAGE_MODE=file`). Open two tabs with different local nicknames to test live 1v1 PvP locally!

### Tests
```bash
npm test                     # 33 unit, rules, balance, replay, skills & font tests
npm --prefix server test     # HTTP API & WebSocket PvP / Ranked ELO integration tests
uv run tools/check.py chrome # Full Playwright real-browser verification
```

---

## Deployment & Android App Roadmap

- **GCP + Firebase**: See [DEPLOY.md](DEPLOY.md) for Cloud Run (`asia-northeast3`), Firestore Security Rules (`firestore.rules`), Firebase Hosting, and Google Play Store (Capacitor Android) packaging.
- **Privacy Policy**: [privacy.html](privacy.html) (minimal UID + nickname storage, zero ads, instant account deletion).

---

The information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at "www.retrosheet.org".

Code is [MIT](LICENSE); fonts are SIL OFL ([National Park](fonts/NationalPark-OFL.txt), [Jua](fonts/Jua-OFL.txt)).
