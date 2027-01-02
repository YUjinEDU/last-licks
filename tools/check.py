# /// script
# requires-python = ">=3.10"
# dependencies = ["playwright==1.61.0"]
# ///
"""Plays the game in a real browser and checks that it does what it should. Ends with an error if something does not.

    uv run --with playwright==1.61.0 playwright install chromium     (once)
    uv run tools/check.py                                            (everything, about a minute)
    uv run tools/check.py firefox pitching walks                     (some parts, in another browser)

Browsers: chromium, firefox, webkit, or chrome for the one that is installed. BROWSER_PATH: another program to start.
Everything here goes through peek() of js/main.js, which also lets a check set the score, the count and the runners.
"""
import functools, http.server, os, subprocess, sys, threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
# m: the game. ev(kind, cell): a thumb on a cell, seen from the middle of the zone on the screen, which is as large as `unit`. drag(cell): a thumb goes down and brings the bat there.
HANDS = """async () => { window.m = await import('./js/main.js'); const v = await import('./js/view.js'), { place } = await import('./js/rules.js');
  const scan = (f, n) => { let a = 0, b = n; while (b - a > .5) { const c = (a + b) / 2; f(c) ? b = c : a = c; } return b; };
  const [l, r, t, b] = [scan((x) => v.cellAt(x, 5).x > -1, innerWidth), scan((x) => v.cellAt(x, 5).x > 0, innerWidth), scan((y) => v.cellAt(5, y).y < 1, innerHeight), scan((y) => v.cellAt(5, y).y < 0, innerHeight)];
  window.unit = [r - l, b - t]; window.mid = () => [(l + r) / 2, (t + b) / 2];
  window.ev = (kind, c) => { const [x, y] = mid(); document.getElementById('field').dispatchEvent(new PointerEvent(kind, { bubbles: true, cancelable: true, isPrimary: true, pointerType: 'touch', pointerId: 7, clientX: x + c.x * unit[0], clientY: y - c.y * unit[1] })); };
  window.drag = (c) => { const { cell } = m.peek(); ev('pointerdown', { x: 0, y: 0 }); ev('pointermove', { x: c.x - cell.x, y: c.y - cell.y }); }; window.place = place; }"""
failed = []


def check(name, passed, detail=''):
    print('  ok  ' if passed else '  FAIL', name, '' if passed else detail, flush=True)
    if not passed: failed.append(name)


class Game:
    """One page with the game on it. s in the snippets of JavaScript is peek(), g the game."""

    def __init__(self, page, url, frame=None):
        self.page, self.on = page, frame or page
        if not frame: page.goto(url); page.wait_for_timeout(400)
        self.on.evaluate(HANDS)

    def peek(self, js): return self.on.evaluate('(() => { const s = m.peek(), g = s.g; return ' + js + ' })()')
    def put(self, js): self.on.evaluate('(() => { const s = m.peek(), g = s.g; ' + js + ' })()')
    def until(self, js, ms=12000): self.on.wait_for_function('(() => { const s = m.peek(), g = s.g; return ' + js + ' })()', timeout=ms, polling=8)
    def wait(self, ms): self.page.wait_for_timeout(ms)
    def text(self, where): return self.on.inner_text(where).replace('\n', ' / ')
    def press(self, x=1, y=-1): self.on.evaluate(f"ev('pointerdown', {{ x: {x}, y: {y} }})")
    def lift(self): self.on.evaluate("ev('pointerup', { x: 0, y: 0 })")
    def tell(self, event): self.on.evaluate(f"dispatchEvent(new Event('{event}'))")

    def aim(self, half=''):
        """Waits until I may throw. half: what the half-inning should look like by then."""
        self.until("s.mode === 'aim' && s.t > .5"); self.put('Object.assign(g.half, { outs: 0, strikes: 0, balls: 0 }); ' + half)

    def throw(self, x=1, y=-1, ms=300, half=''):
        self.aim(half); self.press(x, y); self.wait(ms); self.lift(); self.until("!['hold', 'pitch'].includes(s.mode)")

    def bat(self, them=1):
        """Ends their half with so many runs."""
        self.throw(ms=170, half=f'g.half.outs = 3; g.half.runs = {them}'); self.until('!g.top')

    def swing_on_time(self, late=0):
        """Brings the bat to the ball and lifts the thumb."""
        self.on.evaluate("(late) => { let down = false; const f = () => { const s = m.peek(); if (s.mode !== 'pitch') return; if (!down && s.t > .9) { drag(place(s.thrown)); down = true; } if (s.t >= s.cross + late - .004) ev('pointerup', { x: 0, y: 0 }); else requestAnimationFrame(f); }; f(); }", late)


def pitching(new):
    g = new(); box = g.on.locator('#go').bounding_box(); g.page.touchscreen.tap(box['x'] + 90, box['y'] + 25); g.wait(150)
    check('a tap on the button starts a game', g.peek('s.mode') == 'break')
    for name, cell, ms, kind in (('short: a fastball', (-1, 1), 330, 'fast'), ('longer: a curve to a low cell', (1, -1), 660, 'curve'), ('longer: a slider to a high cell', (1, 1), 660, 'slider'), ('longest: a curve to the very middle', (0, 0), 990, 'curve')):
        g.aim(); g.press(*cell); g.wait(ms); g.lift(); v = g.peek('s.thrown'); check(name, abs(v['x'] - cell[0]) < .08 and abs(v['y'] - cell[1]) < .08 and v['kind'] == kind, v); g.until("s.mode !== 'pitch'")
    g.aim(); g.press(); g.wait(40); g.lift(); check('a quick tap throws nothing', g.peek('s.mode') == 'aim')
    g.wait(400); g.press(); g.wait(1350); v = g.peek('s.thrown'); g.lift(); check('held too long: it hangs in the middle', v.get('slip') and v['x'] == 0, v)
    g.until("s.mode !== 'pitch' && s.mode !== 'hold'"); g.aim(); g.press(0, 0); g.wait(120); before = g.peek('s.cell'); g.on.evaluate("ev('pointermove', { x: .04, y: -.04 })"); near = g.peek('s.cell'); g.on.evaluate("ev('pointermove', { x: 1, y: -1 })"); g.wait(100); g.lift(); v = g.peek('[s.thrown.x, s.thrown.y]')
    check('a thumb that slides while it holds changes the aim, one that trembles does not', abs(before['x']) < .08 and abs(before['y']) < .08 and near == before and abs(v[0] - 1) < .08 and abs(v[1] + 1) < .08, (before, near, v))
    g.until("s.mode === 'aim' && s.t < .2"); g.press(1, 1); g.wait(600); v = g.peek('[s.mode, s.cell]'); g.lift(); check('a press a little too early still counts', v[0] == 'hold' and abs(v[1]['x'] - 1) < .08 and abs(v[1]['y'] - 1) < .08, v)
    g.until("!['hold', 'pitch'].includes(s.mode)"); g.aim(); g.press(); g.wait(200); g.tell('blur'); before = g.peek('s.t'); g.lift(); g.wait(300); g.tell('focus'); g.wait(20)
    check('looking away throws nothing, and the clock stands', g.peek('s.mode') == 'aim' and g.peek('s.t') - before < .15); g.wait(350)
    g.press(); g.wait(100); g.on.evaluate("dispatchEvent(new PointerEvent('pointercancel', { pointerId: 99 }))"); check('the cancel of another finger changes nothing', g.peek('s.mode') == 'hold'); g.lift()
    g.until("s.mode !== 'pitch'"); g.aim(); g.on.evaluate("document.getElementById('field').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 2, clientX: 99, clientY: 500 }))"); check('the right button does nothing', g.peek('s.mode') == 'aim')


def innings(new):
    g = new(); g.on.click('#go'); g.bat(1); check('the sides change', g.peek('g.them') > 0 and g.peek('!g.top'))
    g.until("s.mode === 'pitch' && s.t > .1 && s.t < .6"); g.on.evaluate('drag({ x: -1, y: 1 })'); g.lift(); check('a thumb lifted before the ball leaves only moves the bat', g.peek('[s.mode, Math.round(s.cell.x * 9), Math.round(s.cell.y * 9)]') == ['pitch', -9, 9], g.peek('s.cell'))
    g.put('Object.assign(g.half, { outs: 2, strikes: 2, balls: 0, runs: g.them })'); g.put('Object.assign(s.thrown, { ball: false })'); g.swing_on_time(.125); g.until("s.mode !== 'pitch'"); check('a thumb lifted long after the ball is no swing', g.peek('!s.swung')); g.until('g.inning === 2'); g.wait(400)
    check('even: once more with a runner on second', g.peek('[g.top, g.them === g.me, g.half.bases]') == [True, True, [False, True, False]])
    g.bat(1); g.until("s.mode === 'pitch' && s.t > .1"); g.put('Object.assign(g.half, { outs: 2, strikes: 2, runs: 0 }); Object.assign(s.thrown, { ball: false })'); g.until("s.mode === 'menu'"); check('behind after three outs: lost', g.peek('g.end') == 'lose', g.text('#card'))


def winning(new):
    g = new(); g.on.click('#go'); g.bat(2); g.until("s.mode === 'pitch' && s.t > .1"); g.put('g.half.runs = g.them - g.me; g.half.bases = [false, true, true]; Object.assign(s.thrown, { ball: false })'); g.swing_on_time()
    g.until("s.mode !== 'pitch'"); hit = g.peek('g.half.book'); g.until("s.mode === 'menu' || s.mode === 'pitch'"); check('a hit in the last at-bat wins', g.peek('g.end') == 'win', hit)
    g.wait(850); check('a beaten team is kept', len(g.on.evaluate("JSON.parse(localStorage['licks-beaten'] ?? '[]')")) == 1); g.on.click('#more'); check('and the next team comes', g.peek('s.mode') == 'break')


def walks(new):
    g = new(); g.on.click('#go'); full = 'g.half.balls = 3; g.half.bases = [true, true, true]; g.half.book = []; '
    for _ in range(14):
        g.throw(ms=170, half=full + 'g.half.runs = 0')
        if g.peek("g.half.book.includes('BB')"): break
    check('ball four with the bases full', g.peek('[g.half.runs, g.half.bases, g.half.balls]') == [1, [True, True, True], 0], g.peek('g.half'))
    for _ in range(14):
        g.throw(ms=170, half=full + 'g.half.runs = 9'); g.until("s.mode === 'menu' || s.mode === 'aim'")
        if g.peek("s.mode === 'menu'"): break
    check('ten runs behind is a called game', g.peek('g?.called') is True); g.wait(850); g.on.click('#back'); g.on.click('#solo button[value=bat]')
    g.until("s.mode === 'pitch' && s.t > .1"); g.put('Object.assign(g.half, { balls: 3, batter: 5 }); Object.assign(s.thrown, { ball: true })'); g.until("s.mode !== 'pitch'"); check('I walk', g.peek("s.mode === 'play' && g.half.bases[0]"))
    g.until("s.mode === 'pitch'"); check('and the next batter comes', g.peek('[g.half.batter, g.half.balls]') == [6, 0])


def menu(new):
    g = new(); check('10 teams', g.on.locator('#teams button').count() == 10); g.on.click('#tabs button[value=MLB]'); check('30 teams', g.on.locator('#teams button').count() == 30)
    ways = "['#code', 'footer a'].map((q) => document.querySelector(q)).map((a) => a.checkVisibility() && a.href)"; check('the code and the other site can be reached', g.on.evaluate(ways) == ['https://github.com/YUjinEDU/last-licks', 'https://yujinedu.github.io/rain-delay/'], g.on.evaluate(ways))
    check('the menu scrolls', g.on.evaluate("(() => { const e = document.getElementById('menu'); e.scrollTop = 9999; return e.scrollTop > 0 || e.scrollHeight <= e.clientHeight; })()"))
    g.on.click('#solo button[value=bat]'); g.until("s.mode === 'pitch' && s.t > .2"); check('but not in the middle of a game', g.on.evaluate(ways) == [False, False]); g.put('g.half.runs = 9'); g.on.click('#quit'); once = g.peek('s.mode'); g.on.click('#quit')
    check('leaving takes two presses', once != 'menu' and g.peek('s.mode') == 'menu'); check('a record is kept when leaving', g.on.evaluate("localStorage['licks-runs']") == '9'); check('the keyboard is back on the button', g.on.evaluate('document.activeElement.id') == 'go')
    g.on.evaluate("localStorage.setItem('licks-beaten', '5'); localStorage.setItem('licks-runs', '\"abc\"')"); g = Game(g.page, g.page.url); check('broken saved data does no harm', g.on.locator('#teams button').count() == 10)


def perfect(new):
    g = new()
    for _ in range(6):                                                   # now and then somebody gets a hit
        g.on.click('#solo button[value=pitch]')
        while g.peek('s.mode') != 'menu': g.throw(half='g.inning = 9; g.seen = 24; Object.assign(g.half, { outs: 2, strikes: 2 })'); g.until("s.mode === 'menu' || s.mode === 'aim'")
        end = g.peek('g.end'); g.wait(850)
        if end == 'perfect': break
        g.on.click('#back')
    check('27 in a row', end == 'perfect', end)


def slow(new):
    """How long the end of a pitch takes. The first number is s of the game, the second one is s for the player."""
    way = """(from) => new Promise((done) => { let a; const f = () => { const s = m.peek(), t = performance.now() / 1000; if (s.mode !== 'pitch') return done(null); if (!a && s.t > s.cross - from) a = [s.t, t]; if (a && s.t >= s.cross - .01) return done([s.t - a[0], t - a[1]]); requestAnimationFrame(f); }; f(); })"""
    g = new(); g.on.click('#go'); g.bat(1); g.until("s.mode === 'pitch' && s.t > .1"); g.put('Object.assign(s.thrown, { slow: .4 })'); a, b = g.on.evaluate(way, .2); check('the ball runs at crisp normal speed when I bat (no slow-mo)', .9 < b / a < 1.15, b / a)
    g.until("s.mode === 'pitch' && s.t < .7"); v = g.on.evaluate("""new Promise((done) => { const f = () => { const s = m.peek(); if (s.t < s.cross - .05) return requestAnimationFrame(f); const end = performance.now() + 7; while (performance.now() < end); const { t, cross } = m.peek(); drag({ x: 0, y: 0 }); ev('pointerup', { x: 0, y: 0 }); done(m.peek().swung.off - (t - cross)); }; f(); })"""); check('a swing between two pictures counts from its own moment', abs(v) < .003, v)
    g.on.click('#quit'); g.on.click('#quit'); g.on.click('#solo button[value=pitch]'); g.aim(); g.press(0, 0); g.wait(990); g.lift(); r = g.on.evaluate(way, .3); check('and at its normal speed when I pitch', r is None or .9 < r[1] / r[0] < 1.1, r)


def keyboard(new):
    g = new(viewport={'width': 1280, 'height': 800}, touch=False); keys = g.page.keyboard; g.on.focus('#go'); keys.press('Enter'); g.aim(); seen = []
    for k in ('ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'Digit0'): keys.press(k); seen.append(g.peek('[s.cell.x, s.cell.y]'))
    check('the arrows nudge the aim smoothly', seen == [[0.5, -1], [0.5, -0.5], [1, -0.5], [1, -1], [0, 0]], seen); keys.down('Space'); g.wait(330); keys.up('Space'); check('space throws', g.peek('s.thrown.kind') == 'fast', g.peek('s.thrown'))
    keys.press('Escape'); keys.press('Escape'); check('escape leaves', g.peek('s.mode') == 'menu'); g.on.click('#solo button[value=bat]'); g.until("s.mode === 'pitch' && s.t > .1"); (x, y), (a, b) = g.on.evaluate('[mid(), unit]'); seen = []
    for dx, dy in ((1, -1), (-1, -1), (-.5, .5), (0, 0), (3, 3)): g.page.mouse.move(x + dx * a, y - dy * b); seen.append(g.peek('[s.cell.x, s.cell.y].map((v) => Math.round(v * 5) / 5)'))
    check('the bat follows the mouse', seen[:2] + seen[3:] == [[1, -1], [-1, -1], [0, 0], [1.8, 2.2]] and seen[2] in ([-.4, .4], [-.6, .6], [-.4, .6], [-.6, .4]), seen); g.page.mouse.move(x, y); g.until('s.t >= s.cross - .02'); keys.press('Space'); check('space swings', g.peek('!!s.swung'))


def away(new):
    g = new(); g.tell('blur'); g.wait(700); g.on.click('#go'); g.until("s.mode === 'aim'"); check('a blur on the menu does not hang the game', not g.on.evaluate("document.body.classList.contains('away')"))
    g.on.click('#quit'); g.on.click('#quit'); g.on.click('#solo button[value=bat]'); g.until("s.mode === 'pitch' && s.t > .8"); g.tell('blur'); g.wait(300); g.tell('focus'); g.wait(30); check('back again: the pitch starts once more', g.peek('s.t') < .2 and g.peek('s.mode') == 'pitch', g.peek('s.t'))
    page = g.page; url = page.url; page.route('**/outside', lambda r: r.fulfill(content_type='text/html', body=f'<textarea id=t style="width:360px;height:60px"></textarea><iframe src="{url}" style="width:380px;height:700px;border:0"></iframe>')); page.goto(url + 'outside'); page.wait_for_timeout(700)
    g = Game(page, url, next(f for f in page.frames if f != page.main_frame)); g.on.click('#solo button[value=bat]'); g.until("s.mode === 'pitch' && s.t > .3"); page.click('#t'); g.wait(900); page.mouse.click(200, 600); g.wait(100)
    check('inside another page: it waits while that page is used, and the click that comes back is no swing', g.peek("s.mode === 'pitch' && s.t < .4 && !g.half.strikes"), g.peek('[s.mode, s.t, g.half.strikes]'))


def languages(new):
    g = new(locale='en-US'); check('English opens on the 30 teams', g.on.locator('#teams button').count() == 30 and g.on.evaluate('document.documentElement.lang') == 'en'); g.on.click('#sound'); g.on.click('#lang'); g.wait(500)
    check('the other language, and the sound stays off', g.on.evaluate("[document.documentElement.lang, localStorage['licks-quiet']]") == ['ko', '1']); check('nothing sticks out to the side', g.on.evaluate('document.documentElement.scrollWidth <= innerWidth'))


PARTS = {f.__name__: f for f in (pitching, innings, winning, walks, menu, perfect, slow, keyboard, away, languages)}


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args): pass


def main(args):
    kind = args.pop(0) if args and args[0] in ('chromium', 'chrome', 'firefox', 'webkit') else 'chromium'
    if unknown := [a for a in args if a not in PARTS]: sys.exit(f'No such part: {", ".join(unknown)}. There are: {", ".join(PARTS)}')
    if len(args) != 1:                                                   # two at a time: more would disturb the timing
        def alone(name): r = subprocess.run([sys.executable, __file__, kind, name], capture_output=True, text=True); print(r.stdout + r.stderr, end='', flush=True); return r.returncode
        with ThreadPoolExecutor(2) as pool: bad = sum(map(bool, pool.map(alone, args or PARTS)))
        sys.exit(f'{bad} parts failed' if bad else print('All is well.'))
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT)); threading.Thread(target=server.serve_forever, daemon=True).start(); url = f'http://127.0.0.1:{server.server_port}/'
    with sync_playwright() as p:
        browser = getattr(p, 'chromium' if kind == 'chrome' else kind).launch(channel='chrome' if kind == 'chrome' else None, executable_path=os.environ.get('BROWSER_PATH'))
        name, contexts = args[0], []; print(name)

        def new(viewport={'width': 390, 'height': 844}, locale='ko-KR', touch=True):
            c = browser.new_context(viewport=viewport, locale=locale, has_touch=touch, service_workers='block'); contexts.append(c); page = c.new_page()
            page.on('pageerror', lambda e: check('no errors on the page', False, e)); page.on('console', lambda m: m.type == 'error' and check('no errors on the page', False, m.text)); return Game(page, url)
        try: PARTS[name](new)
        except Exception as e: check(name + ' came to its end', False, str(e).splitlines()[0])
        browser.close()
    sys.exit(bool(failed))


if __name__ == '__main__': main(sys.argv[1:])
