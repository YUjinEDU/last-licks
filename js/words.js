// Every word on the page that changes while it runs.
import { wrong } from './rules.js';
const n = (v) => v.toLocaleString('ko');
const kind = (p) => !p.breaks ? '직구' : p.y < 0 ? '커브' : '슬라이더';
const timing = (off, exact) => Math.abs(off) < .013 ? exact : `${Math.abs(off) < .032 ? '아주 조금' : Math.abs(off) < .056 ? '조금' : '많이'} ${off < 0 ? '빨랐어요' : '늦었어요'}`;
export const W = {
  me: '나', runs: '점', row: '명 연속', league: { KBO: '한국', MLB: '북미' },
  hits: { HR: '홈런!', '3B': '3루타!', '2B': '2루타!', '1B': '안타!' }, HRagainst: '홈런…', hit: (h) => h.replace('!', ''),
  out: '아웃!', dp: '병살!', k: '삼진!', strike: '스트라이크', miss: '헛스윙', foul: '파울', scored: (r) => `${r}점!`, lost: (r) => `${r}점 내줬어요`, count: (outs, strikes) => `${outs}아웃 ${strikes}스트라이크`,
  gauge: ['직구', '변화구', '실투'], slipped: { early: '실투! 너무 일찍 뗐어요', between: '실투! 어중간하게 뗐어요', late: '실투! 너무 오래 눌렀어요' },
  /** What the pitch was and what the swing did wrong. theirs: the other team swung. */
  why(pitch, swing, theirs) {
    const said = (s) => `${kind(pitch)}! ${s}`; if (!swing) return said(theirs ? '꼼짝 못 했어요' : '지켜봤어요');
    const w = wrong(swing, pitch); if (!w.x && !w.y) return said(theirs ? '타자가 ' + timing(swing.off, pitch.x && !swing.x ? '맞히기만 했어요' : '딱 맞혔어요') : timing(swing.off, pitch.x && !swing.x ? '가운데라 힘은 덜 실렸어요' : '딱 맞았어요'));
    return said(theirs ? '타자가 다른 칸을 휘둘렀어요' : w.x && w.y ? '공은 정반대 칸이었어요' : w.y ? pitch.y > 0 ? '공은 위 칸이었어요' : '공은 아래 칸이었어요' : pitch.x > 0 ? '공은 오른쪽 칸이었어요' : '공은 왼쪽 칸이었어요');
  },
  // the first few times
  aim: '칠해진 칸을 피해 꾹 누르세요', blind: '던질 칸을 꾹 누르세요', hold: '초록에서 떼세요', read: '칠해진 칸은 타자가 노리는 곳!', hides: '타자가 노리는 곳을 숨겼어요', where: '존 밖을 눌러도 돼요. 화면이 네 칸!', keys: '화살표와 스페이스로도 돼요',
  look: '공이 홈에 닿을 때 누르세요', bats: '공이 오는 칸을 딱 맞춰 누르세요', cell: '칠해진 칸이 내 방망이예요', ring: '고리는 공이 가는 칸이에요', middle: '가운데는 다 닿지만 홈런이 없어요', breaks: '변화구는 오다가 칸을 바꿔요',
  quit: '그만하기', sure: '한 번 더 누르면 끝',
  first: (t) => ['내 수비', `${t}전. 아웃 세 개를 잡으세요`], mine: (need) => ['내 공격', need > 1 ? `${need}점 내면 이겨요` : '한 점이면 이겨요'], extra: ['승부치기', '무사 2루, 막아 내세요'],
  bat: ['타자 도전', '3아웃 전에 14점!'], pitch: ['투수 도전', '한 명도 내보내지 마세요'],
  win: '이겼다!', lose: '졌어요', next: (t) => `다음 상대 ${t}`, again: '다시', start: (t) => `${t}전 시작`, all: '전부 이겼어요!', beaten: (k, all) => `${k}/${all}`,
  score: (r) => `${r}점`, batBest: (b) => b ? `최고 ${b}점` : '14점을 내라', pitchBest: (b) => b ? `최고 ${b}명 연속` : '27명을 연속으로',
  batSaid(r, more, all) {
    if (!r) return '실제 이닝도 100번 중 72번은 0점이에요.'; if (r > 13) return `실제 이닝 ${n(all)}번을 세어 봤지만 없던 점수예요.`; if (r === 13) return `실제 이닝 ${n(all)}번 중 딱 한 번 나온 점수예요. 한 점만 더!`;
    return more / all >= .01 ? `${r}점 이상은 실제 이닝 100번 중 ${Math.round(100 * more / all)}번뿐이에요.` : `${r}점 이상은 실제 이닝 ${n(all)}번 중 ${n(more)}번뿐이에요.`;
  },
  pitchTitle: (r) => r === 27 ? '퍼펙트!' : `${r}명 연속 아웃`,
  pitchSaid(r, more, all) {
    if (r === 27) return `실제로는 ${n(all)}번 중 ${more}번뿐이었어요.`; if (!r) return '실제 경기도 셋 중 하나는 첫 타자부터 내보내요.';
    return more / all >= .01 ? `실제 경기에서 처음 ${r}명을 모두 잡은 건 100번 중 ${Math.round(100 * more / all)}번이에요.` : `실제 경기에서 처음 ${r}명을 모두 잡은 건 ${n(all)}번 중 ${n(more)}번뿐이에요.`;
  },
  record: '내 최고 기록!', won: '이겼어요', power: (k) => `힘 ${k}/5`, beatenSo: (l, k, all) => `${l} ${all}팀 중 ${k}팀을 이겼어요`,
  tip: ['타자가 위 칸을 노리면 그 아래로 떨어지는 커브가 좋아요', '슬라이더는 옆 칸으로 오는 척하다 위 칸에 꽂혀요', '같은 공을 되풀이하면 상대가 읽어요', '포수(2)가 앉은 쪽으로 공이 와요. 높낮이는 공을 보세요', '타자가 노리는 칸의 정반대가 가장 멀어요. 하지만 늘 그러면 숨겨요'],
  soundOn: '소리 켜짐', soundOff: '소리 꺼짐',
};
