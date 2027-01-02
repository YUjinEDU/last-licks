# Last Licks / 야구 도장깨기

Browser & mobile baseball game (1-inning solo dojo, bat/pitch challenges, and 3-inning real-time 1v1 PvP & ELO ranked seasons). Plain ES modules on the frontend (no bundler, no framework) + Node.js Cloud Run backend (`server/`) sharing the exact same pure rules engine.

## Before a push
- Work on a feature branch before merging into `main`.
- `npm test` (33 unit/rules/balance/replay/skills/font tests) and `npm --prefix server test` (REST + WebSocket PvP tests).
- `uv run tools/check.py chrome` after input or rendering changes.
- After adding or editing Korean UI strings in `js/words.js`: run `uv run tools/font.py` so `fonts/Jua.woff2` and `fonts/Jua.txt` stay in sync.
- Check `git config user.email` before committing (use GitHub noreply address).

## Rules
- `js/rules.js`, `js/bot.js`, `js/match.js`, `js/pvp.js`, `js/replay.js`, `js/skills.js`, `js/rank.js` never touch the DOM — they are imported directly by both the browser and `server/`.
- Every UI string lives in `js/words.js` in both Korean (`ko`) and English (`en`) with identical key shape.
- Solo play must always work offline without a server or account.
- Ranked PvP uses fair skills (all skills unlocked equally, no pay-to-win, no ads).
- Must work with one thumb on mobile (safe-area aware for Android/Play Store), mouse, and keyboard.
