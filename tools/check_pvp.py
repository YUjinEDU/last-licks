# /// script
# requires-python = ">=3.10"
# dependencies = ["playwright==1.61.0"]
# ///
"""End-to-end 2-browser real-time PvP verification against the real Node.js server.

Tests:
1. Online users list shows live connected players
2. Player profile viewer works from Online list
3. Direct challenge -> live toast notification -> Accept -> Pre-Match Prep Room
4. Prep Room custom rules (innings, firstBat, skills, mercy, pitchSec) sync live & Ready launches match
5. Scoreboard visibility & accurate score (no double-counting)
6. Skill button activation without ReferenceError (batter can arm while waiting)
7. Rapid spam clicks during play & gone animations never freeze or corrupt state
8. Half-inning switch after 3 outs swaps pitcher/batter/pitch-bar cleanly
9. Opponent forfeit ends match cleanly with result card & zero page errors
"""
import os, socket, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
failed = []


def check(name, passed, detail=''):
    print('  ok  ' if passed else '  FAIL', name, '' if passed else detail, flush=True)
    if not passed:
        failed.append(name)


def free_port():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


HANDS = """async () => {
  window.m = await import('./js/main.js');
  const v = await import('./js/view.js');
  const { place } = await import('./js/rules.js');
  const scan = (f, n) => { let a = 0, b = n; while (b - a > .5) { const c = (a + b) / 2; f(c) ? b = c : a = c; } return b; };
  const [l, r, t, b] = [
    scan((x) => v.cellAt(x, 5).x > -1, innerWidth),
    scan((x) => v.cellAt(x, 5).x > 0, innerWidth),
    scan((y) => v.cellAt(5, y).y < 1, innerHeight),
    scan((y) => v.cellAt(5, y).y < 0, innerHeight),
  ];
  window.unit = [r - l, b - t];
  window.mid = () => [(l + r) / 2, (t + b) / 2];
  window.ev = (kind, c, pointerType = 'mouse') => {
    const [x, y] = mid();
    document.getElementById('field').dispatchEvent(new PointerEvent(kind, {
      bubbles: true, cancelable: true, isPrimary: true, pointerType, pointerId: 7,
      clientX: x + c.x * unit[0], clientY: y - c.y * unit[1],
    }));
  };
  window.place = place;
}"""


def setup_player(context, url, name):
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(url)
    page.wait_for_selector('#auth-btn')
    page.evaluate(HANDS)
    page.click('#auth-btn')
    page.wait_for_selector('#panel input')
    page.fill('#panel input', name)
    page.click('#panel button.primary')
    page.wait_for_function("() => !document.getElementById('auth-btn').textContent.includes('로그인') && !document.getElementById('auth-btn').textContent.includes('Sign in')", timeout=5000)
    page.click('#panel-close')
    return page, errors


def peek(page, expr):
    return page.evaluate(f'(() => {{ const s = m.peek(), g = s.g; return {expr}; }})()')


def until(page, expr, ms=12000):
    page.wait_for_function(f'(() => {{ const s = m.peek(), g = s.g; return {expr}; }})()', timeout=ms, polling=16)


def main():
    port = free_port()
    env = {
        **os.environ,
        'PORT': str(port),
        'AUTH_MODE': 'dev',
        'STORAGE_MODE': 'memory',
        'SERVE_STATIC': '1',
    }
    proc = subprocess.Popen(
        ['node', 'server/src/index.js'],
        cwd=str(ROOT),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    url = f'http://127.0.0.1:{port}/?api=http://127.0.0.1:{port}&lang=ko'
    try:
        for _ in range(40):
            try:
                with socket.create_connection(('127.0.0.1', port), timeout=0.2):
                    break
            except OSError:
                time.sleep(0.1)

        with sync_playwright() as pw:
            try:
                browser = pw.chromium.launch(channel='chrome', headless=True)
            except Exception:
                browser = pw.chromium.launch(headless=True)
            ctx1 = browser.new_context(viewport={'width': 1100, 'height': 760})
            ctx2 = browser.new_context(viewport={'width': 1100, 'height': 760})
            p1, err1 = setup_player(ctx1, url, '타자알파')
            p2, err2 = setup_player(ctx2, url, '투수베타')

            # 1. Open PvP -> Online Users tab -> verify opponent is listed live
            p1.click('#pvp-btn')
            p1.wait_for_selector('.pvp-box')
            p1.wait_for_function("() => document.querySelector('#panel-body')?.textContent?.includes('접속 중 (1)')", timeout=5000)
            p1.click('button:has-text("접속 중")')
            p1.wait_for_selector('.online-item')
            check('online users list displays connected opponent live', '투수베타' in p1.inner_text('.online-list'))

            # 2. View opponent profile from Online list
            p1.click('.online-acts button:has-text("프로필")')
            p1.wait_for_selector('.profile-head')
            check('player profile modal opens with opponent details', '투수베타' in p1.inner_text('.profile-head'))

            # 3. Challenge directly from profile -> opponent receives live toast on main menu!
            p1.click('.profile-actions button:has-text("대결 신청")')
            p2.wait_for_selector('#challenge-toast:not([hidden])', timeout=5000)
            check('opponent receives live challenge toast banner', '타자알파' in p2.inner_text('#challenge-toast'))

            # 4. Opponent accepts -> BOTH enter Pre-Match Prep Room!
            p2.click('#challenge-toast button.acc')
            p1.wait_for_selector('.prep-vs', timeout=5000)
            p2.wait_for_selector('.prep-vs', timeout=5000)
            check('accepting challenge opens prep room on both clients', True)

            # Host (p1) configures custom rules: 3 innings, host bats 1st (방장 선공), skills ON
            p1.click('.rule-opts button:has-text("방장 선공")')
            p2.wait_for_function("() => document.querySelector('.rule-opts button[aria-pressed=\"true\"]:nth-child(2)') !== null || document.querySelector('#panel-body')?.textContent?.includes('선공 (초공격)')", timeout=4000)
            check('prep room rule changes sync live to guest', '선공 (초공격)' in p2.inner_text('#panel-body'))

            # Both click Ready -> Match launches!
            p1.click('.ready-cta')
            p2.click('.ready-cta')

            until(p1, "s.pvp && s.mode === 'pvp_wait'")
            until(p2, "s.pvp && s.mode === 'aim'")
            check('both ready starts match with host batting 1st (pvp_wait) and guest pitching (aim)', True)

            # 5. Scoreboard visibility & Skill activation
            them_hidden_1 = p1.evaluate("document.getElementById('them').hidden")
            me_label_1 = p1.inner_text('#me span')
            check('opponent score is visible and my label is non-empty in PvP', (not them_hidden_1) and len(me_label_1.strip()) > 0, (them_hidden_1, me_label_1))

            p1.click('#skill-btn')
            p2.click('#skill-btn')
            check('clicking skill button works for waiting batter & pitcher without ReferenceError', len(err1) == 0 and len(err2) == 0, (err1, err2))

            # 6. Pitcher throws middle fastball -> Batter hits HR!
            p2.evaluate("ev('pointerdown', { x: 0, y: 0 })")
            p2.wait_for_timeout(330)
            p2.evaluate("ev('pointerup', { x: 0, y: 0 })")

            until(p1, "s.mode === 'pitch'")
            until(p2, "s.mode === 'pvp_wait'")

            p1.evaluate("""() => {
              const f = () => {
                const s = m.peek();
                if (s.mode !== 'pitch') return;
                if (s.t >= s.cross - 0.005) { ev('pointerdown', place(s.thrown)); ev('pointerup', place(s.thrown)); }
                else requestAnimationFrame(f);
              };
              requestAnimationFrame(f);
            }""")

            until(p1, "s.mode === 'play'")
            until(p2, "s.mode === 'play'")

            p1_me = p1.inner_text('#me b')
            p2_them = p2.inner_text('#them b')
            check('HR score is accurately 1 (not double-counted)', p1_me == '1' and p2_them == '1', (p1_me, p2_them))

            # 7. Spam clicking during play never corrupts state
            for _ in range(4):
                p1.evaluate("ev('pointerdown', { x: 0, y: 0 }); ev('pointerup', { x: 0, y: 0 });")
                p2.evaluate("ev('pointerdown', { x: 0, y: 0 }); ev('pointerup', { x: 0, y: 0 });")
                p1.wait_for_timeout(150)

            check('spam clicking during play does not trigger NaN or solo finish',
                  peek(p1, "s.mode !== 'menu' && !Number.isNaN(s.cross)") and peek(p2, "s.mode !== 'menu' && s.soon === null"),
                  (peek(p1, "[s.mode, s.cross]"), peek(p2, "[s.mode, s.soon]")))

            until(p2, "s.mode === 'aim'")
            until(p1, "s.mode === 'pvp_wait'")

            # 8. 3 strikeouts -> verify half-inning switch
            for strike_num in range(9):
                until(p2, "s.mode === 'aim'")
                p2.evaluate("ev('pointerdown', { x: 0, y: 0 })")
                p2.wait_for_timeout(330)
                p2.evaluate("ev('pointerup', { x: 0, y: 0 })")
                until(p1, "s.mode === 'pitch'")
                until(p1, "s.mode === 'gone'")
                p1.evaluate("ev('pointerdown', { x: 0, y: 0 }); ev('pointerup', { x: 0, y: 0 });")
                if strike_num < 8:
                    until(p2, "s.mode === 'aim'")

            until(p1, "s.mode === 'aim' && s.g.top === true", ms=12000)
            until(p2, "s.mode === 'pvp_wait' && s.g.top === false", ms=12000)
            p1_bar_hidden = p1.evaluate("document.getElementById('pitch-bar').hidden")
            p2_bar_hidden = p2.evaluate("document.getElementById('pitch-bar').hidden")
            check('after 3 outs sides switch cleanly (p1 pitches, p2 bats, pitch-bar swapped)',
                  (not p1_bar_hidden) and p2_bar_hidden, (p1_bar_hidden, p2_bar_hidden))

            # 9. Forfeit cleanly ends match
            p2.click('#quit')
            p2.wait_for_timeout(150)
            p2.click('#quit')
            until(p1, "s.mode === 'menu' && !document.getElementById('card').hidden", ms=8000)
            check('opponent forfeit ends match cleanly with result card', '이겼다' in p1.inner_text('#card h2') or 'win' in p1.inner_text('#card h2').lower(), p1.inner_text('#card h2'))

            check('zero uncaught JS page errors on both clients', len(err1) == 0 and len(err2) == 0, (err1, err2))
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=3)
        except subprocess.TimeoutExpired:
            proc.kill()

    if failed:
        print(f'\nFAILED ({len(failed)}): {failed}')
        sys.exit(1)
    print('\nALL E2E PvP CHECKS PASSED!')


if __name__ == '__main__':
    main()
