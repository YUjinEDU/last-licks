// How many batters in a row a team retired from the start of a game, before the first one got on base. Usage: node tools/first-runner.mjs <year>eve.zip <core.js>
// Needs unzip and core/core.js of https://github.com/YUjinEDU/rain-delay. Gives { games: tries, n: { "0": .., "27": .. } }.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
const { parseFile, replay } = await import(pathToFileURL(process.argv[3]));
const n = {}, perfect = []; let tries = 0;
for (const game of parseFile(execFileSync('unzip', ['-p', process.argv[2], '*.EV?'], { maxBuffer: 1 << 30, encoding: 'latin1' }))) {
  const row = { away: 0, home: 0 }, over = {};
  for (const { pitch, after } of replay(game).steps) {
    if (pitch !== null || over[after.batting]) continue;
    if (after.bases.some(Boolean) || after.score[after.batting]) over[after.batting] = true; else row[after.batting] = (after.inning - 1) * 3 + after.outs;
  }
  for (const side of ['away', 'home']) { tries++; n[row[side]] = (n[row[side]] ?? 0) + 1; if (row[side] >= 27) perfect.push(game.id); }
}
console.log(JSON.stringify({ tries, n, perfect }));
