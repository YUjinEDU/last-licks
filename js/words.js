// Every word on the page, in both languages. Which one is shown: lang.js
import { HOMER, wrong } from './rules.js';
const n = (v) => v.toLocaleString('ko'), late = (off) => Math.abs(off) < .032 ? 0 : Math.abs(off) < .056 ? 1 : 2, s = (v, one) => `${v} ${one}${v === 1 ? '' : 's'}`, name = { fast: '직구', slider: '슬라이더', change: '체인지업', curve: '커브', fork: '포크볼' };
const called = { fast: 'Fastball', slider: 'Slider', change: 'Changeup', curve: 'Curve', fork: 'Splitter' };

const ko = {
  self: '한국어', title: '야구 도장깨기', how: '딱 한 이닝. 아홉 칸에 골라 던지고, 배트를 공에 맞춰 칩니다.', bats: '타자 도전', pitches: '투수 도전', choose: '팀 고르기',
  sister: '경기 없는 날 볼거리 세 가지: 야구 없는 날',
  about: '팀 전력은 2026년 기록에서, 도전에서 견주는 숫자는 1981년부터 2012년 사이 여섯 해의 북미 정규시즌 경기 13,214개에서 왔어요. 경기는 여러분이 만드는 것이고, 구단과는 관계가 없어요.',
  me: '나', runs: () => '점', row: () => '명 연속', league: { KBO: '한국', MLB: '북미' }, left: '투수 체력', strength: (v) => `투수 체력 ${v}%`,
  hits: { HR: '홈런!', '3B': '3루타!', '2B': '2루타!', '1B': '안타!' }, HRagainst: '홈런…', hit: (h) => h.replace('!', ''),
  out: '아웃!', dp: '병살!', k: '삼진!', strike: '스트라이크', miss: '헛스윙', foul: '파울', ball: '볼', walk: '볼넷!', scored: (r) => `${r}점!`, lost: (r) => `${r}점 내줬어요`, count: (balls, strikes, outs) => `${balls}볼 ${strikes}스트라이크 ${outs}아웃`,
  kinds: name, hangs: '실투', slipped: '실투! 너무 오래 눌렀어요',
  /** What the pitch was and what the swing did wrong. theirs: the other team swung. hit: it fell in all the same. */
  why(pitch, swing, theirs, hit) {
    const said = (t) => `${name[pitch.kind]}! ${t}`, w = swing && wrong(swing, pitch), timing = (exact) => Math.abs(swing.off) <= HOMER ? exact : `스윙이 ${['아주 조금', '조금', '많이'][late(swing.off)]} ${swing.off < 0 ? '빨랐어요' : '늦었어요'}`;
    if (theirs && hit) return said(!pitch.ball && !w.x && !w.y && Math.abs(swing.off) <= HOMER ? '타자가 딱 맞혔어요' : '그래도 맞혔어요');
    if (pitch.ball) return said(theirs ? swing ? '타자가 볼에 속았어요' : pitch.missed ? '초록을 벗어나서 빠졌어요' : '타자가 참았어요' : swing ? pitch.missed ? '존을 벗어난 볼이었어요' : '떨어지는 볼이었어요' : '잘 참았어요');
    if (!swing) return said(theirs ? '꼼짝 못 했어요' : '지켜봤어요');
    if (!w.x && !w.y) return said(theirs ? '타자 ' + timing('타이밍은 맞았어요') : timing('딱 맞았어요'));
    return said(theirs ? '타자가 엉뚱한 데 휘둘렀어요' : w.y ? `공이 배트보다 ${w.y > 0 ? '위' : '아래'}였어요` : w.x > 0 ? '공이 배트 끝 쪽이었어요' : '공이 손잡이 쪽이었어요');
  },
  // the first few times
  aim: '칠해진 곳을 피해 던질 칸을 꾹 누르세요', blind: '던질 칸을 꾹 누르세요', hold: '초록에서 떼세요', yellow: '노랑에서 떼면 볼이에요', tap: '꾹 누르고 있다가 초록에서 떼세요', read: '칠해진 띠는 타자가 휘두를 길! 거기만 피하세요', hides: '타자가 노리는 곳을 숨겼어요', where: '존 밖을 눌러도 돼요. 누른 채 밀면 칸이 바뀌어요', keys: '화살표와 스페이스로도 돼요', others: '위, 가운데, 아래 칸은 던지는 공이 달라요', drops: '포크볼은 존 아래로 떨어지는 볼이에요', tired: '내 투수가 지쳐서 초록이 좁아졌어요',
  drag: '누른 채 밀어 배트를 맞추고, 공이 올 때 떼세요', point: '배트를 공에 맞추고, 공이 올 때 누르세요', look: '공이 홈에 닿을 때 누르세요', letGo: '공이 홈에 닿을 때 손을 떼세요', path: '고리가 배트에 닿으면 맞아요. 진한 곳이 제일 세요', ring: '고리는 공이 가는 곳이에요', breaks: '변화구는 오다가 크게 꺾여요', outside: '노란 고리는 볼! 참으세요. 볼 넷이면 1루!', keep: '노란 고리는 볼! 떼지 말고 참으세요. 볼 넷이면 1루!', tires: '상대 투수가 지쳤어요. 볼이 늘어요',
  paused: '잠깐 멈춤', quit: '그만하기', sure: '한 번 더 누르면 끝',
  first: (t) => ['내 수비', `${t}전. 아웃 세 개를 잡으세요`], mine: (need) => ['내 공격', need > 1 ? `${need}점 내면 이겨요` : '한 점이면 이겨요'], extra: ['승부치기', '무사 2루, 막아 내세요'],
  bat: ['타자 도전', '3아웃 전에 14점!'], pitch: ['투수 도전', '한 명도 내보내지 마세요'],
  win: '이겼다!', lose: '졌어요', called: '10점 이상 벌어져 콜드게임!', next: (t) => `다음 상대 ${t}`, again: '다시', start: (t) => `${t}전 시작`, all: '전부 이겼어요!', beaten: (k, all) => `${k}/${all}`,
  score: (r) => `${r}점`, batBest: (b) => b ? `최고 ${b}점` : '14점 내기', pitchBest: (b) => b ? `최고 ${b}명 연속` : '27명을 연속으로',
  batSaid(r, more, all) {
    if (!r) return '실제 이닝도 100번 중 72번은 0점이에요.'; if (r > 13) return `실제 이닝 ${n(all)}번을 세어 봤지만 없던 점수예요.`; if (r === 13) return `실제 이닝 ${n(all)}번 중 딱 한 번 나온 점수예요. 한 점만 더!`;
    return more / all >= .01 ? `${r}점 이상은 실제 이닝 100번 중 ${Math.round(100 * more / all)}번뿐이에요.` : `${r}점 이상은 실제 이닝 ${n(all)}번 중 ${n(more)}번뿐이에요.`;
  },
  pitchTitle: (r) => r === 27 ? '퍼펙트!' : `${r}명 연속 아웃`,
  pitchSaid(r, more, all) {
    if (r === 27) return `실제로는 ${n(all)}번 중 ${more}번뿐이었어요.`; if (!r) return '실제 경기도 셋 중 하나는 첫 타자부터 내보내요.';
    return more / all >= .01 ? `실제 경기에서 처음 ${r}명을 모두 잡은 건 100번 중 ${Math.round(100 * more / all)}번이에요.` : `실제 경기에서 처음 ${r}명을 모두 잡은 건 ${n(all)}번 중 ${n(more)}번뿐이에요.`;
  },
  record: '내 최고 기록!', won: '이겼어요', power: (k) => `전력 ${k}/5`, beatenSo: (l, k, all) => `${l} ${all}팀 중 ${k}팀을 이겼어요`,
  tip: ['타자가 위를 노리면 그 아래로 뚝 떨어지는 커브가 좋아요', '슬라이더는 반대쪽으로 오는 척하다 옆으로 꺾여요', '직구를 기다리는 타자에게는 느린 체인지업', '투 스트라이크면 떨어지는 포크볼에 잘 속아요', '같은 공을 되풀이하면 상대가 읽어요', '변화구를 많이 던지면 내 투수가 빨리 지쳐요', '포수(2)가 앉은 쪽으로 공이 와요. 높낮이는 공을 보세요', '존을 벗어나는 공은 참으세요. 상대 투수도 지쳐요', '타자가 노리는 데서 가장 먼 칸이 안전해요. 하지만 늘 그러면 숨겨요', '몸 쪽 공은 배트를 당겨야 진한 곳에 맞아요'],
  soundOn: '소리 켜짐', soundOff: '소리 꺼짐',
};

const en = {
  self: 'English', title: 'Last Licks', how: 'Just one inning. Pitch to nine spots, then put your bat on the ball.', bats: 'Batting challenge', pitches: 'Pitching challenge', choose: 'Choose a team',
  sister: 'No game today? See Rain Delay',
  about: 'Team ratings come from 2026 records. The numbers in the challenges come from 13,214 North American regular-season games in six seasons between 1981 and 2012. Not affiliated with any team or league.',
  me: 'You', runs: (r) => r === 1 ? 'run' : 'runs', row: () => 'in a row', league: { KBO: 'Korea', MLB: 'US & Canada' }, left: 'Pitcher’s arm', strength: (v) => `Pitcher’s arm: ${v}% left`,
  hits: { HR: 'Home run!', '3B': 'Triple!', '2B': 'Double!', '1B': 'Single!' }, HRagainst: 'Home run…', hit: (h) => h.replace('!', ''),
  out: 'Out!', dp: 'Double play!', k: 'Strikeout!', strike: 'Strike', miss: 'Whiff!', foul: 'Foul', ball: 'Ball', walk: 'Walk!', scored: (r) => `${s(r, 'run')}!`, lost: (r) => `${s(r, 'run')} scored`, count: (balls, strikes, outs) => `${s(balls, 'ball')}, ${s(strikes, 'strike')}, ${s(outs, 'out')}`,
  kinds: called, hangs: 'Hanger', slipped: 'It hung in the middle! You held too long',
  why(pitch, swing, theirs, hit) {
    const said = (t) => `${called[pitch.kind]}! ${t}`, w = swing && wrong(swing, pitch), timing = (exact, who) => Math.abs(swing.off) <= HOMER ? exact : `${who}${['a hair', 'a bit', 'way too'][late(swing.off)]} ${swing.off < 0 ? 'early' : 'late'}`;
    if (theirs && hit) return said(!pitch.ball && !w.x && !w.y && Math.abs(swing.off) <= HOMER ? 'Right on the barrel' : 'The batter got enough of it');
    if (pitch.ball) return said(theirs ? swing ? 'Chased outside the zone' : pitch.missed ? 'You missed the green' : 'The batter let it go' : swing ? pitch.missed ? 'It was outside the zone' : 'It dropped out of the zone' : 'Good eye');
    if (!swing) return said(theirs ? 'The batter froze' : 'You took a strike');
    if (!w.x && !w.y) return said(theirs ? timing('The batter was on time', 'The batter was ') : timing('Right on it', 'You were '));
    return said(theirs ? 'The batter swung at the wrong spot' : w.y ? `The ball was ${w.y > 0 ? 'above' : 'below'} your bat` : w.x > 0 ? 'Out at the end of your bat' : 'In on your hands');
  },
  aim: 'Hold a spot away from the paint', blind: 'Hold any spot', hold: 'Let go in the green', yellow: 'Yellow is a ball', tap: 'Hold it down, let go in the green', read: 'The painted band is where the bat will go. Throw it past that', hides: 'No telling where this batter is looking', where: 'Press anywhere, then slide to change the spot', keys: 'Arrow keys and space work, too', others: 'High, middle and low spots have different pitches', drops: 'A splitter drops out of the zone', tired: 'Your pitcher is tired: less green',
  drag: 'Hold and drag the bat to the ball, let go as it arrives', point: 'Bring the bat to the ball, press as it arrives', look: 'Press when the ball reaches the plate', letGo: 'Let go when the ball reaches the plate', path: 'If the ring touches your bat, you hit it. Best on the dark part', ring: 'The ring is where the ball goes', breaks: 'Some pitches break hard on the way', outside: 'A yellow ring is a ball. Do not swing. Four and you walk!', keep: 'A yellow ring is a ball. Keep holding. Four and you walk!', tires: 'Their pitcher is tired: more balls',
  paused: 'Paused', quit: 'Quit', sure: 'Press again to quit',
  first: (t) => ['You pitch', `Against ${t}. Get three outs`], mine: (need) => ['You bat', need > 1 ? `${need} runs win it` : 'One run wins it'], extra: ['Extra innings', 'Runner on second, nobody out. Hold them'],
  bat: ['Batting challenge', '14 runs before three outs!'], pitch: ['Pitching challenge', 'Let nobody on base'],
  win: 'You win!', lose: 'You lose', called: 'Mercy rule: down ten or more', next: (t) => `Next: ${t}`, again: 'Again', start: (t) => `Play ${t}`, all: 'You beat them all!', beaten: (k, all) => `${k}/${all}`,
  score: (r) => s(r, 'run'), batBest: (b) => b ? `Best: ${s(b, 'run')}` : 'Score 14 runs', pitchBest: (b) => b ? `Best: ${b} in a row` : 'Get 27 in a row',
  batSaid(r, more, all) {
    if (!r) return 'In real games, 72 of 100 innings end without a run, too.'; if (r > 13) return `We counted ${n(all)} real innings. None had that many.`; if (r === 13) return `Only one of ${n(all)} real innings had that many. One more run!`;
    return `Only ${more / all >= .01 ? `${Math.round(100 * more / all)} in 100` : `${n(more)} in ${n(all)}`} real innings had ${r} or more runs.`;
  },
  pitchTitle: (r) => r === 27 ? 'Perfect!' : `${r} in a row`,
  pitchSaid(r, more, all) {
    if (r === 27) return `In real games: only ${more} times in ${n(all)}.`; if (!r) return 'In one real game out of three, the first batter gets on, too.';
    return `The first ${r === 1 ? 'batter was' : `${r} batters were all`} out in ${more / all >= .01 ? `${Math.round(100 * more / all)} of 100` : `only ${n(more)} of ${n(all)}`} real games.`;
  },
  record: 'Your best so far!', won: 'beaten', power: (k) => `Strength ${k} of 5`, beatenSo: (l, k, all) => `${l}: ${k} of ${all} teams beaten`,
  tip: ['The batter waits high? Drop a curve right below', 'A slider heads for the wrong side, then breaks across', 'Batters who wait for a fastball hate a slow changeup', 'With two strikes, many chase a splitter', 'Throw the same pitch again and again, and they read you', 'Breaking balls tire your pitcher faster', 'The catcher (2) sits on the side where the ball will go. Watch the ball for high or low', 'Let balls go by. It tires their pitcher, too', 'The spot furthest from the bat is the safest. Go there every time and they start to hide', 'Inside pitch? Pull the bat in, so that the dark part meets it'],
  soundOn: 'Sound on', soundOff: 'Sound off',
};
export const words = { ko, en };
