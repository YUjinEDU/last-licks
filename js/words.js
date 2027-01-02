// Every word on the page, in both languages. Which one is shown: lang.js
import { HOMER, wrong } from './rules.js';
const n = (v) => v.toLocaleString('ko'), late = (off) => Math.abs(off) < .032 ? 0 : Math.abs(off) < .056 ? 1 : 2, s = (v, one) => `${v} ${one}${v === 1 ? '' : 's'}`, name = { fast: '직구', twoSeam: '투심', cutter: '커터', slider: '슬라이더', change: '체인지업', curve: '커브', fork: '포크볼', knuckle: '너클볼' };
const called = { fast: 'Fastball', twoSeam: '2-Seam', cutter: 'Cutter', slider: 'Slider', change: 'Changeup', curve: 'Curve', fork: 'Splitter', knuckle: 'Knuckle' };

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
  points: (p) => `${n(p)}P`, earned: (p) => `+${n(p)}P`,
  statsBtn: '기록', rankBtn: '순위', loginBtn: '로그인', guest: '게스트', close: '닫기',
  statsTitle: '내 기록', statGames: '경기', statWinLoss: '승 / 패', statAvg: '타율', statHR: '홈런', statK: '삼진', statBB: '볼넷', statPoints: '포인트',
  rankTitle: '순위표', week: '이번 주', allTime: '전체', rankEmpty: '아직 등록된 기록이 없어요', rankOffline: '서버에 연결되면 순위표를 볼 수 있어요', rankSaved: '순위에 등록됐어요!', rankNeedLogin: '로그인하면 순위에 올라가요',
  accountTitle: '계정', nicknameLabel: '별명 (2~16자)', saveBtn: '저장', signInGoogle: '구글로 로그인', signInDev: '로컬 로그인', signOutBtn: '로그아웃', deleteBtn: '계정 지우기', deleteConfirm: '정말 계정과 순위 기록을 지울까요?', nickError: '별명은 2~16자, 금지어 없이 적어 주세요', nativeAuthMissing: '안드로이드 앱 로그인 플러그인 설정이 필요해요',
  pitchesShort: (c) => `${c}구`,
  skillsBtn: '스킬', pvpBtn: '온라인 대전',
  skillsTitle: '스킬 & 꾸미기', batSkills: '타자 스킬 (1개 장착)', pitchSkills: '투수 스킬 (1개 장착)', cosmeticsTitle: '배트 색 꾸미기',
  equipped: '장착 중', equip: '장착', unlock: (c) => `${n(c)}P 열기`, fairNote: '경쟁전에서는 모든 스킬이 공평하게 열려요',
  skillName: { hawk: '매의 눈', longbat: '긴 방망이', clutch: '클러치 히터', speed: '쾌속 주루', steel: '강심장', magic: '마구', fireball: '파이어볼', reliever: '구원 등판' },
  skillDesc: { hawk: '공 가는 곳이 일찍 보여요', longbat: '배트 궤적이 굵어져요', clutch: '주자·2아웃 찬스에서 장타 폭발', speed: '땅볼은 내야안타, 안타는 +1루 진루!', steel: '초록 게이지가 넓어지고 체력 20% 회복', magic: '더 날카롭게 꺾이는 마구', fireball: '165km 불꽃 광속 직구!', reliever: '투수 체력을 100% 즉시 회복!' },
  cosmeticName: { default: '기본', gold: '골드', emerald: '에메랄드', royal: '로열 퍼플', sakura: '체리' },
  skillReady: (name) => `${name} 사용`, skillArmed: (name) => `${name} 발동!`, skillUsed: '사용 완료',
  camPitcher: '투수 시점', camCatcher: '포수 시점', pitchAuto: '자동',
  missionsTitle: '일일 미션', claimBtn: '받기', claimed: '완료',
  missionText: { play2: '경기 2판 플레이', hit5: '안타 5개 치기', k3: '삼진 3개 잡기' },
  titlesTitle: '칭호', titleName: { rookie: '루키', slugger: '홈런왕', drk: '닥터K', breaker: '도장깨기', ranker: '랭커' },
  historyTitle: '최근 대전 기록', historyEmpty: '아직 온라인 대전 기록이 없어요', privacy: '개인정보 처리방침',
  hrDist: (m) => `${m}m 홈런!`,
  shareBtn: '결과 공유', copied: '복사됐어요!', copyInvite: '초대 링크 복사', inviteCopied: '초대 링크가 복사됐어요!', inviteNeedLogin: '로그인하면 바로 방에 참가해요',
  dailyBat: '오늘의 타자 도전', dailyPitch: '오늘의 투수 도전', dailyTag: '오늘의 경기', today: '오늘',
  stadiumTitle: '구장 시간대', stadiumName: { day: '주간 경기', night: '야간 경기' },
  emotes: { nice: '나이스!', wow: '헉!', fire: '불타오른다', gg: 'GG' },
  pvpTitle: '실시간 1:1 대전', rankedBtn: '경쟁전 매칭', rankedDesc: '3이닝 · 공정 스킬 · ELO 티어',
  friendlyTitle: '방 코드 친선전', createRoom: '방 만들기', joinRoom: '방 들어가기', roomCodePh: '6자리 코드', roomWaiting: (code) => `방 코드 ${code} · 상대를 기다리는 중…`, cancelWait: '취소',
  queueWaiting: '비슷한 실력의 상대를 찾는 중…', pvpNeedLogin: '경쟁전은 로그인 후 참가할 수 있어요', pvpRoomErr: '방을 찾을 수 없어요',
  pvpWaitPitch: '상대 투구 대기 중…', pvpWaitSwing: '상대 타격 대기 중…', pvpYourPitch: '내 투구 차례', pvpYourBat: '내 타격 차례',
  pvpForfeit: '상대가 나가서 기권승!', pvpOppDC: '상대 연결 끊김… 재접속 대기 중',
  pvpReconnecting: '연결 끊김… 재접속 중', pvpEnding: '경기 결과 집계 중…', pvpAlreadyInMatch: '이미 진행 중인 경기가 있어요',
  pvpSwitch: (inn, top, myBat) => [`${inn}회${top ? '초' : '말'}`, myBat ? '공격 차례!' : '수비 차례!'],
  pvpTabMatch: '대전 · 방', pvpTabOnline: (n) => `접속 중 (${n})`,
  onlineEmpty: '현재 접속 중인 다른 유저가 없어요',
  onlineStatus: { lobby: '대기 중', room: '방 대기', queue: '매칭 중', prep: '준비실', playing: '경기 중', offline: '오프라인' },
  profileBtn: '프로필', challengeBtn: '대결 신청', backBtn: '돌아가기',
  profileTitle: '선수 프로필', profileBeaten: '도장깨기', profileLoadout: '장착 스킬',
  challengeSent: (name) => `${name} 님에게 대결 신청을 보냈어요…`,
  challengeIncoming: (name) => `${name} 님의 대결 신청!`,
  challengeAccept: '수락', challengeDecline: '거절',
  challengeDeclined: (name) => `${name || '상대'} 님이 대결을 거절했거나 응답이 없어요`,
  challengeBusy: '상대가 현재 다른 경기나 매칭 중이에요',
  challengeOffline: '상대가 오프라인 상태예요',
  prepTitleFriendly: '경기 준비실', prepTitleRanked: '경쟁전 준비실',
  prepAutoNote: (sec) => `경쟁전 공정 룰 · ${sec}초 후 자동 시작`,
  prepHostNote: '방장이 경기 룰과 선공을 정할 수 있어요',
  prepGuestNote: '방장이 룰을 설정 중이에요. 확인 후 준비를 눌러주세요',
  prepHostTag: '방장', prepReadyOn: '준비 완료 ✓', prepReadyOff: '대기 중',
  prepReadyBtn: '준비 완료', prepUnreadyBtn: '준비 취소', prepLeaveBtn: '나가기',
  prepCancelled: '상대가 준비실에서 나갔어요',
  ruleInnings: '이닝 수', ruleInningVal: (n) => `${n}이닝`,
  ruleFirstBat: '선공 정하기', ruleFirstRandom: '랜덤', ruleFirstHost: '방장 선공', ruleFirstGuest: '상대 선공',
  ruleSkills: '스킬 사용', ruleOn: '사용', ruleOff: '미사용',
  ruleMercy: '콜드게임', ruleMercyVal: (n) => (n ? `${n}점차` : '없음'),
  rulePitchSec: '투구 제한', ruleSecVal: (n) => `${n}초`,
  prepBatFirst: '선공 (초공격)', prepPitchFirst: '후공 (말공격)', prepBatRandom: '선공 랜덤',
  rankedTab: '경쟁전', seasonLabel: '시즌',
  tierName: { bronze: '브론즈', silver: '실버', gold: '골드', platinum: '플래티넘', diamond: '다이아', master: '마스터' },
  mmrChange: (d, mmr) => `${d >= 0 ? '+' : ''}${d} MMR (${mmr})`,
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
  points: (p) => `${p.toLocaleString('en')}P`, earned: (p) => `+${p.toLocaleString('en')}P`,
  statsBtn: 'Stats', rankBtn: 'Ranks', loginBtn: 'Sign in', guest: 'Guest', close: 'Close',
  statsTitle: 'My stats', statGames: 'Games', statWinLoss: 'W / L', statAvg: 'AVG', statHR: 'HR', statK: 'K', statBB: 'BB', statPoints: 'Points',
  rankTitle: 'Leaderboard', week: 'This week', allTime: 'All time', rankEmpty: 'No verified scores yet', rankOffline: 'Connect to the server to view rankings', rankSaved: 'Score verified on leaderboard!', rankNeedLogin: 'Sign in to submit to leaderboard',
  accountTitle: 'Account', nicknameLabel: 'Nickname (2-16 chars)', saveBtn: 'Save', signInGoogle: 'Sign in with Google', signInDev: 'Local sign in', signOutBtn: 'Sign out', deleteBtn: 'Delete account', deleteConfirm: 'Delete your account and rankings?', nickError: 'Use 2-16 valid characters for your nickname', nativeAuthMissing: 'Native Android sign-in plugin is not configured',
  pitchesShort: (c) => `${c}p`,
  skillsBtn: 'Skills', pvpBtn: 'Online PvP',
  skillsTitle: 'Skills & Style', batSkills: 'Batter skill (equip 1)', pitchSkills: 'Pitcher skill (equip 1)', cosmeticsTitle: 'Bat colors',
  equipped: 'Equipped', equip: 'Equip', unlock: (c) => `Unlock ${c}P`, fairNote: 'All skills are unlocked fairly in Ranked PvP',
  skillName: { hawk: 'Hawk Eye', longbat: 'Big Barrel', clutch: 'Clutch Hitter', speed: 'Speedster', steel: 'Ice Veins', magic: 'Trick Pitch', fireball: 'Fireball', reliever: 'Reliever' },
  skillDesc: { hawk: 'See the pitch spot earlier', longbat: 'Wider bat path and sweet spot', clutch: 'Massive power boost with runners or 2 outs', speed: 'Beat grounders & take +1 base on hits', steel: 'Wider green gauge, +20% stamina heal', magic: 'Sharper late-breaking pitch', fireball: '165 km/h blazing fastball!', reliever: 'Restore pitcher stamina to 100%!' },
  cosmeticName: { default: 'Classic', gold: 'Gold', emerald: 'Emerald', royal: 'Royal', sakura: 'Sakura' },
  skillReady: (name) => `Use ${name}`, skillArmed: (name) => `${name} ON!`, skillUsed: 'Used',
  camPitcher: 'Pitcher View', camCatcher: 'Catcher View', pitchAuto: 'Auto',
  missionsTitle: 'Daily Missions', claimBtn: 'Claim', claimed: 'Done',
  missionText: { play2: 'Play 2 games', hit5: 'Get 5 hits', k3: 'Record 3 strikeouts' },
  titlesTitle: 'Titles', titleName: { rookie: 'Rookie', slugger: 'Slugger', drk: 'Doctor K', breaker: 'Champion', ranker: 'Ranked Star' },
  historyTitle: 'Recent PvP Matches', historyEmpty: 'No PvP matches played yet', privacy: 'Privacy Policy',
  hrDist: (m) => `${m}m HOME RUN!`,
  shareBtn: 'Share result', copied: 'Copied!', copyInvite: 'Copy invite link', inviteCopied: 'Invite link copied!', inviteNeedLogin: 'Sign in to join the room',
  dailyBat: 'Daily Batting', dailyPitch: 'Daily Pitching', dailyTag: 'Daily Seed', today: 'Today',
  stadiumTitle: 'Ballpark Time', stadiumName: { day: 'Day Game', night: 'Night Game' },
  emotes: { nice: 'Nice!', wow: 'Whoa!', fire: 'On Fire', gg: 'GG' },
  pvpTitle: 'Live 1v1 PvP', rankedBtn: 'Ranked Match', rankedDesc: '3 innings · Fair skills · ELO Tiers',
  friendlyTitle: 'Friend Room', createRoom: 'Create Room', joinRoom: 'Join Room', roomCodePh: '6-char code', roomWaiting: (code) => `Room ${code} · Waiting for opponent…`, cancelWait: 'Cancel',
  queueWaiting: 'Finding a fair opponent…', pvpNeedLogin: 'Sign in to join Ranked PvP', pvpRoomErr: 'Room not found',
  pvpWaitPitch: 'Waiting for opponent pitch…', pvpWaitSwing: 'Waiting for opponent swing…', pvpYourPitch: 'Your pitch', pvpYourBat: 'Your turn to bat',
  pvpForfeit: 'Opponent forfeited — You win!', pvpOppDC: 'Opponent disconnected… waiting',
  pvpReconnecting: 'Connection lost… reconnecting', pvpEnding: 'Finalizing match…', pvpAlreadyInMatch: 'You are already in a match',
  pvpSwitch: (inn, top, myBat) => [`${top ? 'Top' : 'Bot'} ${inn}`, myBat ? 'Your turn to bat!' : 'Your turn to pitch!'],
  pvpTabMatch: 'Match & Room', pvpTabOnline: (n) => `Online (${n})`,
  onlineEmpty: 'No other players online right now',
  onlineStatus: { lobby: 'Available', room: 'In Room', queue: 'In Queue', prep: 'In Prep', playing: 'In Match', offline: 'Offline' },
  profileBtn: 'Profile', challengeBtn: 'Challenge', backBtn: 'Back',
  profileTitle: 'Player Profile', profileBeaten: 'Dojo Wins', profileLoadout: 'Equipped Skills',
  challengeSent: (name) => `Challenge sent to ${name}…`,
  challengeIncoming: (name) => `Challenge from ${name}!`,
  challengeAccept: 'Accept', challengeDecline: 'Decline',
  challengeDeclined: (name) => `${name || 'Opponent'} declined or did not respond`,
  challengeBusy: 'That player is currently busy',
  challengeOffline: 'That player is offline',
  prepTitleFriendly: 'Match Prep Room', prepTitleRanked: 'Ranked Prep Room',
  prepAutoNote: (sec) => `Standard Ranked rules · auto-start in ${sec}s`,
  prepHostNote: 'Host can set match rules & batting order',
  prepGuestNote: 'Host sets the rules — click Ready when set',
  prepHostTag: 'Host', prepReadyOn: 'READY ✓', prepReadyOff: 'Waiting',
  prepReadyBtn: 'Ready Up', prepUnreadyBtn: 'Cancel Ready', prepLeaveBtn: 'Leave',
  prepCancelled: 'Opponent left the prep room',
  ruleInnings: 'Innings', ruleInningVal: (n) => `${n} inn`,
  ruleFirstBat: 'First to Bat', ruleFirstRandom: 'Random', ruleFirstHost: 'Host Bats 1st', ruleFirstGuest: 'Guest Bats 1st',
  ruleSkills: 'Skills', ruleOn: 'ON', ruleOff: 'OFF',
  ruleMercy: 'Mercy Rule', ruleMercyVal: (n) => (n ? `${n} runs` : 'OFF'),
  rulePitchSec: 'Pitch Clock', ruleSecVal: (n) => `${n}s`,
  prepBatFirst: 'Bats 1st (Top)', prepPitchFirst: 'Pitches 1st (Bot)', prepBatRandom: 'Random Order',
  rankedTab: 'Ranked', seasonLabel: 'Season',
  tierName: { bronze: 'Bronze', silver: 'Silver', gold: 'Gold', platinum: 'Platinum', diamond: 'Diamond', master: 'Master' },
  mmrChange: (d, mmr) => `${d >= 0 ? '+' : ''}${d} MMR (${mmr})`,
};
export const words = { ko, en };
