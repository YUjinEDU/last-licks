// Builds js/teams.js. Usage: node tools/teams.mjs 2026csvs.zip
// The zip is https://www.retrosheet.org/downloads/2026/2026csvs.zip and is read with the `unzip` command.
//
// The rule. Inside each league the teams are ordered and cut into fifths: 1 is the lowest fifth, 5 the highest, equal teams get equal marks.
//   power     home runs per plate appearance
//   contact   few strikeouts per plate appearance and a high batting average, counted equally (sum of two z-scores)
//   arm       strikeouts per batter faced and few runs allowed per out, counted equally
//   glove     outs that were not strikeouts / (those outs + hits allowed that stayed in the park)
//   strength  wins / (wins + losses), draws left out
// The KBO table has no batters faced, so both leagues use outs + hits + walks + hit batters. glove is therefore close to, not exactly,
// the share of balls in play turned into outs: on the 30 MLB teams it follows the exact share with r = 0.99.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const SEASON = 2026, PAGE = '#dbe7d2';

// Retrosheet's code, id, Korean name, English name, colour (a published club colour, darkened where the page needs it).
const MLB = `
ANA anaheim       애너하임    Anaheim        #A3001D
ARI arizona       애리조나    Arizona        #086F76
ATH sacramento    새크라멘토  Sacramento     #003831
ATL atlanta       애틀랜타    Atlanta        #C60A3D
BAL baltimore     볼티모어    Baltimore      #9A3300
BOS boston        보스턴      Boston         #AF3A42
CHA chicago-al    시카고_AL   Chicago_AL     #27251F
CHN chicago-nl    시카고_NL   Chicago_NL     #0E3386
CIN cincinnati    신시내티    Cincinnati     #C6011F
CLE cleveland     클리블랜드  Cleveland      #002B5C
COL colorado      콜로라도    Colorado       #33006F
DET detroit       디트로이트  Detroit        #1D3F63
HOU houston       휴스턴      Houston        #A64805
KCA kansas-city   캔자스시티  Kansas_City    #0031A7
LAN los-angeles   LA          Los_Angeles    #005A9C
MIA miami         마이애미    Miami          #006B8F
MIL milwaukee     밀워키      Milwaukee      #6E5200
MIN minnesota     미네소타    Minnesota      #091F40
NYA new-york-al   뉴욕_AL     New_York_AL    #1C2C52
NYN new-york-nl   뉴욕_NL     New_York_NL    #2A3F8F
PHI philadelphia  필라델피아  Philadelphia   #860038
PIT pittsburgh    피츠버그    Pittsburgh     #845C02
SDN san-diego     샌디에이고  San_Diego      #693F23
SEA seattle       시애틀      Seattle        #005C5C
SFN san-francisco 샌프란시스코 San_Francisco #BA3400
SLN st-louis      세인트루이스 St._Louis     #B80F0A
TBA tampa-bay     탬파베이    Tampa_Bay      #3D678D
TEX texas         텍사스      Texas          #003278
TOR toronto       토론토      Toronto        #134A8E
WAS washington    워싱턴      Washington     #8E0A0A`;

// Typed in by hand on 2026-12-27, regular season 2026, final. Innings are written 1282.2 for 1282 and two thirds.
// All columns: https://www.ncdinos.com/record/majorRank.do (the NC club's own table of all ten teams).
// Second source for w l d, home runs and batting average, all equal: the ten club articles on en.wikipedia.org, for example
// https://en.wikipedia.org/wiki/KT_Wiz ; for w l d also https://ko.wikipedia.org/wiki/2026년_KBO_리그 .
// id           ko          en             colour   w  l  d  pa   ab   r   h    hr  bb  k    inn    ph   phr pbb phb pk   pr  er  e
const KBO = `
suwon          수원        Suwon          #1A1A1A 90 49 5 5839 5047 825 1441 121 597 1094 1292.0 1334 123 451 72  1161 649 598 87
daegu          대구        Daegu          #074CA1 83 58 3 5772 4940 806 1350 140 628 1017 1280.0 1304 138 471 77  1091 669 614 85
gwangju        광주        Gwangju        #C80823 79 63 2 5662 4962 769 1347 174 515 1136 1279.2 1242 139 534 71  1053 664 609 98
seoul-red      서울_레드   Seoul_Red      #A50034 78 65 1 5624 4834 723 1278 136 567 1072 1271.2 1379 118 478 90  983  726 681 89
seoul-navy     서울_네이비 Seoul_Navy     #1B1A4B 73 66 5 5615 4934 688 1318 114 485 1003 1282.2 1259 121 468 83  1249 630 551 103
incheon        인천        Incheon        #845D05 65 74 5 5633 4935 706 1276 143 549 1164 1270.1 1298 159 629 93  1111 797 729 85
busan          부산        Busan          #27689C 64 77 3 5607 5044 679 1373 113 439 1063 1275.2 1365 128 518 77  1167 742 673 107
changwon       창원        Changwon       #002B69 64 78 2 5634 4915 719 1326 134 508 1086 1270.2 1261 157 640 88  1139 772 686 108
daejeon        대전        Daejeon        #AE4300 57 83 4 5804 5074 821 1383 176 546 1148 1270.2 1408 148 575 102 1052 835 744 110
seoul-burgundy 서울_버건디 Seoul_Burgundy #570514 50 90 4 5542 4863 565 1185 115 485 1271 1267.1 1427 135 555 85  1048 817 756 97`;

const rows = (table) => table.trim().split('\n').map((line) => line.trim().split(/\s+/));
const named = (league, id, ko, en, color) => ({ id, league, ko: ko.replace('_', ' '), en: en.replaceAll('_', ' '), color });

const FIELDS = ['w', 'l', 'd', 'pa', 'ab', 'r', 'h', 'hr', 'bb', 'k', 'outs', 'ph', 'phr', 'pbb', 'phb', 'pk', 'pr', 'er', 'e'];
const COLUMNS = ['win', 'loss', 'tie', 'b_pa', 'b_ab', 'b_r', 'b_h', 'b_hr', 'b_w', 'b_k', 'p_ipouts', 'p_h', 'p_hr', 'p_w', 'p_hbp', 'p_k', 'p_r', 'p_er', 'd_e'];

function mlb(zip) {
  const csv = execFileSync('unzip', ['-p', zip, `${SEASON}teamstats.csv`], { encoding: 'utf8', maxBuffer: 2 ** 26 });
  const [head, ...games] = csv.trim().split(/\r?\n/).map((line) => line.split(','));
  const at = (name) => { const i = head.indexOf(name); assert(i >= 0, `no column ${name}`); return i; };
  const [team, type, columns] = [at('team'), at('gametype'), COLUMNS.map(at)];
  const regular = games.filter((g) => g[type] === 'regular');
  return rows(MLB).map(([code, ...names]) => {
    const own = regular.filter((g) => g[team] === code);
    return { team: named('MLB', ...names), s: Object.fromEntries(FIELDS.map((f, i) => [f, own.reduce((sum, g) => sum + Number(g[columns[i]]), 0)])) };
  });
}

const kbo = () => rows(KBO).map(([id, ko, en, color, ...n]) => {
  const s = Object.fromEntries(FIELDS.map((f, i) => [f, Number(n[i])])), [whole, thirds] = n[FIELDS.indexOf('outs')].split('.');
  return { team: named('KBO', id, ko, en, color), s: { ...s, outs: 3 * whole + Number(thirds) } };
});

const faced = (s) => s.outs + s.ph + s.pbb + s.phb;
const zs = (values) => {
  const mean = values.reduce((a, b) => a + b) / values.length, sd = Math.hypot(...values.map((v) => v - mean)) / Math.sqrt(values.length);
  return values.map((v) => (v - mean) / sd);
};
const both = (a, b) => (all) => { const [x, y] = [zs(all.map(a)), zs(all.map(b))]; return x.map((v, i) => v + y[i]); };
const TRAITS = {
  power: (all) => all.map((s) => s.hr / s.pa),
  contact: both((s) => -s.k / s.pa, (s) => s.h / s.ab),
  arm: both((s) => s.pk / faced(s), (s) => -s.pr / s.outs),
  glove: (all) => all.map((s) => (s.outs - s.pk) / (s.outs - s.pk + s.ph - s.phr)),
  strength: (all) => all.map((s) => s.w / (s.w + s.l)),
};
const fifth = (value, _, values) => 1 + Math.floor(5 * values.filter((v) => v < value).length / values.length);

// The fact is the list below at the team's best place in it; the earlier line wins when two places are equal.
const FACTS = [
  ['승률', 'best record', (s) => s.w / (s.w + s.l)],
  ['홈런', 'most home runs', (s) => s.hr],
  ['타율', 'best batting average', (s) => s.h / s.ab],
  ['득점', 'most runs', (s) => s.r],
  ['탈삼진', 'most strikeouts by pitchers', (s) => s.pk],
  ['최소 실점', 'fewest runs allowed', (s) => -s.pr],
  ['최소 삼진', 'fewest strikeouts by batters', (s) => -s.k],
  ['최소 실책', 'fewest errors', (s) => -s.e],
  ['볼넷', 'most walks drawn', (s) => s.bb],
  ['최소 피홈런', 'fewest home runs allowed', (s) => -s.phr],
  ['최소 볼넷 허용', 'fewest walks allowed', (s) => -s.pbb],
];
const nth = (n) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
function fact(s, all) {
  const places = FACTS.map(([ko, en, of]) => ({ ko, en, place: 1 + all.filter((o) => of(o) > of(s)).length, tied: all.filter((o) => of(o) === of(s)).length > 1 }));
  const { ko, en, place, tied } = places.reduce((a, b) => (b.place < a.place ? b : a));
  const line = `${tied ? 'tied for ' : ''}${place > 1 ? nth(place) + ' ' : ''}${en} in ${SEASON}`;
  return { factKo: `${SEASON}년 ${ko} ${tied ? '공동 ' : ''}${place}위`, factEn: line[0].toUpperCase() + line.slice(1) };
}

function build(league) {
  const all = league.map((t) => t.s);
  // What one side did, the other side allowed. A typing slip in either table stops here.
  for (const [a, b] of [['w', 'l'], ['hr', 'phr'], ['k', 'pk'], ['bb', 'pbb'], ['h', 'ph'], ['r', 'pr']])
    assert.equal(all.reduce((n, s) => n + s[a], 0), all.reduce((n, s) => n + s[b], 0), `${league[0].team.league}: ${a} and ${b} do not balance`);
  const marks = Object.entries(TRAITS).map(([name, of]) => [name, of(all).map(fifth)]);
  return league.map(({ team, s }, i) => ({
    ...team, w: s.w, l: s.l, d: s.d, season: SEASON, ...Object.fromEntries(marks.map(([name, m]) => [name, m[i]])), ...fact(s, all),
  }));
}

const light = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);

if (!process.argv[2]) throw new Error('usage: node tools/teams.mjs path/to/2026csvs.zip');
const leagues = [kbo(), mlb(process.argv[2])], games = leagues.map((l) => l.reduce((n, { s }) => n + s.w + s.l + s.d, 0) / 2);
assert.deepEqual(games, [720, 2429]);              // MLB planned 2,430; Baltimore at New York on 27 September was never played
const teams = leagues.flatMap(build);
for (const key of ['id', 'ko', 'en', 'color']) assert.equal(new Set(teams.map((t) => t[key])).size, 40, `${key} is not unique`);
for (const t of teams) {
  assert(t.ko.length <= 6 && t.en.length <= 14, `${t.en}: name too long`);
  assert((light(PAGE) + 0.05) / (light(t.color) + 0.05) >= 4.5, `${t.en}: ${t.color} is too pale for the page`);
}

const rate = (a, b) => Number((a / b).toFixed(3));
console.table(leagues.flat().map(({ team, s }) => ({
  team: team.en, 'HR/PA': rate(s.hr, s.pa), 'K/PA': rate(s.k, s.pa), 'BB/PA': rate(s.bb, s.pa), 'H/PA': rate(s.h, s.pa), AVG: rate(s.h, s.ab), 'R/G': rate(s.r, s.w + s.l + s.d),
  'pK/BF': rate(s.pk, faced(s)), 'pBB/BF': rate(s.pbb, faced(s)), 'pHR/BF': rate(s.phr, faced(s)), ERA: rate(27 * s.er, s.outs), glove: rate(s.outs - s.pk, s.outs - s.pk + s.ph - s.phr), E: s.e,
})));
writeFileSync(new URL('../js/teams.js', import.meta.url), `// Written by tools/teams.mjs from the regular season of ${SEASON}. Do not edit. Where the numbers, names and colours come from: SOURCES.md
export const TEAMS = [\n${teams.map((t) => JSON.stringify(t)).join(',\n')}\n];\n`);
