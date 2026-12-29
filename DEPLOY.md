# Google Cloud (Cloud Run + Firebase) 배포 가이드

## 1. 사전 준비
- Google Cloud 프로젝트 생성 및 결제 활성화 (Cloud Run 무료 티어 활용 가능)
- Firebase 콘솔에서 해당 GCP 프로젝트 연결 후 활성화:
  - **Authentication** → 로그인 제공업체에서 **Google** 활성화
  - **Firestore Database** → 서울 리전(`asia-northeast3`)으로 생성
  - **Hosting** 활성화

## 2. Cloud Run 백엔드 배포 (`asia-northeast3`, WebSocket 지원)
저장소 루트에서 실행합니다. (초기 소규모 운영은 `--max-instances 1`로 인메모리 매칭/방 관리, 동접 증가 시 Memorystore Redis 추가)

```bash
gcloud run deploy last-licks-server \
  --project YOUR_PROJECT_ID \
  --source . \
  --region asia-northeast3 \
  --allow-unauthenticated \
  --session-affinity \
  --timeout 3600 \
  --max-instances 1 \
  --set-env-vars "AUTH_MODE=firebase,STORAGE_MODE=firestore,FIREBASE_PROJECT_ID=YOUR_PROJECT_ID,CORS_ORIGIN=https://YOUR_PROJECT_ID.web.app" \
  --quiet
```

배포 후 출력되는 Cloud Run URL(예: `https://last-licks-server-xxxx-du.a.run.app`)을 기록합니다.

## 3. 프론트엔드 설정 및 Firebase Hosting 배포
`index.html`의 `<script type="module" src="js/main.js"></script>` 위에 Firebase 웹 앱 설정과 Cloud Run WebSocket 주소를 주입합니다:

```html
<script>
  window.LAST_LICKS_CONFIG = {
    apiBase: '', // Firebase Hosting /api/** 리라이트 사용
    wsBase: 'wss://last-licks-server-xxxx-du.a.run.app', // WebSocket은 Cloud Run 직결
    firebase: {
      apiKey: '...',
      authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
      projectId: 'YOUR_PROJECT_ID',
    },
  };
</script>
```

그다음 Firebase Hosting 및 Firestore 보안 규칙을 배포합니다:
```bash
firebase deploy --only firestore:rules,hosting --project last-licks-kr-26
```

## 4. Google Play Store Android 앱 출시 가이드 (Capacitor)
현재 웹 게임은 `viewport-fit=cover`, `env(safe-area-inset-*)`, 상대 경로 에셋, 개인정보 처리방침([privacy.html](privacy.html))까지 Android WebView 패키징에 맞춰 준비되어 있습니다.

```bash
# 1) Capacitor 초기화 (웹 에셋을 그대로 앱에 번들)
npm install @capacitor/core @capacitor/cli @capacitor/android
npx cap init "야구 도장깨기" "com.yujinedu.lastlicks" --web-dir .
npx cap add android

# 2) Android Studio에서 열기 → AAB(Android App Bundle) 서명 빌드
npx cap open android
```

- **Google 로그인 (Android 앱)**: Capacitor WebView에서는 팝업 대신 네이티브 Google Sign-In 플러그인(`@codetrix-studio/capacitor-google-auth` 또는 `@capacitor-firebase/authentication`)으로 Firebase ID 토큰을 받아 `js/net.js`에 전달하고, Firebase 콘솔에 앱의 SHA-1 지문을 등록하면 됩니다.
- **Play Console 개인정보 처리방침 URL**: `https://last-licks-kr-26.web.app/privacy.html`
- **API/WS 주소**: Android 앱 빌드 시 `window.LAST_LICKS_CONFIG`에 `apiBase: 'https://last-licks-kr-26.web.app'`와 `wsBase: 'wss://last-licks-server-990178196397.asia-northeast3.run.app'`를 고정 주입하세요.

