# 야구 도장깨기 (Last Licks)

칸을 골라 던지고, 칸을 골라 치는 한 이닝짜리 야구. 한국 10개 팀과 북미 30개 팀을 하나씩 이겨 보세요. 설치도 가입도 없습니다.

**[지금 하기](https://yujinedu.github.io/last-licks/)**

[![투수가 던질 칸을 고르고 게이지를 보는 장면](media/last-licks.png)](https://yujinedu.github.io/last-licks/)

One inning of baseball in the browser: pick a cell and pitch, pick a cell and swing, and beat 40 teams one by one. No build, no dependencies. An English version is on its way.

- **팀 대결**: 먼저 한 이닝을 막고, 그다음 한 이닝을 칩니다. 비기면 주자를 2루에 두고 한 번 더 합니다.
- **타자 도전**: 스리아웃 전에 몇 점? 우리가 센 북미 정규시즌 236,770이닝에서 가장 많이 난 점수가 13점이에요.
- **투수 도전**: 첫 타자부터 몇 명을 연속으로 잡나요? 27명이면 퍼펙트. 실제로는 26,428번 중 9번이었어요.

## 하는 법

스트라이크존은 네 칸입니다. 칠해진 칸은 방망이가 가는 곳, 고리는 공이 가는 곳이에요. 화면 전체가 네 칸으로 나뉘어 있어서 존을 정확히 누르지 않아도 됩니다.

- **던지기**: 던질 칸을 누르고 있으면 게이지가 찹니다. 앞쪽 초록에서 떼면 직구, 뒤쪽 초록에서 떼면 변화구, 초록을 벗어나면 한가운데로 몰리는 실투예요.
  - 변화구는 느리고, 오다가 칸을 바꿉니다. 아래 칸은 위에서 떨어지는 커브, 위 칸은 옆에서 들어오는 슬라이더.
  - 타자가 노리는 칸이 칠해져 보입니다. 강한 팀 타자는 자주 숨기고, 되풀이하는 버릇도 읽어요. 늘 정반대 칸만 던져도 숨기기 시작합니다.
- **치기**: 공이 오는 칸을, 공이 홈에 닿을 때 누릅니다. 방망이는 미리 옮겨 둘 수 있어요. 가운데에 두면 어느 칸이든 닿지만 홈런은 안 나옵니다.
  - 포수(2)가 앉은 쪽으로 공이 옵니다. 높낮이는 공을 보세요.
- **키보드**: 화살표로 칸을 고르고 스페이스바로 던지고 칩니다. `0`은 방망이를 가운데로.

## 돌려 보기

설치할 것이 없습니다. 폴더에서 `npm start`를 치고 http://localhost:8000 을 여세요(파이썬이 필요합니다). 검사는 `npm test`, 난이도 계산은 `node tools/balance.mjs`.

| 파일 | 하는 일 |
|---|---|
| `js/rules.js` | 스윙 하나가 무엇이 되는지. 여기에는 운이 없습니다 |
| `js/bot.js` | 상대 팀이 무엇을 노리고 어디를 휘두르고 어떤 공을 던지는지, 그리고 내 게이지가 어떤 공이 되는지 |
| `js/match.js` | 세 가지 게임의 점수, 공수 교대, 끝 |
| `js/direct.js`, `scene.js`, `pen.js`, `field.js`, `play.js` | 기록 한 줄을 움직임으로 그리기. [야구 없는 날](https://github.com/YUjinEDU/rain-delay)의 "숫자들의 수비"에서 왔습니다 |
| `js/main.js`, `view.js`, `sound.js`, `words.js` | 화면, 소리, 글 |

## 팀

팀마다 정확도, 장타력, 투수, 수비가 1에서 5까지입니다. 2026년 정규시즌 기록으로 정했고, 출처와 셈법은 [SOURCES.md](SOURCES.md)에 있습니다. 구단이나 리그와 관계없는 프로젝트라 팀은 지역과 색으로만 부르고, 선수 이름과 로고는 쓰지 않습니다.

The information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at "www.retrosheet.org".

코드는 [MIT](LICENSE), 글꼴은 SIL OFL ([National Park](fonts/NationalPark-OFL.txt), [Jua](fonts/Jua-OFL.txt)).
