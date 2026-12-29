# 런칭 홍보 글 초안 모음 (복사해서 바로 게시)

---

## 1. GeekNews (Show GN — https://news.hada.io/write)

**제목:**
Show GN: 프레임워크 없이 Vanilla JS + Cloud Run으로 만든 실시간 1:1 야구 게임 (야구 도장깨기)

**본문:**
브라우저에서 설치 없이 바로 즐길 수 있는 야구 게임을 만들었습니다.

- 플레이: https://last-licks-kr-26.web.app
- GitHub (MIT): https://github.com/YUjinEDU/last-licks

### 주요 특징
- **프론트엔드 프레임워크·번들러 0개**: 순수 ES 모듈과 HTML5 Canvas만으로 구성했습니다.
- **브라우저와 서버가 같은 물리·규칙 엔진 공유**: `rules.js`, `bot.js`, `pvp.js`, `replay.js`가 DOM 의존성이 전혀 없어, Cloud Run(Node.js) 서버에서 그대로 `import`해 서버 권위 PvP 판정과 싱글 챌린지 결정론적 리플레이 검증(치트 방지)을 수행합니다.
- **8구종 선택 + 구속 파워 시스템 & 투수 시점 카메라**: 직구·투심·커터·슬라이더·커브·체인지업·포크볼·너클볼을 골라 던지고, 오래 누를수록 구속(km/h)과 체력 소모가 올라갑니다.
- **실시간 1:1 PvP (3이닝) & 경쟁전**: WebSocket 기반 ELO/MMR 티어(브론즈~마스터), 원클릭 친구 초대 링크(`?room=`), 공정 스킬 7종(경쟁전 전 스킬 동일 개방).

가볍게 한 판 해보시고 피드백이나 스타 남겨주시면 큰 힘이 됩니다!

---

## 2. Hacker News (Show HN — https://news.ycombinator.com/submit)

**Title:**
Show HN: Last Licks – Real-time 1v1 PvP baseball in zero-framework JS

**Text / First Comment:**
Hi HN! I built **Last Licks**, a browser baseball game with zero frontend frameworks or build steps, backed by a Node.js Cloud Run WebSocket server.

- Play live (no install, offline solo or Google login for PvP): https://last-licks-kr-26.web.app
- Source (MIT): https://github.com/YUjinEDU/last-licks

**What's interesting technically:**
- The entire rules/physics engine (`js/rules.js`, `js/bot.js`, `js/pvp.js`, `js/replay.js`) is pure, DOM-free ES modules imported directly by both the browser and the Node.js server.
- Solo Batting & Pitching Challenges use a server-issued PRNG seed (`Mulberry32`); clients submit only their pitch/swing inputs and the server deterministically replays the game in ~0.3ms to verify leaderboard scores.
- Live 3-inning 1v1 PvP runs over WebSockets on Cloud Run with turn timers, 30s reconnect grace, ELO/MMR tiers, and 1-click friend invite links (`?room=`).
- Pitching supports 8 pitch types (including knuckleball flutter), velocity-vs-stamina hold charging, and a toggleable over-the-shoulder pitcher camera.

Would love feedback on the gameplay feel, netcode, or architecture!

---

## 3. 야구 커뮤니티 (엠팍 / 에펨코리아 / 디시 야갤 등)

**제목:**
설치 없이 브라우저에서 친구랑 실시간 1:1 야구 붙는 게임 만들었습니다 (8구종 · 투수시점 · 경쟁전)

**본문:**
심심할 때 3분 만에 한 판 붙을 수 있는 웹 야구 게임 **야구 도장깨기** 만들어서 오픈했습니다.
광고·현질 전혀 없고, 폰/PC 둘 다 링크만 열면 바로 됩니다!

👉 플레이 링크: https://last-licks-kr-26.web.app

- **투수 시점 지원 + 8구종** (포심·투심·커터·슬라이더·커브·체인지업·포크볼·너클볼)
- 오래 누를수록 구속(km/h) 빨라지고 체력 닳으면 제구 흔들림
- **실시간 1:1 친선전** (방 만들고 초대 링크 카톡으로 보내면 바로 대결)
- **3이닝 경쟁전** (브론즈~마스터 티어, 공정 스킬 7종, 미리보기·슬로모션 없는 순수 실력전)
- **타자 도전 / 투수 도전(27명 퍼펙트)** 주간·전체 랭킹

한 판 해보시고 최고 구속이나 타자/투수 도전 기록 댓글로 자랑해 주세요! (피드백도 환영합니다)
