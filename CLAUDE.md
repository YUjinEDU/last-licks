# Last Licks / 야구 도장깨기

One inning of baseball in the browser. Plain ES modules: no framework, no build, no dependencies. `README.md` says what each file does, `PLAN.md` (Korean) what comes next and why in that order.

## Before a push
- **Every push to `main` is live within minutes** (GitHub Pages). Work on a branch and merge when everything below passes.
- `npm test` (Node 24), then `uv run tools/check.py`, also with `firefox` and `webkit` after a change of the input or the drawing. The first time: `uv run --with playwright==1.61.0 playwright install`.
- After a change of the rules, the pitches or the bots: `node tools/balance.mjs`. Harder teams must stay harder, and no lazy way of playing may beat a thoughtful one.
- After a change of a Korean text: `uv run tools/font.py`, or the new letters come out in another font.
- In a new clone, check `git config user.email` before the first commit: this history is public, so use the noreply address of GitHub.

## Rules
- Where the pitch is, where the bat is and the moment of the swing decide everything. `js/rules.js` never rolls dice.
- `js/rules.js`, `js/bot.js` and `js/match.js` never touch the page. All luck comes in through `rand`.
- Every text is in `js/words.js`, in both languages.
- Teams are a place and a colour. No club names, no player names, no logos.
- The sentence from Retrosheet stays word for word on the page and in both READMEs.
- No ads, no donations, nothing to buy. The game works without an account and without a server.
- It has to work with one thumb on a phone, with a mouse, and with the keyboard alone.
