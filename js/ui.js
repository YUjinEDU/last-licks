// Modular overlay UI for Records, Skills/Cosmetics, Online PvP Lobby, Leaderboard, and Account.
import { W } from './lang.js';
import * as net from './net.js';
import * as pvpClient from './pvpClient.js';
import { START_MMR, tierFor } from './rank.js';
import { DAILY_MISSIONS, TITLES, battingAvg, claimDailyMission, unlockedTitles } from './records.js';
import { COSMETICS, SKILLS, STADIUM_THEMES } from './skills.js';

const $ = (id) => document.getElementById(id);

export function createPanel({ getRecords, setRecords, onAuthChange }) {
  const panel = $('panel');
  const titleEl = $('panel-title');
  const bodyEl = $('panel-body');
  let rankMode = 'ranked';
  let rankPeriod = 'season';
  let pvpWaiting = null; // null | { kind: 'queue' } | { kind: 'room', code }

  const close = () => { panel.hidden = true; };
  $('panel-close').onclick = () => {
    if (pvpWaiting?.kind === 'queue') pvpClient.sendPvp({ type: 'queue_leave' });
    if (pvpWaiting?.kind === 'room') pvpClient.sendPvp({ type: 'room_leave' });
    pvpWaiting = null;
    close();
  };

  pvpClient.onPvpMessage((msg) => {
    if (msg.type === 'room_created') {
      pvpWaiting = { kind: 'room', code: msg.code };
      if (!panel.hidden) showPvp();
    } else if (msg.type === 'queue_joined') {
      pvpWaiting = { kind: 'queue' };
      if (!panel.hidden) showPvp();
    } else if (msg.type === 'room_left' || msg.type === 'queue_left' || msg.type === 'match_start' || msg.type === 'ws_closed') {
      pvpWaiting = null;
      if (msg.type === 'match_start') close();
    }
  });

  function open(title, renderFn) {
    titleEl.textContent = title;
    bodyEl.replaceChildren();
    renderFn(bodyEl);
    panel.hidden = false;
  }

  function showStats() {
    const rec = getRecords();
    open(W.statsTitle, (root) => {
      const grid = document.createElement('div');
      grid.className = 'stat-grid';
      const items = [
        [W.statPoints, W.points(rec.points)],
        [W.statGames, String(rec.games)],
        [W.statWinLoss, `${rec.wins} / ${rec.losses}`],
        [W.statAvg, battingAvg(rec)],
        [W.statHR, String(rec.homers)],
        [W.statK, String(rec.strikeouts)],
        [W.statBB, String(rec.walks)],
        [W.bats, W.batBest(rec.batBest)],
        [W.pitches, W.pitchBest(rec.pitchBest)],
      ];
      for (const [label, val] of items) {
        const cell = document.createElement('div');
        cell.className = 'stat-cell';
        const sm = document.createElement('small');
        sm.textContent = label;
        const b = document.createElement('b');
        b.textContent = val;
        cell.append(sm, b);
        grid.append(cell);
      }
      root.append(grid);

      // Daily Missions
      const mh = document.createElement('p');
      mh.className = 'section-h';
      mh.textContent = W.missionsTitle;
      root.append(mh);
      for (const m of DAILY_MISSIONS) {
        const cur = Math.min(m.goal, rec.daily?.[m.field] ?? 0);
        const done = cur >= m.goal;
        const claimed = rec.daily?.claimed?.includes(m.id);
        const row = document.createElement('div');
        row.className = 'mission-row';
        const txt = document.createElement('span');
        txt.textContent = `${W.missionText[m.id]} (${cur}/${m.goal}) · +${m.reward}P`;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = claimed ? W.claimed : W.claimBtn;
        btn.disabled = !done || claimed;
        btn.onclick = () => {
          const res = claimDailyMission(getRecords(), m.id);
          if (res.ok) {
            setRecords(res.next);
            net.syncRecords(res.next).catch(() => {});
            showStats();
          }
        };
        row.append(txt, btn);
        root.append(row);
      }

      // Titles (칭호)
      const th = document.createElement('p');
      th.className = 'section-h';
      th.textContent = W.titlesTitle;
      const trow = document.createElement('div');
      trow.className = 'title-row';
      const unlocked = new Set(unlockedTitles(rec));
      for (const t of TITLES) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'title-chip' + (rec.title === t.id ? ' on' : '');
        btn.textContent = W.titleName[t.id];
        btn.disabled = !unlocked.has(t.id);
        btn.onclick = () => {
          const next = { ...getRecords(), title: t.id, updatedAt: Date.now() };
          setRecords(next);
          net.syncRecords(next).catch(() => {});
          showStats();
        };
        trow.append(btn);
      }
      root.append(th, trow);
    });
  }

  function showSkills() {
    const rec = getRecords();
    const persist = (next) => {
      setRecords(next);
      net.syncRecords(next).catch(() => {});
      showSkills();
    };
    open(W.skillsTitle, (root) => {
      const renderRole = (role, heading) => {
        const h = document.createElement('p');
        h.className = 'section-h';
        h.textContent = heading;
        const grid = document.createElement('div');
        grid.className = 'skill-grid';
        for (const sk of Object.values(SKILLS).filter((s) => s.role === role)) {
          const unlocked = rec.unlockedSkills.includes(sk.id);
          const active = rec.loadout[role] === sk.id;
          const card = document.createElement('div');
          card.className = 'skill-card' + (active ? ' active' : '');
          const thumb = document.createElement('div');
          thumb.className = 'skill-thumb';
          thumb.style.background = sk.bg;
          thumb.innerHTML = sk.svg;
          const body = document.createElement('div');
          body.className = 'skill-body';
          const b = document.createElement('b');
          b.textContent = W.skillName[sk.id];
          const sm = document.createElement('small');
          sm.textContent = W.skillDesc[sk.id];
          const btn = document.createElement('button');
          btn.type = 'button';
          if (active) {
            btn.className = 'on';
            btn.textContent = W.equipped;
            btn.disabled = true;
          } else if (unlocked) {
            btn.textContent = W.equip;
            btn.onclick = () => persist({ ...rec, loadout: { ...rec.loadout, [role]: sk.id }, updatedAt: Date.now() });
          } else {
            btn.textContent = W.unlock(sk.cost);
            btn.disabled = rec.points < sk.cost;
            btn.onclick = () => {
              if (rec.points < sk.cost) return;
              persist({
                ...rec,
                points: rec.points - sk.cost,
                unlockedSkills: [...rec.unlockedSkills, sk.id],
                loadout: { ...rec.loadout, [role]: sk.id },
                updatedAt: Date.now(),
              });
            };
          }
          body.append(b, sm, btn);
          card.append(thumb, body);
          grid.append(card);
        }
        root.append(h, grid);
      };

      renderRole('bat', W.batSkills);
      renderRole('pitch', W.pitchSkills);

      const ch = document.createElement('p');
      ch.className = 'section-h';
      ch.textContent = W.cosmeticsTitle;
      const row = document.createElement('div');
      row.className = 'swatch-row';
      for (const c of Object.values(COSMETICS)) {
        const unlocked = rec.unlockedCosmetics.includes(c.id);
        const active = rec.batTheme === c.id;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'swatch' + (active ? ' active' : '');
        const dot = document.createElement('i');
        dot.style.background = c.color || '#bf241b';
        btn.append(dot, document.createTextNode(unlocked ? W.cosmeticName[c.id] : `${W.cosmeticName[c.id]} (${c.cost}P)`));
        btn.disabled = !unlocked && rec.points < c.cost;
        btn.onclick = () => {
          if (unlocked) {
            persist({ ...rec, batTheme: c.id, updatedAt: Date.now() });
          } else if (rec.points >= c.cost) {
            persist({
              ...rec,
              points: rec.points - c.cost,
              unlockedCosmetics: [...rec.unlockedCosmetics, c.id],
              batTheme: c.id,
              updatedAt: Date.now(),
            });
          }
        };
        row.append(btn);
      }
      const sh = document.createElement('p');
      sh.className = 'section-h';
      sh.textContent = W.stadiumTitle;
      const srow = document.createElement('div');
      srow.className = 'swatch-row';
      for (const st of Object.values(STADIUM_THEMES)) {
        const unlocked = (rec.unlockedStadiums ?? ['day']).includes(st.id);
        const active = (rec.stadiumTheme ?? 'day') === st.id;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'swatch' + (active ? ' active' : '');
        const dot = document.createElement('i');
        dot.style.background = st.id === 'night' ? '#0f1c2e' : '#dbe7d2';
        btn.append(dot, document.createTextNode(unlocked ? W.stadiumName[st.id] : `${W.stadiumName[st.id]} (${st.cost}P)`));
        btn.disabled = !unlocked && rec.points < st.cost;
        btn.onclick = () => {
          if (unlocked) {
            persist({ ...rec, stadiumTheme: st.id, updatedAt: Date.now() });
          } else if (rec.points >= st.cost) {
            persist({
              ...rec,
              points: rec.points - st.cost,
              unlockedStadiums: [...(rec.unlockedStadiums ?? ['day']), st.id],
              stadiumTheme: st.id,
              updatedAt: Date.now(),
            });
          }
        };
        srow.append(btn);
      }

      const note = document.createElement('p');
      note.className = 'fair-note';
      note.textContent = W.fairNote;
      root.append(ch, row, sh, srow, note);
    });
  }

  function showPvp() {
    const st = net.getState();
    const rec = getRecords();
    const mmr = rec.ranked?.mmr ?? START_MMR;
    const tier = tierFor(mmr);

    open(W.pvpTitle, (root) => {
      if (!st.online) {
        const p = document.createElement('p');
        p.className = 'panel-msg';
        p.textContent = W.rankOffline;
        root.append(p);
        return;
      }

      const box = document.createElement('div');
      box.className = 'pvp-box';
      const errEl = document.createElement('p');
      errEl.className = 'auth-err';

      // Tier badge summary
      const tierLine = document.createElement('p');
      const pill = document.createElement('span');
      pill.className = 'tier-pill';
      pill.style.background = tier.color;
      pill.textContent = W.tierName[tier.id];
      tierLine.append(pill, document.createTextNode(`${mmr} MMR · ${rec.ranked?.wins ?? 0}W ${rec.ranked?.losses ?? 0}L`));
      box.append(tierLine);

      if (pvpWaiting) {
        const msg = document.createElement('p');
        msg.className = 'panel-msg';
        msg.textContent = pvpWaiting.kind === 'room' ? W.roomWaiting(pvpWaiting.code) : W.queueWaiting;
        box.append(msg);
        if (pvpWaiting.kind === 'room') {
          const copyBtn = document.createElement('button');
          copyBtn.type = 'button';
          copyBtn.className = 'pvp-cta';
          copyBtn.style.background = 'var(--ink)';
          copyBtn.textContent = W.copyInvite;
          copyBtn.onclick = async () => {
            const url = `${location.origin}${location.pathname}?room=${pvpWaiting.code}`;
            try { await navigator.clipboard.writeText(url); copyBtn.textContent = W.inviteCopied; } catch { prompt(W.copyInvite, url); }
          };
          box.append(copyBtn);
        }
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'pvp-cta';
        cancel.textContent = W.cancelWait;
        cancel.onclick = () => {
          pvpClient.sendPvp({ type: pvpWaiting.kind === 'room' ? 'room_leave' : 'queue_leave' });
          pvpWaiting = null;
          showPvp();
        };
        box.append(cancel);
        root.append(box);
        return;
      }

      const ensureConnected = async () => {
        if (!net.getState().signedIn) {
          errEl.textContent = W.pvpNeedLogin;
          return false;
        }
        await net.syncRecords(getRecords()).catch(() => {});
        await pvpClient.connectPvp();
        return true;
      };

      const rankedBtn = document.createElement('button');
      rankedBtn.type = 'button';
      rankedBtn.className = 'pvp-cta';
      rankedBtn.innerHTML = `${W.rankedBtn}<small>${W.rankedDesc}</small>`;
      rankedBtn.onclick = async () => {
        errEl.textContent = '';
        try {
          if (!(await ensureConnected())) return;
          pvpClient.sendPvp({ type: 'queue_join' });
        } catch {
          errEl.textContent = W.rankOffline;
        }
      };

      const fh = document.createElement('p');
      fh.className = 'section-h';
      fh.textContent = W.friendlyTitle;

      const createBtn = document.createElement('button');
      createBtn.type = 'button';
      createBtn.className = 'pvp-cta';
      createBtn.style.background = 'var(--ink)';
      createBtn.textContent = W.createRoom;
      createBtn.onclick = async () => {
        errEl.textContent = '';
        try {
          if (!(await ensureConnected())) return;
          pvpClient.sendPvp({ type: 'room_create' });
        } catch {
          errEl.textContent = W.rankOffline;
        }
      };

      const joinRow = document.createElement('div');
      joinRow.className = 'pvp-row';
      const codeInput = document.createElement('input');
      codeInput.maxLength = 6;
      codeInput.placeholder = W.roomCodePh;
      const joinBtn = document.createElement('button');
      joinBtn.type = 'button';
      joinBtn.textContent = W.joinRoom;
      joinBtn.onclick = async () => {
        errEl.textContent = '';
        const code = codeInput.value.trim().toUpperCase();
        if (code.length < 4) { errEl.textContent = W.pvpRoomErr; return; }
        try {
          if (!(await ensureConnected())) return;
          pvpClient.sendPvp({ type: 'room_join', code });
        } catch {
          errEl.textContent = W.rankOffline;
        }
      };
      joinRow.append(codeInput, joinBtn);

      box.append(rankedBtn, fh, createBtn, joinRow, errEl);

      // Recent PvP Match History
      const hh = document.createElement('p');
      hh.className = 'section-h';
      hh.textContent = W.historyTitle;
      const hBox = document.createElement('div');
      box.append(hh, hBox);
      if (st.signedIn) {
        net.getMatchHistory(10).then(({ items }) => {
          hBox.replaceChildren();
          if (!items?.length) {
            const p = document.createElement('p');
            p.className = 'panel-msg';
            p.textContent = W.historyEmpty;
            hBox.append(p);
            return;
          }
          const ul = document.createElement('ul');
          ul.className = 'hist-list';
          const myUid = st.user?.uid;
          for (const it of items) {
            const li = document.createElement('li');
            const won = it.winnerUid === myUid;
            const meP = it.players.find((p) => p.uid === myUid) ?? it.players[0];
            const opP = it.players.find((p) => p.uid !== myUid) ?? it.players[1];
            const left = document.createElement('span');
            left.textContent = `${it.mode === 'ranked' ? '🏆 ' : ''}vs ${opP?.nickname || '?'}`;
            const right = document.createElement('span');
            right.className = won ? 'hist-win' : 'hist-loss';
            const delta = it.elo ? ` (${won ? '+' + it.elo.gain : '-' + it.elo.loss})` : '';
            right.textContent = `${meP?.score ?? 0}:${opP?.score ?? 0} ${won ? 'W' : 'L'}${delta}`;
            li.append(left, right);
            ul.append(li);
          }
          hBox.append(ul);
        }).catch(() => {});
      } else {
        const p = document.createElement('p');
        p.className = 'panel-msg';
        p.textContent = W.historyEmpty;
        hBox.append(p);
      }

      root.append(box);
    });
  }

  function showLeaderboard() {
    open(W.rankTitle, (root) => {
      const modeBar = document.createElement('div');
      modeBar.className = 'seg';
      for (const [m, label] of [['ranked', W.rankedTab], ['bat', W.bats], ['pitch', W.pitches]]) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = label;
        btn.ariaPressed = String(rankMode === m);
        btn.onclick = () => {
          rankMode = m;
          rankPeriod = m === 'ranked' ? 'season' : 'week';
          showLeaderboard();
        };
        modeBar.append(btn);
      }

      root.append(modeBar);

      if (rankMode !== 'ranked') {
        const periodBar = document.createElement('div');
        periodBar.className = 'seg';
        for (const [p, label] of [['daily', W.today], ['week', W.week], ['all', W.allTime]]) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.textContent = label;
          btn.ariaPressed = String(rankPeriod === p);
          btn.onclick = () => { rankPeriod = p; showLeaderboard(); };
          periodBar.append(btn);
        }
        root.append(periodBar);
      }

      const container = document.createElement('div');
      root.append(container);

      const st = net.getState();
      if (!st.online) {
        const p = document.createElement('p');
        p.className = 'panel-msg';
        p.textContent = W.rankOffline;
        container.append(p);
        return;
      }

      const loading = document.createElement('p');
      loading.className = 'panel-msg';
      loading.textContent = '…';
      container.append(loading);

      net.getLeaderboard(rankMode, rankPeriod).then((data) => {
        container.replaceChildren();
        if (!data.entries?.length) {
          const p = document.createElement('p');
          p.className = 'panel-msg';
          p.textContent = W.rankEmpty;
          container.append(p);
          return;
        }
        const ol = document.createElement('ol');
        ol.className = 'rank-list';
        for (const e of data.entries) {
          const li = document.createElement('li');
          const rk = document.createElement('span');
          rk.className = 'rk';
          rk.textContent = `#${e.rank}`;
          const nm = document.createElement('span');
          nm.className = 'nm';
          if (rankMode === 'ranked') {
            const t = tierFor(e.mmr);
            const pill = document.createElement('span');
            pill.className = 'tier-pill';
            pill.style.background = t.color;
            pill.textContent = W.tierName[t.id];
            nm.append(pill, document.createTextNode(e.nickname));
          } else {
            nm.textContent = e.nickname;
          }
          const sc = document.createElement('span');
          sc.className = 'sc';
          sc.textContent = rankMode === 'ranked'
            ? `${e.mmr} (${e.wins}W ${e.losses}L)`
            : rankMode === 'bat'
              ? W.score(e.score)
              : `${e.score} (${W.pitchesShort(e.pitches)})`;
          li.append(rk, nm, sc);
          ol.append(li);
        }
        container.append(ol);
      }).catch(() => {
        container.replaceChildren();
        const p = document.createElement('p');
        p.className = 'panel-msg';
        p.textContent = W.rankOffline;
        container.append(p);
      });
    });
  }

  function showAccount() {
    const st = net.getState();
    open(W.accountTitle, (root) => {
      if (!st.online) {
        const p = document.createElement('p');
        p.className = 'panel-msg';
        p.textContent = W.rankOffline;
        root.append(p);
        return;
      }

      const form = document.createElement('div');
      form.className = 'auth-form';
      const errEl = document.createElement('p');
      errEl.className = 'auth-err';

      if (!st.signedIn) {
        const nickLabel = document.createElement('label');
        nickLabel.textContent = W.nicknameLabel;
        const nickInput = document.createElement('input');
        nickInput.maxLength = 16;
        nickInput.placeholder = 'Player';

        const actions = document.createElement('div');
        actions.className = 'auth-actions';
        const loginBtn = document.createElement('button');
        loginBtn.type = 'button';
        loginBtn.className = 'primary';
        loginBtn.textContent = st.authMode === 'firebase' ? W.signInGoogle : W.signInDev;
        loginBtn.onclick = async () => {
          errEl.textContent = '';
          try {
            await net.signIn({ nickname: nickInput.value.trim() });
            const synced = await net.syncRecords(getRecords());
            if (synced) setRecords(synced);
            onAuthChange?.();
            showAccount();
          } catch (e) {
            errEl.textContent = e.message?.includes('nickname') ? W.nickError : W.rankOffline;
          }
        };
        actions.append(loginBtn);
        if (st.authMode === 'dev') form.append(nickLabel, nickInput);
        form.append(actions, errEl);
        root.append(form);
        return;
      }

      const nickLabel = document.createElement('label');
      nickLabel.textContent = W.nicknameLabel;
      const nickInput = document.createElement('input');
      nickInput.maxLength = 16;
      nickInput.value = st.user?.nickname || '';

      const actions = document.createElement('div');
      actions.className = 'auth-actions';

      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'primary';
      saveBtn.textContent = W.saveBtn;
      saveBtn.onclick = async () => {
        errEl.textContent = '';
        try {
          await net.updateNickname(nickInput.value.trim());
          onAuthChange?.();
          close();
        } catch {
          errEl.textContent = W.nickError;
        }
      };

      const outBtn = document.createElement('button');
      outBtn.type = 'button';
      outBtn.textContent = W.signOutBtn;
      outBtn.onclick = async () => {
        await net.signOut();
        onAuthChange?.();
        close();
      };

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'danger';
      delBtn.textContent = W.deleteBtn;
      delBtn.onclick = async () => {
        if (!confirm(W.deleteConfirm)) return;
        await net.deleteAccount();
        onAuthChange?.();
        close();
      };

      actions.append(saveBtn, outBtn, delBtn);
      form.append(nickLabel, nickInput, actions, errEl);
      root.append(form);
    });
  }

  async function joinRoomByCode(code) {
    const clean = String(code || '').trim().toUpperCase();
    if (clean.length < 4) return;
    if (!net.getState().online) return;
    if (!net.getState().signedIn) {
      showPvp();
      return;
    }
    try {
      await net.syncRecords(getRecords()).catch(() => {});
      await pvpClient.connectPvp();
      pvpClient.sendPvp({ type: 'room_join', code: clean });
    } catch {
      showPvp();
    }
  }

  return { showStats, showSkills, showPvp, showLeaderboard, showAccount, joinRoomByCode, close, isOpen: () => !panel.hidden };
}
