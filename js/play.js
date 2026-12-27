// Reads one play in the code of Retrosheet scorers. Written from https://www.retrosheet.org/eventfile.htm
// and https://www.retrosheet.org/location.htm. This is the play reader of https://github.com/YUjinEDU/rain-delay.
/** 1 pitcher, 2 catcher, 3 first, 4 second, 5 third, 6 shortstop, 7 left, 8 center, 9 right. 0: the scorer did not know. */

/** Where a runner stood when the play began. B is the batter. */

// ---------------------------------------------------------------- one event

/** Split on a character, but not inside parentheses. */
function split(bit     , separator        , limit = Infinity)        {
  const bits        = [];
  let depth = 0, start = 0;
  for (let i = 0; i < bit.text.length; i++) {
    const c = bit.text[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === separator && depth === 0 && bits.length < limit - 1) {
      bits.push({ text: bit.text.slice(start, i), at: bit.at + start });
      start = i + 1;
    }
  }
  bits.push({ text: bit.text.slice(start), at: bit.at + start });
  return bits;
}

/** The parenthesised parts at the end of a bit: "1X3(CS3(15))(UR)" gives CS3(15) and UR. null if they do not pair up. */
function params(bit     )                                       {
  const open = bit.text.indexOf('(');
  if (open < 0) return bit.text.includes(')') ? null : { head: bit.text, list: [] };
  const list        = [];
  let depth = 0, start = 0;
  for (let i = open; i < bit.text.length; i++) {
    const c = bit.text[i];
    if (c === '(') { if (depth++ === 0) start = i + 1; }
    else if (c === ')') { if (--depth === 0) list.push({ text: bit.text.slice(start, i), at: bit.at + start }); }
    else if (depth === 0 && !'#!?'.includes(c)) return null;
    if (depth < 0) return null;
  }
  return depth === 0 ? { head: bit.text.slice(0, open), list } : null;
}

// "#", "!" and "?" mark doubt or a fine play and "can be safely ignored"; a trailing + or - is a hard or soft hit.
const plain = (s        ) => s.replace(/[#!?]/g, '');
const softened = (s        ) => plain(s).replace(/[-+]+$/, '');
const digits = (s        )            => s === '99' ? [0] : [...s].map(c => c === 'U' ? 0 : Number(c));
const base = (s        )       => s === 'H' ? 'H' : Number(s)        ;
const runner = (s        )         => s === 'B' ? 'B' : Number(s)          ;
const next = (r        )       => r === 'B' ? 1 : r === 3 ? 'H' : r + 1        ;
const previous = (b      )         => b === 'H' ? 3 : b === 1 ? 'B' : b - 1          ;

const HITS                              = { G: 'ground', L: 'line', F: 'fly', P: 'pop' };
const ZONE = '(?:13|15|23|25|34|46|56|78|89|[1-9])[LR]?(?:XD|MD|MS|M|S|D)?W?F?';
const HIT_AND_ZONE = new RegExp(`^(B?)([GFLP]?)(${ZONE})?$`);
// The format page lists all of these but BF, which the files use only for a strikeout on a bunted foul.
const FLAGS = new Set(('AP BINT BOOT BR C COUB COUF COUR DP FDP FINT FL FO GDP BGDP BPDP GTP IF INT IPHR LDP LTP MREV NDP ' +
  'OBS PASS RINT SF SH SHIFT TP UINT UREV BF').split(' '));
const IN_THE_AIR = new Set(['SF', 'FL', 'IF', 'LDP', 'FDP', 'LTP', 'BPDP']);
const SIMPLE                       = {
  HP: 'hit by pitch', W: 'walk', IW: 'intentional walk', I: 'intentional walk', C: 'interference', NP: 'no play',
  BK: 'balk', WP: 'wild pitch', PB: 'passed ball', DI: 'indifference', OA: 'other advance',
};
const LETTER                       = { S: 'single', D: 'double', T: 'triple', H: 'homer', HR: 'homer', DGR: 'double', FC: 'fielders choice' };
const REACHES                              = {
  single: 1, double: 2, triple: 3, homer: 'H', walk: 1, 'intentional walk': 1, 'hit by pitch': 1,
  interference: 1, error: 1, 'fielders choice': 1,
};
const RUNNING                       = { SB: 'steal', CS: 'caught stealing', PO: 'pickoff', POCS: 'picked off stealing' };

/** Read one event exactly as Retrosheet writes it. */
export function readEvent(code        )                    {
  const play       = {
    ok: true, code, retrosheet: code, assumed: [], kind: 'no play', also: [], base: null, fielders: [], outs: [], moves: [],
    errors: [], hit: null, bunt: false, zone: null, flags: [], needs: [], endsTurn: false,
  };
  const unread                            = [];
  const reject = (bit     , why        ) => { unread.push({ text: bit.text, at: bit.at, why }); };

  const touch = (by         ) => {
    if (play.fielders.at(-1) !== by) play.fielders.push(by);
    return play.fielders.length - 1;
  };
  const settled = new Map                        ();
  const settle = (who        , as                , bit     ) => {
    if (settled.has(who)) { reject(bit, `says twice what happened to ${who === 'B' ? 'the batter' : 'the runner on ' + who}`); return false; }
    settled.set(who, as);
    return true;
  };
  const out = (who        , at             , how            , by           , bit     ) => {
    if (settle(who, 'out', bit)) play.outs.push({ runner: who, at, how, by, touch: play.fielders.length - 1 });
  };

  /** Fielding inside parentheses: 63, E5, 7E4, 5/INT. "made" is true if it retired somebody. */
  const fielding = (bit     )                                          => {
    const [credit, ...mods] = split(bit, '/').map(b => ({ ...b, text: softened(b.text) }));
    const m = /^([1-9U]*)(?:E([1-9]))?$/.exec(credit.text);
    if (!m || !credit.text) return null;
    let how                 = null;
    for (const mod of mods) {
      if (/^TH[123H]?$/.test(mod.text)) how = 'throw';
      else if (/^[BR]?INT$/.test(mod.text)) how = 'interference';
      else if (mod.text === 'OBS') how = 'obstruction';
      else if (!HIT_AND_ZONE.test(mod.text) && !FLAGS.has(mod.text)) { reject(mod, 'not a modifier in Retrosheet\'s list'); }
    }
    const by = digits(m[1]);
    by.forEach(touch);
    if (m[2]) misplay(Number(m[2]), how, by.length > 0);
    return { by, made: !m[2] };
  };
  const misplay = (by         , how                , thrownTo = false) => {
    const had = how === null || how === 'throw', before = play.fielders.lastIndexOf(by);
    play.errors.push({ by, how, touch: !had ? null : before >= 0 && !thrownTo ? before : touch(by) });
  };

  /** SB2, CS2(26), PO1(E3), POCS2(1361), WP, PB, E2 ... */
  const running = (bit     )               => {
    const read = params(bit);
    const m = read && /^(POCS|SB|CS|PO)([123H])$/.exec(softened(read.head));
    if (!read) { reject(bit, 'the parentheses do not match'); return null; }
    if (!m) {
      const name = softened(read.head);
      const error = /^E([1-9])$/.exec(name);
      if (error) { misplay(Number(error[1]), null); return { kind: 'error' }; }
      if (['WP', 'PB', 'OA', 'DI'].includes(name)) return { kind: SIMPLE[name] };
      reject(bit, 'not an event in Retrosheet\'s list');
      return null;
    }
    const kind = RUNNING[m[1]], to = base(m[2]);
    const who = m[1] === 'PO' ? to           : previous(to);
    if (to === 'H' && m[1] === 'PO' || to === 1 && m[1] !== 'PO') { reject(bit, `no such base for a ${kind}`); return null; }
    let made                   = null, missed = false;
    const notes                = {};
    for (const p of read.list) {
      if (note(p.text, notes)) continue;
      const f = fielding(p);
      if (!f) { reject(p, 'not a fielding credit'); continue; }
      if (f.made) made = f.by; else missed = true;
    }
    if (explicit.has(who)) return { kind, base: to };
    if (m[1] === 'SB' || missed && !made && m[1] !== 'PO') { settle(who, 'safe', bit); play.moves.push({ from: who, to, ...notes }); }
    else if (made || !missed) out(who, to, 'base', made ?? [], bit);
    return { kind, base: to };
  };
  const note = (text        , notes               )          => {
    if (text === 'UR') notes.unearned = true;
    else if (text === 'RBI') notes.rbi = true;
    else if (text === 'NR' || text === 'NORBI') notes.rbi = false;
    else return text === 'TUR';
    return true;
  };

  // The three parts: basic play, modifiers after "/", advances after "."
  const [front, tail] = split({ text: code, at: 0 }, '.', 2);
  const [basic, ...mods] = split(front, '/');
  const [head, ...plus] = split({ text: softened(basic.text), at: basic.at }, '+');

  // An advance that is written out beats the one that goes without saying: S8.B-2, K+WP.B-1, CS2(2E4).1-3.
  const advances = tail ? split(tail, ';') : [];
  const explicit = new Set(advances.map(b => runner(b.text[0])));

  let throwing = false;
  for (const raw of mods) {
    const text = softened(raw.text), m = HIT_AND_ZONE.exec(text);
    if (FLAGS.has(text)) play.flags.push(text);
    else if (/^TH[123H]?$/.test(text)) throwing = true;
    else if (/^R\d+$/.test(text)) play.flags.push(text);          // relay throw, no out made
    else if (/^E[1-9]$/.test(text)) { if (head.text !== 'C') misplay(Number(text[1]), null); else misplay(Number(text[1]), 'interference'); }
    else if (m && text) {
      if (m[1]) play.bunt = true;
      if (m[2]) play.hit = HITS[m[2]]; else if (m[1]) play.hit = 'ground';   // Retrosheet's own CSV reads /B as a bunted ground ball
      if (m[3]) play.zone = m[3];
    } else reject(raw, 'not a modifier in Retrosheet\'s list');
  }
  if (play.flags.includes('SH')) play.bunt = true;

  const text = head.text;
  let m                        ;
  if (/^[1-9]/.test(text)) {
    play.endsTurn = true;
    if ((m = /^([1-9]+)E([1-9])$/.exec(text))) {
      play.kind = 'error';
      digits(m[1]).forEach(touch);
      misplay(Number(m[2]), throwing ? 'throw' : null, true);
    } else if (/^(?:[1-9]+\([B123]\))*[1-9]*$/.test(text)) {
      play.kind = 'out';
      const groups = [...text.matchAll(/([1-9]+)(?:\(([B123])\))?/g)];
      const inAir = play.hit !== null && play.hit !== 'ground' || play.flags.some(f => IN_THE_AIR.has(f));
      let batterFirst                        ;
      for (const [i, g] of groups.entries()) {
        const fielders = digits(g[1]), last = play.fielders.at(-1);
        const by = last === undefined || last === fielders[0] ? fielders : [last, ...fielders];
        fielders.forEach(touch);
        const who = g[2] ? runner(g[2]) : 'B';
        if (who === 'B') {
          const alone = by.length === 1;
          const how = alone && (inAir || play.hit === null && by[0] >= 7) ? 'caught'
            : !inAir && (!alone || play.hit === 'ground') ? 'base' : null;
          if (!explicit.has('B')) out('B', how === 'base' ? 1 : null, how, by, basic);
          if (i === 0) batterFirst = how;
        } else {
          // After a catch the runner is doubled off the base he left, unless the throw went to whoever looks after the next one: 9(B)2(3).
          // On a ground ball he is out at the next one.
          const ahead = by.length > 1 && by.at(-1) === ({ 1: 6, 2: 5, 3: 2 }                           )[who];
          const at = batterFirst === undefined || batterFirst === 'base' || batterFirst === 'caught' && ahead ? next(who) : batterFirst === 'caught' ? who         : null;
          out(who, at, at ? 'base' : null, by, basic);
        }
      }
    } else reject(head, 'not a fielding play in Retrosheet\'s form');
  } else if ((m = /^K([1-9U]*)$/.exec(text))) {
    play.kind = 'strikeout';
    play.endsTurn = true;
    if (!explicit.has('B')) {
      const by = m[1] ? digits(m[1]) : [2];                      // by rule a plain strikeout is credited to the catcher
      by.forEach(touch);
      out('B', by.length > 1 ? 1 : null, 'strikes', by, basic);
    } else digits(m[1]).forEach(touch);
  } else if ((m = /^(HR|DGR|FC|[SDTH])([1-9U]*)$/.exec(text))) {
    play.kind = LETTER[m[1]];
    play.endsTurn = true;
    if (m[1] === 'DGR') play.flags.push('DGR');
    digits(m[2]).forEach(touch);
  } else if ((m = /^(FL)?E([1-9])$/.exec(text))) {
    play.kind = m[1] ? 'foul error' : 'error';
    play.endsTurn = !m[1];
    misplay(Number(m[2]), throwing ? 'throw' : play.flags.includes('OBS') ? 'obstruction' : play.flags.includes('INT') ? 'interference' : null);
  } else if (Object.hasOwn(SIMPLE, text)) {
    play.kind = SIMPLE[text];
    play.endsTurn = play.kind in REACHES;
    if (text === 'C' && !play.errors.length) reject(basic, 'C needs the fielder charged, as in C/E2');
  } else if (/^(POCS|SB|CS|PO)/.test(text)) {
    for (const [i, bit] of split(head, ';').entries()) {
      const extra = running(bit);
      if (!extra) continue;
      if (i === 0) { play.kind = extra.kind; play.base = extra.base ?? null; } else play.also.push(extra);
    }
  } else reject(text ? head : { text: code, at: 0 }, text ? 'not an event in Retrosheet\'s list' : 'there is no play here');
  for (const bit of plus) for (const one of split(bit, ';')) { const extra = running(one); if (extra) play.also.push(extra); }

  for (const bit of advances) {
    const read = params(bit), a = read && /^([B123])([-X])([123H])$/.exec(softened(read.head));
    if (!a) { reject(bit, read ? 'not a runner\'s advance such as 1-3 or 2XH' : 'the parentheses do not match'); continue; }
    const from = runner(a[1]), to = base(a[3]);
    const move       = { from, to };
    let by                   = null, missed = false;
    for (const p of read.list) {
      const t = softened(p.text), nested = params(p);
      if (note(t, move) || /^TH[123H]?$/.test(t)) continue;
      if (t === 'WP' || t === 'PB') { play.also.push({ kind: SIMPLE[t] }); continue; }
      const run = nested && /^(SB|CS|PO|POCS)([123H])$/.exec(nested.head);
      if (run) play.also.push({ kind: RUNNING[run[1]], base: base(run[2]) });
      for (const credit of run ? nested.list : [p]) {
        const f = fielding(credit);
        if (!f) reject(credit, 'not a fielding credit');
        else if (f.made) by = f.by; else missed = true;
      }
    }
    // An error inside the only fielding credit means the out was not made; a separate one does not undo it.
    if (a[2] === 'X' && (by || !missed)) {
      out(from, to, 'base', by ?? [], bit);
    } else if (settle(from, 'safe', bit) && from !== to) play.moves.push(move);
  }

  const reached = REACHES[play.kind] ?? (play.kind === 'out' ? 1 : undefined);
  if (reached && !settled.has('B')) {
    play.moves.push({ from: 'B', to: reached });
    settled.set('B', 'safe');
  }
  // 5(2)/FO: a force at third proves that a runner on first had to go to second. Some files leave that unwritten.
  // Without FO or GDP it proves nothing: in 54(1)2(3)/DP the runner from third was not forced.
  if (play.kind === 'out' && settled.get('B') === 'safe' && play.flags.some(f => ['FO', 'GDP', 'BGDP', 'GTP'].includes(f))) {
    const lead = Math.max(0, ...play.outs.filter(o => o.runner !== 'B' && o.at === next(o.runner) && o.how === 'base' && !explicit.has(o.runner)).map(o => o.runner          ));
    for (let b = lead - 1; b > 0; b--) if (!settled.has(b          )) {
      play.moves.push({ from: b          , to: b + 1         });
      settled.set(b          , 'safe');
    }
  }
  play.needs = ([1, 2, 3]         ).filter(b => settled.has(b));

  if (!unread.length) return play;
  const first = unread.sort((a, b) => a.at - b.at)[0];
  const usable = play.kind !== 'no play' || text === 'NP';
  return { ok: false, code, part: first.text, at: first.at, why: first.why, read: usable ? play : null };
}

