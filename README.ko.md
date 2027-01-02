# 야구 도장깨기 (Last Licks)

[![CI](https://github.com/YUjinEDU/last-licks/actions/workflows/ci.yml/badge.svg)](https://github.com/YUjinEDU/last-licks/actions/workflows/ci.yml)
[![지금 플레이](https://img.shields.io/badge/지금%20플레이-last--licks--kr--26.web.app-bf241b?style=flat)](https://last-licks-kr-26.web.app)
[![License: MIT](https://img.shields.io/badge/License-MIT-16233f.svg)](LICENSE)

**프레임워크 없이 순수 ES 모듈과 Canvas로 만든 실시간 1:1 야구·경쟁전 웹 게임.** · [English](README.md)

**[지금 바로 플레이](https://last-licks-kr-26.web.app)**: 설치도 광고도 없이 휴대폰(한 손)·마우스·키보드로 바로 즐길 수 있습니다. 싱글플레이는 오프라인에서도 동작하며, 구글 로그인 시 3이닝 실시간 1:1 PvP, 친구 초대 링크 대전, 시즌 경쟁전, 서버 검증 리더보드를 이용할 수 있습니다.

[![투수 시점 8구종 투구와 스킬 컷인 연출](media/gameplay-v2.gif)](https://last-licks-kr-26.web.app)

---

## 스크린샷 & 플레이 미리보기

| 투수 시점 & 8구종 선택 · 구속 파워 | 아케이드 스킬 사선 컷인 연출 |
| :---: | :---: |
| ![본부석 관중석, 전광판, 8구종 선택 바가 있는 투수 시점](media/pitcher-view.png) | ![스킬 발동 시 사선 컷인 배너](media/skill-cutin.png) |

| 공정 스킬 8종 & 배트 색 꾸미기 | 외야 관중석 & 클래식 전광판 |
| :---: | :---: |
| ![8종 스킬 아이콘·썸네일과 배트 꾸미기 패널](media/skills-panel.png) | ![포수 시점 외야 관중석, 페넌트, 전광판](media/stadium-view.png) |

| 메인 로비 & 상단 플로팅 HUD | 포크볼 삼진 & 끝내기 홈런 |
| :---: | :---: |
| ![기록·스킬·순위·온라인 대전 상단 HUD와 메인 메뉴](media/menu-hud.png) | ![포크볼 삼진과 끝내기 홈런 GIF](media/last-licks.ko.gif) |

---

## 주요 기능

- **실시간 1:1 PvP & 3이닝 경쟁전**: 3이닝(연장 무사 2루 승부치기), **브론즈~마스터** 6티어 ELO/MMR 시즌제, 자동 매치메이킹 큐, 원클릭 친구 초대 링크(`?room=XXXXXX`), 턴 타이머 & 30초 재접속 유예.
- **자유 조준 스트라이크 존 & 직구 터널링 8구종**: 9분할 격자는 시각 가이드로만 남기고 보더라인·존 밖 유인구까지 자유롭게 조준합니다. **직구 · 투심 · 커터 · 슬라이더 · 커브 · 체인지업 · 포크볼 · 너클볼**, **좌/우투수 + 오버·스리쿼터·사이드암 팔각도**, 막판 급변화 터널링, 사람과 동일한 `thrownPower()` 기반 봇 투수 AI(볼카운트·시퀀싱)를 지원합니다.
- **물리 기반 타구 모델 & EV/LA 배지**: 발사각/타구속도 대칭 물리 모델, 동적 홈런 비거리, 타석 이전 투구 리캡 점(`1–3`), 사후 구속/구종 표시, 등급별 컬러 타구 배지(`km/h · °`).
- **투수 시점 카메라 & 구장 연출**: 마운드 뒤에서 홈플레이트를 내려다보는 **투수 시점 / 포수 시점** 전환, 계단식 관중석·페넌트 깃발·실시간 전광판, 홈런 4연발 폭죽 + 비거리(`m`), 끝내기 컨페티.
- **공정 아케이드 스킬 8종 & 꾸미기**: 타자(*매의 눈, 긴 방망이, 클러치 히터, 쾌속 주루*) · 투수(*강심장, 마구, 165km 파이어볼, 구원 등판*) 전용 SVG 아이콘·컷인 연출. 경쟁전에서는 전 8종 스킬을 공평하게 개방합니다.
- **프로 규칙 (챌린지 & PvP)**: 일반 `팀 대결`은 미리보기로 쉽게 입문하고, `타자/투수 도전`과 `실시간 PvP`는 미리보기 없이 순수 1배속 실력 승부로 진행됩니다.
- **일일 미션 · 칭호 · 최근 대전 기록 · 결과 공유**: 매일 갱신되는 미션, 해금형 칭호, 최근 PvP 10경기 전적, 워들식 결과 공유 복사 버튼.

---

## 아키텍처

프론트엔드는 **빌드 단계 0 · 외부 의존성 0**의 순수 ES 모듈입니다. 핵심 게임 규칙(`js/rules.js`, `js/match.js`, `js/bot.js`, `js/pvp.js`, `js/replay.js`)은 DOM 의존성이 전혀 없어 **브라우저와 Cloud Run Node.js 서버가 동일한 코드를 직접 `import`**합니다.

```mermaid
flowchart LR
  B["브라우저 / Android 앱 (Vanilla ES Modules + Canvas)"]
  FH["Firebase Hosting (정적 서빙 + /api/** 프록시)"]
  CR["Cloud Run 서울 (Node.js REST + WebSocket /ws)"]
  FS["Firestore Native (서울)"]
  FA["Firebase Auth (Google)"]
  ENG["공유 순수 엔진 (rules.js · bot.js · pvp.js · replay.js)"]

  B -->|"HTTPS 정적 & REST"| FH --> CR
  B -->|"WSS 실시간 1:1 PvP"| CR
  B -->|"ID 토큰"| FA
  CR --> FS
  CR -.->|"직접 import"| ENG
  B -.->|"직접 import"| ENG
```

---

## 로컬 실행 (명령어 1줄)

```bash
npm --prefix server install
npm --prefix server start
```

브라우저에서 **`http://localhost:8080`** 을 열면 게임 화면과 로컬 API/WebSocket 서버가 한 번에 실행됩니다. 탭 2개를 열어 서로 다른 별명으로 로컬 로그인하면 즉시 1:1 멀티플레이를 테스트할 수 있습니다.

### 테스트
```bash
npm test                     # 규칙·밸런스·리플레이·스킬·폰트 단위 테스트 (33개)
npm --prefix server test     # REST API + WebSocket PvP·경쟁전·ELO 통합 테스트
uv run tools/check.py chrome # 실제 Chrome 브라우저 E2E 검증
```

---

## 배포 및 앱 출시 가이드

- **GCP + Firebase + Google Play Store (Capacitor Android)**: [DEPLOY.md](DEPLOY.md) 참고
- **개인정보 처리방침**: [privacy.html](privacy.html) (UID·별명·기록만 저장, 광고 없음, 즉시 계정 삭제)

---

The information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at "www.retrosheet.org".

코드는 [MIT](LICENSE), 글꼴은 SIL OFL ([National Park](fonts/NationalPark-OFL.txt), [Jua](fonts/Jua-OFL.txt)).
