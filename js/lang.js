// The language of the page: ?lang= in the address, then the last choice, then the browser's own language.
import { words } from './words.js';
let saved; try { saved = localStorage.getItem('lang'); } catch {}
export const lang = [new URLSearchParams(location.search).get('lang'), saved, navigator.language.slice(0, 2)].find((l) => Object.hasOwn(words, l)) ?? 'en', W = words[lang];
document.documentElement.lang = lang; document.title = W.title;
for (const e of document.querySelectorAll('[data-t]')) e.textContent = W[e.dataset.t];
try { localStorage.setItem('lang', lang); } catch {}
const other = document.getElementById('lang'), to = lang === 'en' ? 'ko' : 'en';
other.textContent = words[to].self; other.lang = to;
const q = new URLSearchParams(location.search); q.set('lang', to); other.href = '?' + q.toString();
