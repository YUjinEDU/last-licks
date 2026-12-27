// What really happened in the 13,214 regular-season games of 1981, 1988, 1998, 1999, 2010 and 2012, counted from the play-by-play of Retrosheet.
/** Half-innings with 0, 1, 2 ... runs. */
export const RUNS = [171049, 35831, 16552, 7543, 3385, 1409, 613, 221, 88, 49, 15, 10, 4, 1];
/** A team's pitchers from the start of a game: how often they retired exactly 0, 1, 2 ... batters before one got on base. 27 is a perfect game. (tools/first-runner.mjs) */
export const IN_A_ROW = [8972, 5661, 4185, 2742, 1524, 1063, 710, 484, 253, 277, 175, 119, 88, 57, 34, 18, 15, 13, 8, 7, 7, 2, 1, 1, 1, 0, 2, 9];
export const sum = (list) => list.reduce((a, b) => a + b, 0);
/** How many reached n or more. */
export const atLeast = (list, n) => sum(list.slice(n));
