// Modular overlay UI for Records, Skills/Cosmetics, Online PvP Lobby, Leaderboard, and Account.
import { W } from './lang.js';
import * as net from './net.js';
import * as pvpClient from './pvpClient.js';
import { START_MMR, tierFor } from './rank.js';
import { DAILY_MISSIONS, TITLES, battingAvg, claimDailyMission, todayKey, unlockedTitles } from './records.js';
import { COSMETICS, SKILLS, STADIUM_THEMES } from './skills.js';

const $ = (id) => document.getElementById(id);

export function createPanel({ getRecords, setRecords, onAuthChange, isInGame = () => false }) {
  const panel = $('panel');
  const titleEl = $('panel-title');
  const bodyEl = $('panel-body');
  let rankMode = 'ranked';
  let rankPeriod = 'season';
  let pvpTab = 'match'; // 'match' | 'online'
  let pvpWaiting = null; // null | { kind: 'queue' } | { kind: 'room', code }
  let activePrep = null;
  let prepAutoDeadline = 0;
  let leavingPrepId = null;
  let prepAutoInterval = null;
  let onlineUsers = [];
  let outgoingChallenge = null; // null | { inviteId, to }
  let incomingChallenge = null; // null | { inviteId, from }
  let currentView = null; // 'stats' | 'skills' | 'pvp' | 'prep' | 'profile' | 'rank' | 'account'
  let pvpErrEl = null;
  let onlineTabBtnEl = null;
  let onlineListBoxEl = null;
  let onlineListRenderFn = null;
  let profileReqUid = null;
  let profileStatusRefreshFn = null;
  let pendingToastAccept = false;

  const stopPrepCountdown = () => {
    if (prepAutoInterval) { clearInterval(prepAutoInterval); prepAutoInterval = null; }
  };

  function renderChallengeToast() {
    const el = $('challenge-toast');
    if (!el) return;
    if (!incomingChallenge || isInGame()) {
      el.hidden = true;
      el.replaceChildren();
      return;
    }
    const { inviteId, from } = incomingChallenge;
    const t = tierFor(from.mmr ?? START_MMR);
    const pill = document.createElement('span');
    pill.className = 'tier-pill';
    pill.style.background = t.color;
    pill.textContent = W.tierName[t.id];
    const b = document.createElement('b');
    b.textContent = W.challengeIncoming(from.nickname);
    const acc = document.createElement('button');
    acc.type = 'button';
    acc.className = 'acc';
    acc.textContent = W.challengeAccept;
    acc.onclick = () => {
      incomingChallenge = null;
      pendingToastAccept = true;
      renderChallengeToast();
      pvpClient.sendPvp({ type: 'challenge_respond', inviteId, accept: true });
    };
    const dec = document.createElement('button');
    dec.type = 'button';
    dec.className = 'dec';
    dec.textContent = W.challengeDecline;
    dec.onclick = () => {
      incomingChallenge = null;
      renderChallengeToast();
      pvpClient.sendPvp({ type: 'challenge_respond', inviteId, accept: false });
    };
    el.replaceChildren(pill, b, acc, dec);
    el.hidden = false;
  }

  let lastFocus = null, lbReqSeq = 0, histReqSeq = 0;
  const close = ({ keepWait = false, clearToast = false } = {}) => {
    stopPrepCountdown();
    if (clearToast && incomingChallenge) {
      pvpClient.sendPvp({ type: 'challenge_respond', inviteId: incomingChallenge.inviteId, accept: false });
      incomingChallenge = null;
      renderChallengeToast();
    }
    const leavingPvpPanel = currentView === 'pvp' || currentView === 'prep' || clearToast;
    if (!keepWait && leavingPvpPanel) {
      if (pvpWaiting) {
        if (pvpWaiting.kind === 'queue') pvpClient.sendPvp({ type: 'queue_leave' });
        if (pvpWaiting.kind === 'room') pvpClient.sendPvp({ type: 'room_leave' });
        pvpWaiting = null;
      }
      if (outgoingChallenge) {
        pvpClient.sendPvp({ type: 'challenge_cancel', inviteId: outgoingChallenge.inviteId });
        outgoingChallenge = null;
      }
      if (activePrep) {
        leavingPrepId = activePrep.prepId;
        pvpClient.sendPvp({ type: 'prep_leave' });
        activePrep = null;
        prepAutoDeadline = 0;
      }
    }
    panel.hidden = true;
    currentView = null;
    pvpErrEl = null;
    onlineTabBtnEl = null;
    onlineListBoxEl = null;
    onlineListRenderFn = null;
    profileReqUid = null;
    profileStatusRefreshFn = null;
    if (lastFocus && typeof lastFocus.focus === 'function' && !isInGame()) {
      try { lastFocus.focus({ preventScroll: true }); } catch {}
    }
    lastFocus = null;
  };
  $('panel-close').onclick = () => close();

  let pendingInviteJoin = false;
  let profileBackFn = null;
  pvpClient.onPvpMessage((msg) => {
    if (msg.type === 'online_users') {
      onlineUsers = Array.isArray(msg.users) ? msg.users : [];
      if (!panel.hidden && currentView === 'pvp') {
        const myUid = net.getState().user?.uid;
        const othersCount = onlineUsers.filter((u) => u.uid !== myUid).length;
        if (onlineTabBtnEl) onlineTabBtnEl.textContent = W.pvpTabOnline(othersCount);
        if (pvpTab === 'online' && onlineListRenderFn) onlineListRenderFn();
      } else if (!panel.hidden && currentView === 'profile' && profileStatusRefreshFn) {
        profileStatusRefreshFn();
      }
    } else if (msg.type === 'profile_data' && msg.profile) {
      if (!panel.hidden && currentView === 'profile' && profileReqUid === msg.profile.uid) {
        renderProfile(msg.profile, profileBackFn);
      }
    } else if (msg.type === 'challenge_sent') {
      outgoingChallenge = { inviteId: msg.inviteId, to: msg.to };
      if (!panel.hidden && currentView === 'pvp') showPvp({ refreshOnline: false });
    } else if (msg.type === 'challenge_received') {
      if (isInGame()) {
        pvpClient.sendPvp({ type: 'challenge_respond', inviteId: msg.inviteId, accept: false });
        return;
      }
      incomingChallenge = { inviteId: msg.inviteId, from: msg.from };
      renderChallengeToast();
    } else if (msg.type === 'challenge_cancelled') {
      if (incomingChallenge?.inviteId === msg.inviteId) {
        incomingChallenge = null;
        renderChallengeToast();
      }
      if (outgoingChallenge?.inviteId === msg.inviteId) {
        outgoingChallenge = null;
        if (!panel.hidden && currentView === 'pvp') showPvp({ refreshOnline: false });
      }
    } else if (msg.type === 'challenge_declined') {
      if (outgoingChallenge?.inviteId === msg.inviteId) outgoingChallenge = null;
      if (!panel.hidden && currentView === 'pvp') {
        showPvp({ refreshOnline: false });
        if (pvpErrEl) pvpErrEl.textContent = W.challengeDeclined(msg.by);
      }
    } else if (msg.type === 'prep_start' || msg.type === 'prep_update') {
      if (msg.type === 'prep_update' && (!activePrep || msg.prep?.prepId !== activePrep.prepId || msg.prep?.prepId === leavingPrepId)) return;
      if (msg.type === 'prep_start' && isInGame()) {
        pvpClient.sendPvp({ type: 'prep_leave' });
        return;
      }
      if (msg.type === 'prep_start') {
        leavingPrepId = null;
        prepAutoDeadline = msg.prep?.autoRemainingMs ? Date.now() + msg.prep.autoRemainingMs : 0;
      }
      pvpWaiting = null;
      outgoingChallenge = null;
      incomingChallenge = null;
      pendingInviteJoin = false;
      pendingToastAccept = false;
      renderChallengeToast();
      activePrep = msg.prep;
      if (!isInGame()) showPrep(msg.prep);
    } else if (msg.type === 'prep_cancelled' || msg.type === 'prep_left') {
      const wasPrep = !!activePrep || currentView === 'prep';
      activePrep = null;
      prepAutoDeadline = 0;
      leavingPrepId = null;
      stopPrepCountdown();
      if (wasPrep && msg.type === 'prep_cancelled') {
        if (!isInGame()) {
          showPvp({ refreshOnline: false });
          if (pvpErrEl) pvpErrEl.textContent = W.prepCancelled;
        }
      } else if (msg.type === 'prep_left' && currentView === 'prep') {
        close({ keepWait: true });
      }
    } else if (msg.type === 'room_created') {
      if (panel.hidden || currentView !== 'pvp') {
        pvpClient.sendPvp({ type: 'room_leave' });
        return;
      }
      pvpWaiting = { kind: 'room', code: msg.code };
      showPvp({ refreshOnline: false });
    } else if (msg.type === 'queue_joined') {
      if (panel.hidden || currentView !== 'pvp') {
        pvpClient.sendPvp({ type: 'queue_leave' });
        return;
      }
      pvpWaiting = { kind: 'queue' };
      showPvp({ refreshOnline: false });
    } else if (msg.type === 'room_left' || msg.type === 'queue_left' || msg.type === 'match_start' || msg.type === 'match_rejoin' || msg.type === 'ws_closed') {
      const wasWaiting = !!pvpWaiting || !!activePrep || !!outgoingChallenge;
      pvpWaiting = null;
      outgoingChallenge = null;
      pendingInviteJoin = false;
      pendingToastAccept = false;
      if (msg.type === 'match_start' || msg.type === 'match_rejoin') {
        activePrep = null;
        prepAutoDeadline = 0;
        leavingPrepId = null;
        incomingChallenge = null;
        renderChallengeToast();
        close({ keepWait: true });
      } else if (msg.type === 'ws_closed') {
        activePrep = null;
        prepAutoDeadline = 0;
        onlineUsers = [];
        incomingChallenge = null;
        renderChallengeToast();
        stopPrepCountdown();
        if (!panel.hidden && currentView === 'profile' && profileBackFn) profileBackFn();
        else if (wasWaiting && !panel.hidden && (currentView === 'pvp' || currentView === 'prep')) showPvp({ refreshOnline: false });
      }
    } else if (msg.type === 'error') {
      const errMap = {
        room_not_found: W.pvpRoomErr,
        login_required: W.pvpNeedLogin,
        already_in_match: W.pvpAlreadyInMatch,
        player_busy: W.challengeBusy,
        player_offline: W.challengeOffline,
        invite_expired: W.challengeDeclined(null),
        internal_error: W.errInternal,
        invalid_target: W.errInvalidTarget,
      };
      const text = errMap[msg.code] || W.rankOffline;
      if (!panel.hidden && currentView === 'profile' && msg.code === 'not_found') {
        if (profileBackFn) profileBackFn();
        else close({ keepWait: true });
        return;
      }
      if (pendingInviteJoin || pendingToastAccept) {
        pendingInviteJoin = false;
        pendingToastAccept = false;
        showPvp({ refreshOnline: false });
      }
      if (pvpErrEl && !panel.hidden) pvpErrEl.textContent = text;
    }
  });

  function open(title, renderFn, viewId = null) {
    stopPrepCountdown();
    if (panel.hidden && document.activeElement && document.activeElement !== document.body) {
      lastFocus = document.activeElement;
    }
    currentView = viewId;
    pvpErrEl = null;
    onlineTabBtnEl = null;
    onlineListBoxEl = null;
    onlineListRenderFn = null;
    profileStatusRefreshFn = null;
    titleEl.textContent = title;
    bodyEl.replaceChildren();
    renderFn(bodyEl);
    panel.hidden = false;
    $('panel-close')?.focus({ preventScroll: true });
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

      // Daily Missions (check UTC date so stale yesterday progress never enables Claim)
      const mh = document.createElement('p');
      mh.className = 'section-h';
      mh.textContent = W.missionsTitle;
      root.append(mh);
      const isToday = rec.daily?.date === todayKey();
      for (const m of DAILY_MISSIONS) {
        const cur = isToday ? Math.min(m.goal, rec.daily?.[m.field] ?? 0) : 0;
        const done = cur >= m.goal;
        const claimed = isToday && rec.daily?.claimed?.includes(m.id);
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
            net.syncRecords(res.next).then((synced) => { if (synced) setRecords(synced); }).catch(() => {});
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
          net.syncRecords(next).then((synced) => { if (synced) setRecords(synced); }).catch(() => {});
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
      net.syncRecords(next).then((synced) => { if (synced) setRecords(synced); }).catch(() => {});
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

      const fh = document.createElement('p');
      fh.className = 'section-h';
      fh.textContent = W.pitchFormTitle;
      const hrow = document.createElement('div');
      hrow.className = 'swatch-row';
      for (const [id, lbl] of [['R', W.handR], ['L', W.handL]]) {
        const active = (rec.pitcherHand ?? 'R') === id;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'swatch' + (active ? ' active' : '');
        btn.textContent = lbl;
        btn.onclick = () => persist({ ...rec, pitcherHand: id, updatedAt: Date.now() });
        hrow.append(btn);
      }
      const arow = document.createElement('div');
      arow.className = 'swatch-row';
      for (const [id, lbl] of [['over', W.slotOver], ['three', W.slotThree], ['side', W.slotSide]]) {
        const active = (rec.pitcherSlot ?? 'three') === id;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'swatch' + (active ? ' active' : '');
        btn.textContent = lbl;
        btn.onclick = () => persist({ ...rec, pitcherSlot: id, updatedAt: Date.now() });
        arow.append(btn);
      }

      const note = document.createElement('p');
      note.className = 'fair-note';
      note.textContent = W.fairNote;
      root.append(fh, hrow, arow, ch, row, sh, srow, note);
    });
  }

  function renderProfile(profile, onBack) {
    const st = net.getState();
    const myUid = st.user?.uid;
    const t = tierFor(profile.mmr ?? START_MMR);
    const titleLabel = profile.title && profile.title !== 'rookie' && W.titleName[profile.title] ? `[${W.titleName[profile.title]}] ` : '';
    const liveEntry = onlineUsers.find((u) => u.uid === profile.uid);
    const statusKey = profile.status || liveEntry?.status || 'offline';

    open(W.profileTitle, (root) => {
      const head = document.createElement('div');
      head.className = 'profile-head';
      const left = document.createElement('div');
      const b = document.createElement('b');
      b.textContent = `${titleLabel}${profile.nickname}`;
      const sm = document.createElement('small');
      const pill = document.createElement('span');
      pill.className = 'tier-pill';
      pill.style.background = t.color;
      pill.textContent = W.tierName[t.id];
      sm.append(pill, document.createTextNode(`${profile.mmr} MMR · ${profile.rankedWins ?? 0}W ${profile.rankedLosses ?? 0}L`));
      left.append(b, sm);

      const right = document.createElement('span');
      right.className = 'online-sub';
      const dot = document.createElement('i');
      const statusTxt = document.createTextNode('');
      right.append(dot, statusTxt);
      head.append(left, right);
      root.append(head);

      const grid = document.createElement('div');
      grid.className = 'stat-grid';
      const items = [
        [W.statGames, String(profile.games ?? 0)],
        [W.statWinLoss, `${profile.wins ?? 0} / ${profile.losses ?? 0}`],
        [W.statAvg, profile.avg || '.000'],
        [W.statHR, String(profile.homers ?? 0)],
        [W.statK, String(profile.strikeouts ?? 0)],
        [W.profileBeaten, `${profile.beatenCount ?? 0}`],
        [W.bats, W.batBest(profile.batBest ?? 0)],
        [W.pitches, W.pitchBest(profile.pitchBest ?? 0)],
      ];
      for (const [label, val] of items) {
        const cell = document.createElement('div');
        cell.className = 'stat-cell';
        const s = document.createElement('small');
        s.textContent = label;
        const v = document.createElement('b');
        v.textContent = val;
        cell.append(s, v);
        grid.append(cell);
      }
      root.append(grid);

      if (profile.loadout) {
        const lh = document.createElement('p');
        lh.className = 'section-h';
        lh.textContent = W.profileLoadout;
        const ltxt = document.createElement('p');
        ltxt.style.fontSize = '14px';
        ltxt.style.fontWeight = '700';
        const batN = W.skillName[profile.loadout.bat] || profile.loadout.bat;
        const pitN = W.skillName[profile.loadout.pitch] || profile.loadout.pitch;
        ltxt.textContent = `⚾ ${batN}  ·  🔥 ${pitN}`;
        root.append(lh, ltxt);
      }

      if (profile.history?.length) {
        const hh = document.createElement('p');
        hh.className = 'section-h';
        hh.textContent = W.historyTitle;
        const ul = document.createElement('ul');
        ul.className = 'hist-list';
        for (const it of profile.history) {
          const li = document.createElement('li');
          const won = it.winnerUid === profile.uid;
          const meP = it.players.find((p) => p.uid === profile.uid) ?? it.players[0];
          const opP = it.players.find((p) => p.uid !== profile.uid) ?? it.players[1];
          const l = document.createElement('span');
          l.textContent = `${it.mode === 'ranked' ? '🏆 ' : ''}vs ${opP?.nickname || '?'}`;
          const r = document.createElement('span');
          r.className = won ? 'hist-win' : 'hist-loss';
          r.textContent = `${meP?.score ?? 0}:${opP?.score ?? 0} ${won ? 'W' : 'L'}`;
          li.append(l, r);
          ul.append(li);
        }
        root.append(hh, ul);
      }

      const actions = document.createElement('div');
      actions.className = 'profile-actions';
      if (onBack) {
        const back = document.createElement('button');
        back.type = 'button';
        back.textContent = W.backBtn;
        back.onclick = () => onBack();
        actions.append(back);
      }
      let chalBtn = null;
      if (st.signedIn && myUid && profile.uid !== myUid) {
        chalBtn = document.createElement('button');
        chalBtn.type = 'button';
        chalBtn.className = 'primary';
        chalBtn.textContent = W.challengeBtn;
        let chalBusy = false;
        chalBtn.onclick = async () => {
          if (chalBusy || chalBtn.disabled) return;
          chalBusy = true;
          try {
            await net.syncRecords(getRecords()).catch(() => {});
            if (panel.hidden || isInGame()) return;
            await pvpClient.connectPvp();
            if (panel.hidden || isInGame()) return;
            pvpTab = 'online';
            showPvp({ refreshOnline: false });
            pvpClient.sendPvp({ type: 'challenge_send', toUid: profile.uid });
          } catch {
            chalBusy = false;
          }
        };
        actions.append(chalBtn);
      }
      const applyLiveStatus = () => {
        const entry = onlineUsers.find((u) => u.uid === profile.uid);
        const curKey = entry ? entry.status : (onlineUsers.length ? 'offline' : statusKey);
        dot.className = `status-dot ${curKey}`;
        statusTxt.textContent = W.onlineStatus[curKey] || curKey;
        if (chalBtn) chalBtn.disabled = curKey !== 'lobby';
      };
      applyLiveStatus();
      profileStatusRefreshFn = applyLiveStatus;
      if (actions.children.length) root.append(actions);
    }, 'profile');
  }

  function showProfile(uid, onBack = null) {
    profileBackFn = onBack;
    profileReqUid = uid;
    open(W.profileTitle, (root) => {
      const p = document.createElement('p');
      p.className = 'panel-msg';
      p.textContent = '…';
      root.append(p);
      if (onBack) {
        const acts = document.createElement('div');
        acts.className = 'profile-actions';
        const back = document.createElement('button');
        back.type = 'button';
        back.textContent = W.backBtn;
        back.onclick = () => onBack();
        acts.append(back);
        root.append(acts);
      }
    }, 'profile');
    if (pvpClient.isConnected()) {
      pvpClient.sendPvp({ type: 'profile_get', uid });
    } else {
      net.getProfile(uid).then((prof) => {
        if (panel.hidden || currentView !== 'profile' || profileReqUid !== uid) return;
        if (prof) renderProfile(prof, onBack);
        else if (onBack) onBack();
      }).catch(() => {
        if (!panel.hidden && currentView === 'profile' && profileReqUid === uid && onBack) onBack();
      });
    }
  }

  function showPrep(prep) {
    const title = prep.mode === 'ranked' ? W.prepTitleRanked : W.prepTitleFriendly;
    open(title, (root) => {
      const note = document.createElement('p');
      note.className = 'prep-note';
      if (prep.mode === 'ranked') {
        const deadline = prepAutoDeadline || (Date.now() + (prep.autoRemainingMs ?? 12000));
        const updateNote = () => {
          const sec = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
          note.textContent = W.prepAutoNote(sec);
        };
        updateNote();
        prepAutoInterval = setInterval(updateNote, 300);
      } else {
        note.textContent = prep.isHost ? W.prepHostNote : W.prepGuestNote;
      }
      root.append(note);

      // VS Player cards
      const vs = document.createElement('div');
      vs.className = 'prep-vs';
      const [pHost, pGuest] = prep.players;
      const makeCard = (p, isHostSide) => {
        const card = document.createElement('div');
        card.className = 'prep-card' + (p.ready ? ' ready' : '');
        const t = tierFor(p.mmr ?? START_MMR);
        const pill = document.createElement('span');
        pill.className = 'tier-pill';
        pill.style.background = t.color;
        pill.style.alignSelf = 'center';
        pill.style.margin = '0';
        pill.textContent = `${W.tierName[t.id]} ${p.mmr}`;

        const nm = document.createElement('b');
        nm.textContent = `${p.nickname}${isHostSide && !prep.locked ? ` (${W.prepHostTag})` : ''}`;

        const order = document.createElement('span');
        order.className = 'prep-order';
        if (prep.rules.firstBat === 'random') order.textContent = W.prepBatRandom;
        else if ((prep.rules.firstBat === 'host') === isHostSide) order.textContent = W.prepBatFirst;
        else order.textContent = W.prepPitchFirst;

        const sk = document.createElement('small');
        const batN = W.skillName[p.loadout?.bat] || p.loadout?.bat || 'hawk';
        const pitN = W.skillName[p.loadout?.pitch] || p.loadout?.pitch || 'steel';
        sk.textContent = prep.rules.skills ? `${batN} · ${pitN}` : W.ruleOff;

        const rd = document.createElement('span');
        rd.className = 'prep-ready-tag';
        rd.textContent = p.ready ? W.prepReadyOn : W.prepReadyOff;

        card.append(pill, nm, order, sk, rd);
        return card;
      };
      const mid = document.createElement('div');
      mid.className = 'prep-vs-mid';
      mid.textContent = 'VS';
      vs.append(makeCard(pHost, true), mid, makeCard(pGuest, false));
      root.append(vs);

      // Rules configurator
      const rulesBox = document.createElement('div');
      rulesBox.className = 'prep-rules';
      const canEdit = prep.isHost && !prep.locked;
      const sendRule = (patch) => pvpClient.sendPvp({ type: 'prep_rules', ...prep.rules, ...patch });

      const addRuleRow = (label, options, curVal, onPick) => {
        const row = document.createElement('div');
        row.className = 'rule-row';
        const sp = document.createElement('span');
        sp.textContent = label;
        const grp = document.createElement('div');
        grp.className = 'rule-opts';
        for (const [val, txt] of options) {
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = txt;
          b.ariaPressed = String(curVal === val);
          b.disabled = !canEdit;
          if (canEdit) b.onclick = () => onPick(val);
          grp.append(b);
        }
        row.append(sp, grp);
        rulesBox.append(row);
      };

      addRuleRow(W.ruleInnings, [[1, W.ruleInningVal(1)], [3, W.ruleInningVal(3)], [5, W.ruleInningVal(5)]], prep.rules.innings, (v) => sendRule({ innings: v }));
      addRuleRow(W.ruleFirstBat, [['random', W.ruleFirstRandom], ['host', W.ruleFirstHost], ['guest', W.ruleFirstGuest]], prep.rules.firstBat, (v) => sendRule({ firstBat: v }));
      addRuleRow(W.ruleSkills, [[true, W.ruleOn], [false, W.ruleOff]], prep.rules.skills, (v) => sendRule({ skills: v }));
      addRuleRow(W.ruleMercy, [[10, W.ruleMercyVal(10)], [5, W.ruleMercyVal(5)], [0, W.ruleMercyVal(0)]], prep.rules.mercy, (v) => sendRule({ mercy: v }));
      addRuleRow(W.rulePitchSec, [[10, W.ruleSecVal(10)], [15, W.ruleSecVal(15)], [20, W.ruleSecVal(20)]], prep.rules.pitchSec, (v) => sendRule({ pitchSec: v }));
      root.append(rulesBox);

      // Fair Ranked / PvP Skill Selector: ALL 8 skills selectable regardless of solo point unlocks!
      const mePlayer = prep.players.find((p) => p.uid === prep.meUid);
      if (prep.mode === 'ranked' || prep.rules.skills) {
        const skBox = document.createElement('div');
        skBox.className = 'prep-skills';
        const skH = document.createElement('small');
        skH.textContent = W.prepSkillTitle;
        skBox.append(skH);
        const mkRow = (role) => {
          const row = document.createElement('div');
          row.className = 'prep-skill-row';
          for (const sk of Object.values(SKILLS).filter((x) => x.role === role)) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'prep-skill-btn' + (mePlayer?.loadout?.[role] === sk.id ? ' on' : '');
            b.textContent = W.skillName[sk.id] || sk.id;
            b.ariaPressed = String(mePlayer?.loadout?.[role] === sk.id);
            b.onclick = () => pvpClient.sendPvp({ type: 'prep_loadout', [role]: sk.id });
            row.append(b);
          }
          return row;
        };
        skBox.append(mkRow('bat'), mkRow('pitch'));
        root.append(skBox);
      }

      // Instant Pitching Form toggle in PvP prep room (Hand & Arm Slot)
      const rec = getRecords();
      const pfBox = document.createElement('div');
      pfBox.className = 'prep-skills';
      const pfH = document.createElement('small');
      pfH.textContent = W.pitchFormTitle;
      pfBox.append(pfH);
      const pfHand = document.createElement('div');
      pfHand.className = 'prep-skill-row';
      for (const [id, lbl] of [['R', W.handR], ['L', W.handL]]) {
        const curH = mePlayer?.pitcherHand ?? rec.pitcherHand ?? 'R';
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'prep-skill-btn' + (curH === id ? ' on' : '');
        b.textContent = lbl;
        b.ariaPressed = String(curH === id);
        b.onclick = () => {
          setRecords({ ...getRecords(), pitcherHand: id, updatedAt: Date.now() });
          pvpClient.sendPvp({ type: 'prep_loadout', hand: id });
        };
        pfHand.append(b);
      }
      const pfSlot = document.createElement('div');
      pfSlot.className = 'prep-skill-row';
      for (const [id, lbl] of [['over', W.slotOver], ['three', W.slotThree], ['side', W.slotSide]]) {
        const curS = mePlayer?.pitcherSlot ?? rec.pitcherSlot ?? 'three';
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'prep-skill-btn' + (curS === id ? ' on' : '');
        b.textContent = lbl;
        b.ariaPressed = String(curS === id);
        b.onclick = () => {
          setRecords({ ...getRecords(), pitcherSlot: id, updatedAt: Date.now() });
          pvpClient.sendPvp({ type: 'prep_loadout', slot: id });
        };
        pfSlot.append(b);
      }
      pfBox.append(pfHand, pfSlot);
      root.append(pfBox);

      // Actions: Ready / Leave
      const isReady = !!mePlayer?.ready;
      const acts = document.createElement('div');
      acts.className = 'prep-actions';
      const readyBtn = document.createElement('button');
      readyBtn.type = 'button';
      readyBtn.className = 'ready-cta' + (isReady ? ' on' : '');
      readyBtn.textContent = isReady ? W.prepUnreadyBtn : W.prepReadyBtn;
      readyBtn.onclick = () => pvpClient.sendPvp({ type: 'prep_ready', ready: !isReady });

      const leaveBtn = document.createElement('button');
      leaveBtn.type = 'button';
      leaveBtn.className = 'leave-cta';
      leaveBtn.textContent = W.prepLeaveBtn;
      leaveBtn.onclick = () => {
        leavingPrepId = prep.prepId;
        activePrep = null;
        prepAutoDeadline = 0;
        pvpClient.sendPvp({ type: 'prep_leave' });
        showPvp({ refreshOnline: false });
      };
      acts.append(readyBtn, leaveBtn);
      root.append(acts);
    }, 'prep');
  }

  function showPvp({ refreshOnline = true } = {}) {
    if (activePrep) return showPrep(activePrep);
    const st = net.getState();
    const rec = getRecords();
    const mmr = rec.ranked?.mmr ?? START_MMR;
    const tier = tierFor(mmr);

    // Ensure WS connected when opening PvP lobby while signed in so Online Users populate live
    if (refreshOnline && st.online && st.signedIn) {
      if (pvpClient.isConnected()) pvpClient.sendPvp({ type: 'online_list' });
      else pvpClient.connectPvp().then(() => pvpClient.sendPvp({ type: 'online_list' })).catch(() => {});
    }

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
      errEl.setAttribute('role', 'alert');
      errEl.setAttribute('aria-live', 'polite');
      pvpErrEl = errEl;

      // Tier badge summary
      const tierLine = document.createElement('p');
      const pill = document.createElement('span');
      pill.className = 'tier-pill';
      pill.style.background = tier.color;
      pill.textContent = W.tierName[tier.id];
      tierLine.append(pill, document.createTextNode(`${mmr} MMR · ${rec.ranked?.wins ?? 0}W ${rec.ranked?.losses ?? 0}L`));
      box.append(tierLine);

      // Sub-tabs: Match/Room vs Online Users
      if (!pvpWaiting && !outgoingChallenge) {
        const seg = document.createElement('div');
        seg.className = 'seg';
        const othersCount = onlineUsers.filter((u) => u.uid !== st.user?.uid).length;
        for (const [id, label] of [['match', W.pvpTabMatch], ['online', W.pvpTabOnline(othersCount)]]) {
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = label;
          b.ariaPressed = String(pvpTab === id);
          if (id === 'online') onlineTabBtnEl = b;
          b.onclick = () => { pvpTab = id; showPvp({ refreshOnline: false }); };
          seg.append(b);
        }
        box.append(seg);
      }

      if (outgoingChallenge) {
        const msg = document.createElement('p');
        msg.className = 'panel-msg';
        msg.textContent = W.challengeSent(outgoingChallenge.to?.nickname || '?');
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'pvp-cta';
        cancel.textContent = W.cancelWait;
        cancel.onclick = () => {
          pvpClient.sendPvp({ type: 'challenge_cancel', inviteId: outgoingChallenge.inviteId });
          outgoingChallenge = null;
          showPvp();
        };
        box.append(msg, cancel, errEl);
        root.append(box);
        return;
      }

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
            const isLocalNative = globalThis.Capacitor?.isNativePlatform?.() || location.origin === 'https://localhost' || location.origin === 'capacitor://localhost';
            const baseUrl = isLocalNative ? 'https://last-licks-kr-26.web.app/' : `${location.origin}${location.pathname}`;
            const url = `${baseUrl}?room=${pvpWaiting.code}`;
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

      let busy = false;
      const runAction = async (fn) => {
        if (busy) return;
        busy = true;
        errEl.textContent = '';
        try {
          if (!(await ensureConnected())) return;
          if (panel.hidden || isInGame()) return;
          fn();
        } catch {
          errEl.textContent = W.rankOffline;
        } finally {
          busy = false;
        }
      };

      // Online Users Tab (in-place list container so online_users updates preserve scroll & error messages)
      if (pvpTab === 'online') {
        if (!st.signedIn) {
          const p = document.createElement('p');
          p.className = 'panel-msg';
          p.textContent = W.pvpNeedLogin;
          box.append(p, errEl);
          root.append(box);
          return;
        }
        const listHost = document.createElement('div');
        onlineListBoxEl = listHost;
        const renderOnlineList = () => {
          const prevScroll = listHost.firstChild?.scrollTop ?? 0;
          const myUid = net.getState().user?.uid;
          const others = onlineUsers.filter((u) => u.uid !== myUid);
          if (!others.length) {
            const p = document.createElement('p');
            p.className = 'panel-msg';
            p.textContent = W.onlineEmpty;
            listHost.replaceChildren(p);
            return;
          }
          const ul = document.createElement('ul');
          ul.className = 'online-list';
          for (const u of others) {
            const li = document.createElement('li');
            li.className = 'online-item';
            const info = document.createElement('div');
            info.className = 'online-info';
            const nm = document.createElement('div');
            nm.className = 'online-name';
            const ut = tierFor(u.mmr ?? START_MMR);
            const up = document.createElement('span');
            up.className = 'tier-pill';
            up.style.background = ut.color;
            up.textContent = W.tierName[ut.id];
            const tTag = u.title && u.title !== 'rookie' && W.titleName[u.title] ? `[${W.titleName[u.title]}] ` : '';
            nm.append(up, document.createTextNode(`${tTag}${u.nickname}`));

            const sub = document.createElement('div');
            sub.className = 'online-sub';
            const dot = document.createElement('i');
            dot.className = `status-dot ${u.status}`;
            sub.append(dot, document.createTextNode(`${W.onlineStatus[u.status] || u.status} · ${u.mmr} MMR`));
            info.append(nm, sub);

            const acts = document.createElement('div');
            acts.className = 'online-acts';
            const profBtn = document.createElement('button');
            profBtn.type = 'button';
            profBtn.textContent = W.profileBtn;
            profBtn.onclick = () => showProfile(u.uid, () => showPvp({ refreshOnline: false }));
            const chalBtn = document.createElement('button');
            chalBtn.type = 'button';
            chalBtn.className = 'go';
            chalBtn.textContent = W.challengeBtn;
            chalBtn.disabled = u.status !== 'lobby';
            chalBtn.onclick = () => runAction(() => pvpClient.sendPvp({ type: 'challenge_send', toUid: u.uid }));
            acts.append(profBtn, chalBtn);

            li.append(info, acts);
            ul.append(li);
          }
          listHost.replaceChildren(ul);
          if (prevScroll) ul.scrollTop = prevScroll;
        };
        onlineListRenderFn = renderOnlineList;
        renderOnlineList();
        box.append(listHost, errEl);
        root.append(box);
        return;
      }

      const rankedBtn = document.createElement('button');
      rankedBtn.type = 'button';
      rankedBtn.className = 'pvp-cta';
      const rkSmall = document.createElement('small');
      rkSmall.textContent = W.rankedDesc;
      rankedBtn.append(document.createTextNode(W.rankedBtn), rkSmall);
      rankedBtn.onclick = () => runAction(() => pvpClient.sendPvp({ type: 'queue_join' }));

      const fh = document.createElement('p');
      fh.className = 'section-h';
      fh.textContent = W.friendlyTitle;

      const createBtn = document.createElement('button');
      createBtn.type = 'button';
      createBtn.className = 'pvp-cta';
      createBtn.style.background = 'var(--ink)';
      createBtn.textContent = W.createRoom;
      createBtn.onclick = () => runAction(() => pvpClient.sendPvp({ type: 'room_create' }));

      const joinRow = document.createElement('div');
      joinRow.className = 'pvp-row';
      const codeInput = document.createElement('input');
      codeInput.maxLength = 6;
      codeInput.placeholder = W.roomCodePh;
      codeInput.setAttribute('aria-label', W.roomCodePh);
      const joinBtn = document.createElement('button');
      joinBtn.type = 'button';
      joinBtn.textContent = W.joinRoom;
      const doJoin = () => {
        const code = codeInput.value.trim().toUpperCase();
        if (code.length < 4) { errEl.textContent = W.pvpRoomErr; return; }
        runAction(() => pvpClient.sendPvp({ type: 'room_join', code }));
      };
      joinBtn.onclick = doJoin;
      codeInput.onkeydown = (e) => { if (e.key === 'Enter') doJoin(); };
      joinRow.append(codeInput, joinBtn);

      box.append(rankedBtn, fh, createBtn, joinRow, errEl);

      // Recent PvP Match History
      const hh = document.createElement('p');
      hh.className = 'section-h';
      hh.textContent = W.historyTitle;
      const hBox = document.createElement('div');
      box.append(hh, hBox);
      if (st.signedIn) {
        const myHistSeq = ++histReqSeq;
        net.getMatchHistory(10).then(({ items }) => {
          if (myHistSeq !== histReqSeq) return;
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
            left.textContent = `${it.mode === 'ranked' ? '🏆 ' : ''}${W.vsLabel} ${opP?.nickname || '?'}`;
            const right = document.createElement('span');
            right.className = won ? 'hist-win' : 'hist-loss';
            const delta = it.elo ? ` (${won ? '+' + it.elo.gain : '-' + it.elo.loss})` : '';
            right.textContent = `${meP?.score ?? 0}:${opP?.score ?? 0} ${won ? W.winShort : W.lossShort}${delta}`;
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
    }, 'pvp');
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

      const myLbSeq = ++lbReqSeq;
      container.setAttribute('aria-busy', 'true');
      net.getLeaderboard(rankMode, rankPeriod).then((data) => {
        if (myLbSeq !== lbReqSeq) return;
        container.removeAttribute('aria-busy');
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
            ? `${e.mmr} (${e.wins}${W.winShort} ${e.losses}${W.lossShort})`
            : rankMode === 'bat'
              ? W.score(e.score)
              : `${e.score} (${W.pitchesShort(e.pitches)})`;
          if (e.uid) {
            li.className = 'clickable';
            const rowBtn = document.createElement('button');
            rowBtn.type = 'button';
            rowBtn.className = 'row-btn';
            rowBtn.append(rk, nm, sc);
            rowBtn.onclick = () => showProfile(e.uid, () => showLeaderboard());
            li.append(rowBtn);
          } else {
            li.append(rk, nm, sc);
          }
          ol.append(li);
        }
        container.append(ol);
      }).catch(() => {
        if (myLbSeq !== lbReqSeq) return;
        container.removeAttribute('aria-busy');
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
        let authBusy = false;
        loginBtn.onclick = async () => {
          if (authBusy) return;
          authBusy = true;
          loginBtn.disabled = true;
          errEl.textContent = '';
          try {
            await net.signIn({ nickname: nickInput.value.trim() });
            const synced = await net.syncRecords(getRecords());
            if (synced) setRecords(synced);
            onAuthChange?.();
            if (!panel.hidden && currentView === 'account' && !isInGame()) showAccount();
          } catch (e) {
            if (e.message === 'native_auth_missing') errEl.textContent = W.nativeAuthMissing;
            else errEl.textContent = e.message?.includes('nickname') ? W.nickError : W.rankOffline;
          } finally {
            authBusy = false;
            loginBtn.disabled = false;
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
      nickLabel.htmlFor = 'nick-input-edit';
      const nickInput = document.createElement('input');
      nickInput.id = 'nick-input-edit';
      nickInput.maxLength = 16;
      nickInput.value = st.user?.nickname || '';

      const actions = document.createElement('div');
      actions.className = 'auth-actions';

      let acctBusy = false;
      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'primary';
      saveBtn.textContent = W.saveBtn;
      saveBtn.onclick = async () => {
        if (acctBusy) return;
        acctBusy = true;
        errEl.textContent = '';
        try {
          await net.updateNickname(nickInput.value.trim());
          pvpClient.sendPvp({ type: 'profile_refresh' });
          onAuthChange?.();
          if (!panel.hidden && currentView === 'account') close();
        } catch {
          errEl.textContent = W.nickError;
        } finally {
          acctBusy = false;
        }
      };

      const outBtn = document.createElement('button');
      outBtn.type = 'button';
      outBtn.textContent = W.signOutBtn;
      outBtn.onclick = async () => {
        if (acctBusy) return;
        acctBusy = true;
        try {
          pvpWaiting = null;
          pvpClient.closePvp();
          await net.signOut();
          onAuthChange?.();
          if (!panel.hidden && currentView === 'account') close();
        } catch {
          errEl.textContent = W.rankOffline;
        } finally {
          acctBusy = false;
        }
      };

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'danger';
      delBtn.textContent = W.deleteBtn;
      let delArmed = false;
      delBtn.onclick = async () => {
        if (acctBusy) return;
        if (!delArmed) {
          delArmed = true;
          errEl.textContent = W.deletePromptInline;
          setTimeout(() => { delArmed = false; }, 3500);
          return;
        }
        delArmed = false;
        acctBusy = true;
        errEl.textContent = '';
        try {
          pvpWaiting = null;
          pvpClient.closePvp();
          await net.deleteAccount();
          onAuthChange?.();
          if (!panel.hidden && currentView === 'account') close();
        } catch {
          errEl.textContent = W.rankOffline;
        } finally {
          acctBusy = false;
        }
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
      if (isInGame()) return;
      await pvpClient.connectPvp();
      if (isInGame()) return;
      pendingInviteJoin = true;
      pvpClient.sendPvp({ type: 'room_join', code: clean });
    } catch {
      pendingInviteJoin = false;
      showPvp();
    }
  }

  return { showStats, showSkills, showPvp, showLeaderboard, showAccount, showProfile, joinRoomByCode, close, isOpen: () => !panel.hidden };
}
