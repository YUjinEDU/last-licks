// Copies the zero-build web game assets into mobile/www/ and injects production API/WS endpoints for Android WebView.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MOBILE_DIR = path.resolve(__dirname, '..');
const ROOT_DIR = path.resolve(MOBILE_DIR, '..');
const WWW_DIR = path.join(MOBILE_DIR, 'www');

const FILES = ['index.html', 'style.css', 'privacy.html', 'manifest.webmanifest'];
const DIRS = ['js', 'fonts'];

fs.rmSync(WWW_DIR, { recursive: true, force: true });
fs.mkdirSync(WWW_DIR, { recursive: true });

for (const f of FILES) {
  fs.copyFileSync(path.join(ROOT_DIR, f), path.join(WWW_DIR, f));
}
for (const d of DIRS) {
  fs.cpSync(path.join(ROOT_DIR, d), path.join(WWW_DIR, d), { recursive: true });
}

// Inject production Cloud Run + Firebase Hosting endpoints for the Android WebView bundle
const indexPath = path.join(WWW_DIR, 'index.html');
let html = fs.readFileSync(indexPath, 'utf8');
const inject = `<script>
window.LAST_LICKS_CONFIG = {
  apiBase: 'https://last-licks-kr-26.web.app',
  wsBase: 'wss://last-licks-server-990178196397.asia-northeast3.run.app',
  firebaseInitUrl: 'https://last-licks-kr-26.web.app/__/firebase/init.json'
};
</script>
<script type="module" src="js/main.js"></script>`;
const targetTag = '<script type="module" src="js/main.js"></script>';
if (!html.includes(targetTag)) {
  throw new Error(`[mobile] failed to locate ${targetTag} in index.html for config injection`);
}
html = html.replace(targetTag, inject);
fs.writeFileSync(indexPath, html, 'utf8');

console.log('[mobile] synced web assets into mobile/www');
