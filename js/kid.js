// 아이 화면 (태블릿): 큰 달력, 오늘 할 일, 활동별 탭, 스티커/보상/배지, 축하 화면
import {
  el, clear, uid, todayStr, addDays, monthOf, addMonths, monthLabel, shortMonth,
  DOW_KO, dateLabel, dayNum, monthCells, lastMonths, APP_VERSION,
} from './util.js';
import { face, medal, tape, stickerFace } from './faces.js';
import * as L from './logic.js';
import { recordForm, photoImg } from './recordform.js';
import { celebrate, praiseDone, confirmBox, modalNode, toast, speak, setBackHandler, setBackLevel, typingIn } from './ui.js';
import { qrSvg, joinLink } from './qr.js';
import { sendPush, pushConf } from './push.js';

const qrCache = new Map();
async function cachedQr(text, px) {
  if (!qrCache.has(text)) qrCache.set(text, await qrSvg(text, px));
  const n = qrCache.get(text);
  return n ? n.cloneNode(true) : null;
}

export function mountKid(root, db, { preview = false } = {}) {
  const state = { tab: 'all', month: monthOf(todayStr()), modal: null, photo: null };
  // 뒤로 가기: 사진 → 기록 창 → 날짜 창 순서로 한 단계씩 닫는다 (미리보기는 관리자 화면이 쓰므로 건드리지 않는다)
  const FIXED_TABS = ['all', 'stickers', 'morning', 'night'];
  const isAct = () => !FIXED_TABS.includes(state.tab);
  const levelOf = () => (isAct() ? 1 : 0) + (state.modal ? (state.modal.kind === 'record' && state.modal.from === 'date' ? 2 : 1) : 0) + (state.photo ? 1 : 0);
  const backOne = () => {
    if (state.photo) state.photo = null;
    else if (state.modal && state.modal.kind === 'record' && state.modal.from === 'date') state.modal = { kind: 'date', date: state.modal.date };
    else if (state.modal) state.modal = null;
    else if (isAct()) { backToAll(); return; }
    render();
  };
  // 활동 상세 화면으로 가고 오기. 전체 화면으로 돌아오면 보던 위치로 스크롤을 되돌린다.
  let allScroll = 0;
  const openAct = (id) => { const m = root.querySelector('.kid-main'); if (state.tab === 'all' && m) allScroll = m.scrollTop; state.tab = id; render(); const n = root.querySelector('.kid-main'); if (n) n.scrollTop = 0; };
  const backToAll = () => { state.tab = 'all'; render(); const n = root.querySelector('.kid-main'); if (n) n.scrollTop = allScroll; };
  if (!preview) setBackHandler(backOne);
  // 알림을 눌러 들어오면 칭찬스티커 탭을 연다
  const onOpen = () => { state.tab = 'stickers'; state.modal = null; render(); };
  if (!preview) window.addEventListener('wooju-open', onOpen);
  let destroyed = false;
  let timer = null;

  // ---------- 기본 계산 ----------
  const senderName = () => (db.get('settings', 'main') || {}).senderName || '엄마';
  // 스티커를 부탁받는 사람 (한마디를 보내는 사람과 따로 정한다)
  // 활동을 "했어요"로 바꾸면: 칭찬 화면 + 부모 폰 알림
  const doneAct = (a) => { cheers.push(a); sendPush(db, 'done', `✅ ${a.icon} ${a.name} 했어요`, '아이가 오늘 기록을 남겼어요'); };
  const stickerParent = () => (db.get('settings', 'main') || {}).stickerParent || L.DEFAULT_STICKER_PARENT;
  const canEdit = (date, today) => !preview && L.canEditDate('kid', date, today);
  // 가족을 만든 주의 월요일 이전에는 해야 하는 날을 표시하지 않는다
  const sinceDate = () => {
    const made = (db.get('settings', 'main') || {}).createdAt;
    return made ? L.weekStart(new Date(made + 9 * 3600000).toISOString().slice(0, 10)) : '';
  };

  function statusOf(log) {
    if (!log || log.done == null) return { text: '아직이야', cls: 'none' };
    if (log.done) return { text: '했어요', cls: 'done' };
    const s = L.SKIPS.find((x) => x.id === log.skipReason);
    return { text: s ? s.name : '안 했어요', cls: 'skip' };
  }

  // ---------- 달력 ----------
  function calendar(cellFn, onPick, today) {
    const ym = state.month;
    const nowYm = monthOf(today);
    const wrap = el('div', { class: 'cal' },
      el('div', { class: 'cal-head' },
        el('button', { class: 'btn icon', 'aria-label': '지난달', onclick: () => { state.month = addMonths(ym, -1); render(); } }, '◀'),
        el('div', { class: 'cal-title' }, monthLabel(ym)),
        el('button', {
          class: 'btn icon', 'aria-label': '다음달', disabled: ym >= nowYm,
          onclick: () => { state.month = addMonths(ym, 1); render(); },
        }, '▶')),
      el('div', { class: 'cal-grid cal-dow' }, DOW_KO.map((d, i) => el('div', { class: `dow d${i}` }, d))));
    const grid = el('div', { class: 'cal-grid' });
    for (const date of monthCells(ym)) {
      if (!date) { grid.append(el('div', { class: 'cell empty' })); continue; }
      const cls = ['cell'];
      if (date === today) cls.push('today');
      if (date > today) cls.push('future');
      grid.append(el('button', {
        class: cls.join(' '), onclick: () => onPick(date),
      }, el('div', { class: 'cell-num' }, dayNum(date)), cellFn(date)));
    }
    wrap.append(grid);
    return wrap;
  }

  // ---------- 전체 탭 ----------
  function allTab(today, acts, logsByDate, stickersByDate) {
    // 가족을 만든 주부터 "해야 하는 활동"을 회색으로 보여 준다 (그 전 날짜까지 안 한 것처럼 보이지 않게)
    const made = (db.get('settings', 'main') || {}).createdAt;
    const since = made ? L.weekStart(new Date(made + 9 * 3600000).toISOString().slice(0, 10)) : '';
    const cellFn = (date) => {
      const box = el('div', { class: 'cell-body' });
      const logs = logsByDate[date] || [];
      const list = [...acts];
      for (const l of logs) {
        if (l.done !== true || list.some((a) => a.id === l.activityId)) continue;
        const a = db.get('activities', l.activityId);
        if (a && a.status !== 'hidden') list.push(a);
      }
      const chips = el('div', { class: 'chips' });
      let any = false;
      for (const a of list) {
        const log = logs.find((l) => l.activityId === a.id);
        const done = !!log && log.done === true;
        const rest = L.isRest(db, date, a.id) || (!!log && log.done === false && log.skipReason === 'rest');
        const todo = !done && !rest && L.isScheduled(a, date) && date >= since;
        if (!done && !todo) continue;
        any = true;
        const props = { class: `chip${done ? '' : ' todo'}`, title: a.name };
        if (done) props.style = { background: a.color || '#ccc' };
        // 오늘과 어제는 그림을 누르면 바로 그 활동 기록이 열린다
        if (canEdit(date, today)) props.onclick = (e) => { e.stopPropagation(); state.modal = { kind: 'record', date, actId: a.id }; render(); };
        chips.append(el('span', props, a.icon));
      }
      box.append(chips);
      const st = stickersByDate[date] || [];
      if (st.length) box.append(el('div', { class: 'cell-stickers' }, st.map((s) => el('span', { class: 'stk' }, stickerFace(s.shape)))));
      if (!any && !st.length) {
        const anyRest = acts.some((a) => L.isRest(db, date, a.id));
        const skipped = logs.some((l) => l.done === false);
        if (anyRest) box.append(el('div', { class: 'cell-mark' }, '🌙'));
        else if (skipped) box.append(el('div', { class: 'cell-mark faint' }, '·'));
      }
      return box;
    };
    const left = el('section', { class: 'panel cal-panel' },
      calendar(cellFn, (d) => { state.modal = { kind: 'date', date: d }; render(); }, today),
      el('div', { class: 'cal-legend' },
        el('span', { class: 'chip todo' }, '⭐'), '해야 해요',
        el('span', { class: 'chip', style: { background: '#ffc83d' } }, '⭐'), '했어요'));

    // 오늘 할 일
    const todays = acts.filter((a) => L.isScheduled(a, today) || (db.get('logs', L.logId(today, a.id)) || {}).done != null);
    const cards = el('div', { class: 'task-cards' });
    for (const a of todays) {
      const log = db.get('logs', L.logId(today, a.id));
      const st = statusOf(log);
      const rest = L.isRest(db, today, a.id) && !(log && log.done === true);
      cards.append(el('button', {
        class: `task ${st.cls}`, style: { '--ac': a.color || '#8a6ce0' },
        onclick: () => { state.modal = { kind: 'record', date: today, actId: a.id }; render(); },
      },
      el('span', { class: 'task-ico' }, a.icon),
      el('span', { class: 'task-name' }, a.name),
      el('span', { class: 'task-state' },
        log && log.done === true && log.fun ? face(log.fun, 34) : null,
        rest && st.cls === 'none' ? '🌙 쉬는 날' : st.text)));
    }
    if (!todays.length) cards.append(el('div', { class: 'empty-note' }, '오늘은 정해진 활동이 없어요'));
    // 숙제가 있는 활동: 누르면 그 활동 탭의 숙제 칸으로 간다
    const hwCards = el('div', { class: 'task-cards hw-cards' });
    for (const hw of L.homeworkVisible(db, today)) {
      const a = acts.find((x) => x.id === hw.activityId);
      if (!a) continue;
      const done = L.homeworkDone(hw);
      hwCards.append(el('button', {
        class: `task ${done ? 'done' : 'none'}`, style: { '--ac': a.color || '#8a6ce0' },
        onclick: () => openAct(a.id),
      },
      el('span', { class: 'task-ico' }, '📚'),
      el('span', { class: 'task-name' }, `${a.icon} ${a.name} 숙제${L.homeworkDate(hw) === today ? '' : ` (${dateLabel(L.homeworkDate(hw))})`}`),
      el('span', { class: 'task-state' }, done ? '다 했어요' : hw.target > 1 ? `${hw.count}/${hw.target}번` : '아직이야')));
    }
    const wk = L.weekStatus(db, L.weekStart(today));
    const pending = L.activities(db).length;

    const todayPanel = el('section', { class: 'panel' },
      el('h2', {}, `오늘 할 일 · ${dateLabel(today)}`),
      cards,
      hwCards.children.length ? hwCards : null,
      wk.total ? el('div', { class: 'week-line' }, wk.complete ? '🎉 이번 주 모두 완료!' : `이번 주 ${wk.got}/${wk.total} 했어요`) : null,
      el('div', { class: 'row gap' },
        el('button', { class: 'btn big', onclick: () => { state.modal = { kind: 'date', date: today }; render(); } }, '＋ 다른 활동 했어요'),
        el('button', { class: 'btn big', onclick: () => { state.modal = { kind: 'date', date: addDays(today, -1) }; render(); } }, '어제 기록')),
      pending ? null : el('div', { class: 'empty-note' }, '아직 활동이 없어요. 관리자 폰에서 추가해요'));

    // 부모 한마디: 오늘 것과 아직 안 본 것
    const notes = L.kidNotes(db, today);
    const notePanel = notes.length ? el('section', { class: 'panel note-panel' },
      el('h2', {}, `💌 ${senderName()}의 한마디`),
      ...notes.map((n) => el('div', { class: 'note-bubble' },
        n.date === today ? null : el('div', { class: 'note-from' }, dateLabel(n.date)),
        el('div', { class: 'note-text' }, n.text),
        el('button', { class: 'btn', onclick: () => { speak(n.text); if (!n.seenAt && !preview) db.patch('dayNotes', n.id, { seenAt: Date.now() }); } }, '🔊 다시 듣기')))) : null;

    return el('div', { class: 'two-col' }, left, el('div', { class: 'col' }, notePanel, talkPanel(), todayPanel, badgePanel(acts)));
  }

  // 내 활동: 활동마다 배지 수와 다음 배지까지 남은 횟수를 보여 주고, 누르면 그 활동 화면으로 간다
  function badgePanel(acts) {
    let total = 0;
    const today = todayStr();
    const rows = acts.map((a) => {
      const every = Math.max(1, +a.badgeEvery || L.DEFAULT_ATTEND_EVERY);
      const n = L.badgeCount(db, 'attend', a.id);
      const into = L.doneLogs(L.logsOf(db, a.id)).length % every;
      total += n;
      const hw = L.homeworkVisible(db, today, a.id).some((h) => !L.homeworkDone(h));
      // 클라이밍은 문제풀이 배지를 색별로 (받은 색만)
      const colors = a.kind === 'climbing'
        ? L.visibleColors(a).map((c) => ({ c, k: L.badgeCount(db, 'climbColor', a.id, c.id) })).filter((x) => x.k > 0)
        : [];
      return el('button', { class: 'badge-row act-row', style: { '--ac': a.color || '#8a6ce0' }, onclick: () => openAct(a.id), 'aria-label': `${a.name} 자세히 보기` },
        medal({ fill: '#ffd34d', icon: a.icon, size: 52, dim: n === 0 }),
        el('div', { class: 'badge-info' },
          el('b', {}, a.name, hw ? el('span', { class: 'act-hw' }, '📚 숙제') : null),
          el('small', { class: 'act-badges' }, `🏅 ${n}개`,
            ...colors.map(({ c, k }) => el('span', { class: 'tab-color' },
              el('i', { class: 'tab-dot', style: { background: c.hex, borderColor: c.hex === '#FFFFFF' ? '#d1d5db' : c.hex }, title: `${c.name} 배지` }), k))),
          el('div', { class: 'progress sm' }, el('div', { class: 'progress-fill', style: { width: `${(into / every) * 100}%`, background: a.color || '#8a6ce0' } })),
          el('small', {}, `다음 배지까지 ${every - into}번 (${into}/${every})`)),
        el('span', { class: 'act-go' }, '›'));
    });
    return el('section', { class: 'panel' },
      el('h2', {}, '🧩 내 활동'),
      el('div', { class: 'level-sub' }, `눌러서 자세히 봐요 · 받은 배지 ${total}개`),
      rows.length ? el('div', { class: 'badge-rows' }, rows) : el('div', { class: 'empty-note' }, '아직 활동이 없어요'));
  }

  // ---------- 칭찬스티커 탭 ----------
  function stickerTab(today) {
    const bd = L.stickerBoard(db);
    const grid = el('div', { class: 'board' });
    const pendingN = db.list('stickerRequests').filter((r) => r.status === 'pending').length; // 기다리는 부탁 수 (여러 개 가능)
    // 빈 칸을 누르면 받고 싶은 스티커 모양을 고르는 창이 열린다
    const ask = () => {
      if (preview) { toast('미리보기에서는 부탁할 수 없어요'); return; }
      state.modal = { kind: 'ask' }; render();
      speak('어떤 스티커를 받고 싶어요?');
    };
    for (let i = 0; i < bd.size; i++) {
      const s = bd.filled[i];
      const hold = i < bd.hold; // 쓰겠다고 부탁해서 확인을 기다리는 스티커 (앞에서부터)
      grid.append(s
        ? el('button', {
          class: `board-cell on${hold ? ' hold' : ''}`, title: dateLabel(s.date),
          // 별을 누르면 그 스티커를 쓰겠다고 부탁하는 창이 열린다
          onclick: () => {
            if (hold) { speak(`${stickerParent()} 확인을 기다려요`); toast(`${stickerParent()} 확인을 기다리는 스티커예요`); return; }
            state.modal = { kind: 'use', stickerId: s.id }; render();
          },
        }, el('span', { class: 'board-shape' }, stickerFace(s.shape)),
        el('span', { class: 'board-date' }, hold ? '⏳ 기다려요' : `${Number(s.date.slice(5, 7))}/${dayNum(s.date)}`))
        : el('button', { class: `board-cell empty${i >= bd.filled.length && i < bd.filled.length + pendingN ? ' wait' : ''}`, onclick: ask },
          el('span', { class: 'board-no' }, i >= bd.filled.length && i < bd.filled.length + pendingN ? '⏳' : i + 1)));
    }
    const full = bd.filled.length === bd.size;
    return el('div', { class: 'two-col' },
      el('section', { class: 'panel' },
        el('h2', {}, `칭찬 스티커판${bd.index ? ` · ${bd.index + 1}번째 판` : ''}`),
        el('div', { class: 'level-sub' }, full ? '🎉 판을 다 채웠어요!' : `${bd.filled.length} / ${bd.size}칸`),
        el('div', { class: 'hint' }, pendingN ? `⏳ ${stickerParent()}에게 ${pendingN}개 부탁했어요. 기다려요` : '별을 누르면 스티커를 쓸 수 있고, 빈 칸을 누르면 스티커를 부탁할 수 있어요'),
        el('div', { class: 'progress' }, el('div', { class: 'progress-fill', style: { width: `${(bd.filled.length / bd.size) * 100}%`, background: '#ffc83d' } })),
        grid),
      el('div', { class: 'col' },
        el('section', { class: 'panel' },
          el('h2', {}, '🎁 보상 목록'),
          el('div', { class: 'hint' }, '스티커를 쓰면 맨 앞 스티커부터 판에서 없어져요'),
          rewardList())));
  }

  // ---------- 활동 탭 ----------
  function levelCard(act) {
    const vis = L.visibleColors(act);
    if (!vis.length) return null;
    const totals = L.climbTotals(db, act);
    const idx = L.levelIndex(act, L.colorBadgeTotals(db, act));
    const c = vis[idx];
    const per = Math.max(1, +act.badgeCount || L.DEFAULT_CLIMB_EVERY);
    const have = totals[c.id] || 0;
    const into = have % per;
    const next = vis[idx + 1];
    return el('section', { class: 'panel level-card' },
      el('h2', {}, '내 레벨'),
      el('div', { class: 'level-main' },
        tape(c.hex, 130, 58),
        el('div', { class: 'level-name' }, `${c.name} 레벨`)),
      el('div', { class: `progress${c.hex === '#FFFFFF' ? ' dark' : ''}` }, el('div', { class: 'progress-fill', style: { width: `${(into / per) * 100}%`, background: c.hex } })),
      el('div', { class: 'level-sub' }, `${c.name} 배지까지 ${per - into}개 더!  (${into}/${per})`),
      el('div', { class: 'level-next' }, next
        ? `다음 레벨은 ${next.name}! ${next.name} 문제를 풀면 올라가요`
        : '가장 높은 색까지 왔어요! 대단해요'));
  }

  // 색깔 배지: 색마다 어떤 배지인지, 몇 개 받았는지, 다음 배지까지 몇 개 남았는지 (내 레벨 바로 아래)
  function colorBadgePanel(act) {
    const vis = L.visibleColors(act);
    if (!vis.length) return null;
    const totals = L.climbTotals(db, act);
    const per = Math.max(1, +act.badgeCount || L.DEFAULT_CLIMB_EVERY);
    let total = 0;
    const rows = vis.map((c) => {
      const n = L.badgeCount(db, 'climbColor', act.id, c.id);
      const have = totals[c.id] || 0;
      const into = have % per;
      total += n;
      return el('div', { class: 'badge-row' },
        el('span', { class: 'medal-tile' }, medal({ fill: c.hex, icon: '★', size: 52, dim: n === 0, stroke: c.hex === '#FFFFFF' ? '#f3f4f6' : undefined })),
        el('div', { class: 'badge-info' },
          el('b', {}, `${c.name} 배지`),
          el('small', {}, `${c.name} 문제 ${per}개 풀 때마다 1개 받아요`),
          el('div', { class: 'progress sm dark' }, el('div', { class: 'progress-fill', style: { width: `${(into / per) * 100}%`, background: c.hex } })),
          el('small', {}, `지금까지 ${have}개 풀었어요 · 다음 배지까지 ${per - into}개 (${into}/${per})`)),
        el('div', { class: 'badge-num' }, el('b', {}, n), '개'));
    });
    return el('section', { class: 'panel' },
      el('h2', {}, '🏅 색깔 배지'),
      el('div', { class: 'level-sub' }, `지금까지 받은 색깔 배지 ${total}개`),
      el('div', { class: 'badge-rows' }, rows));
  }

  function statBar(label, value, max, extra) {
    return el('div', { class: 'bar-row' },
      el('span', { class: 'bar-label' }, label),
      el('span', { class: 'bar-track' }, el('span', { class: 'bar-fill', style: { width: `${max ? (value / max) * 100 : 0}%` } })),
      el('span', { class: 'bar-val' }, extra ?? value));
  }

  function climbStats(act, today) {
    const vis = L.visibleColors(act);
    const totals = L.climbTotals(db, act);
    const all = vis.reduce((s, c) => s + (totals[c.id] || 0), 0);
    const per = Math.max(1, +act.badgeCount || L.DEFAULT_CLIMB_EVERY);
    const monthly = L.climbMonthly(db, act);
    const months = lastMonths(monthOf(today), 6);
    const first = L.climbFirstDates(db, act);

    const panel = el('section', { class: 'panel' }, el('h2', {}, '클라이밍 기록'),
      el('div', { class: 'big-num' }, el('b', {}, all), '개 풀었어요'));
    const maxT = Math.max(1, ...vis.map((c) => totals[c.id] || 0));
    for (const c of vis) {
      const bc = L.badgeCount(db, 'climbColor', act.id, c.id);
      panel.append(el('div', { class: 'bar-row' },
        tape(c.hex, 38, 18),
        el('span', { class: 'bar-label' }, c.name),
        el('span', { class: 'bar-track' }, el('span', { class: 'bar-fill', style: { width: `${((totals[c.id] || 0) / maxT) * 100}%`, background: c.hex === '#FFFFFF' ? '#cfd3da' : c.hex } })),
        el('span', { class: 'bar-val' }, `${totals[c.id] || 0}개${bc ? ` · 🏅${bc}` : ''}`)));
    }

    const stair = el('section', { class: 'panel' }, el('h2', {}, '달마다 가장 높이 오른 색'),
      el('div', { class: 'stair' }, months.map((ym) => {
        const m = monthly[ym];
        const hi = m ? m.highest : -1;
        const c = hi >= 0 ? vis[hi] : null;
        return el('div', { class: 'stair-col' },
          el('div', { class: 'stair-bar-wrap' },
            el('div', {
              class: 'stair-bar',
              style: { height: `${c ? ((hi + 1) / Math.max(1, vis.length)) * 100 : 4}%`, background: c ? (c.hex === '#FFFFFF' ? '#cfd3da' : c.hex) : '#e8e4ee' },
            })),
          el('div', { class: 'stair-name' }, c ? c.name : '-'),
          el('div', { class: 'stair-m' }, shortMonth(ym)));
      })));

    const sums = {};
    for (const [ym, m] of Object.entries(monthly)) sums[ym] = m.sum;
    const bestAll = L.maxMonth(sums);
    const best = el('section', { class: 'panel' }, el('h2', {}, '제일 많이 푼 달'),
      el('div', { class: 'best-line' }, bestAll ? `🏆 ${monthLabel(bestAll.ym)} · ${bestAll.n}개` : '아직 없어요'));
    for (const c of vis) {
      const byM = {};
      for (const [ym, m] of Object.entries(monthly)) byM[ym] = m.totals[c.id] || 0;
      const b = L.maxMonth(byM);
      best.append(el('div', { class: 'bar-row' }, tape(c.hex, 38, 18), el('span', { class: 'bar-label' }, c.name),
        el('span', { class: 'bar-val wide' }, b ? `${monthLabel(b.ym)} · ${b.n}개` : '-')));
    }

    const rec = el('section', { class: 'panel' }, el('h2', {}, '처음 푼 날'),
      ...vis.map((c) => el('div', { class: 'bar-row' }, tape(c.hex, 38, 18), el('span', { class: 'bar-label' }, c.name),
        el('span', { class: 'bar-val wide' }, first[c.id] ? dateLabel(first[c.id]) : '아직'))));
    void per;
    return [panel, stair, best, rec];
  }

  function generalStats(act, today) {
    const logs = L.logsOf(db, act.id);
    const done = L.doneLogs(logs).length;
    const every = Math.max(1, +act.badgeEvery || L.DEFAULT_ATTEND_EVERY);
    const bc = L.badgeCount(db, 'attend', act.id);
    const months = lastMonths(monthOf(today), 6);
    const mc = L.monthlyCounts(logs, months);
    const maxC = Math.max(1, ...mc.map((m) => m.count));
    const fc = L.funCounts(logs);
    const maxF = Math.max(1, ...fc);
    const bf = L.bestFunMonth(logs);
    const sk = L.skipCounts(logs);

    const parts = [];
    parts.push(el('section', { class: 'panel' }, el('h2', {}, '참여 기록'),
      el('div', { class: 'big-num' }, el('b', {}, done), '번 했어요'),
      el('div', { class: 'level-sub' }, `🏅 배지 ${bc}개 · 다음 배지까지 ${every - (done % every)}번`),
      ...mc.map((m) => statBar(shortMonth(m.ym), m.count, maxC, `${m.count}번`))));
    parts.push(el('section', { class: 'panel' }, el('h2', {}, '재미 얼굴'),
      ...L.FACES.map((f, i) => el('div', { class: 'bar-row' }, face(f.v, 30),
        el('span', { class: 'bar-label' }, f.name),
        el('span', { class: 'bar-track' }, el('span', { class: 'bar-fill', style: { width: `${(fc[i] / maxF) * 100}%` } })),
        el('span', { class: 'bar-val' }, `${fc[i]}번`))),
      el('div', { class: 'best-line' }, bf ? `😄 제일 재밌었던 달: ${monthLabel(bf.ym)}` : '재미 기록이 아직 없어요')));
    if (sk.rest + sk.sick + sk.skip > 0) {
      parts.push(el('section', { class: 'panel' }, el('h2', {}, '안 한 날'),
        ...L.SKIPS.map((s) => el('div', { class: 'bar-row' }, el('span', { class: 'opt-ico' }, s.icon),
          el('span', { class: 'bar-label' }, s.name), el('span', { class: 'bar-val' }, `${sk[s.id]}번`)))));
    }
    const photoLogs = logs.filter((l) => (l.photos || []).length).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4);
    if (photoLogs.length) {
      const wrap = el('div', { class: 'photo-grid' });
      for (const l of photoLogs) for (const pid of l.photos.slice(0, 2)) {
        wrap.append(el('button', { class: 'thumb-btn', onclick: () => { state.photo = pid; render(); } }, photoImg(db, pid), el('span', { class: 'thumb-date' }, dateLabel(l.date))));
      }
      parts.push(el('section', { class: 'panel' }, el('h2', {}, '📷 사진'), wrap));
    }
    return parts;
  }

  function actTab(act, today, logsByDate) {
    const cellFn = (date) => {
      const log = (logsByDate[date] || []).find((l) => l.activityId === act.id);
      const box = el('div', { class: 'cell-body' });
      if (log && log.done === true) {
        if (act.kind === 'climbing' && L.climbSum(log) > 0) {
          const dots = el('div', { class: 'climb-dots' });
          for (const c of L.visibleColors(act)) {
            const n = (log.climbs || {})[c.id];
            if (n) dots.append(el('span', { class: 'cdot', style: { background: c.hex } }, n));
          }
          box.append(dots);
        } else {
          // 한 날은 체크 표시 대신 활동 그림에 색을 채워서 보여 준다 (해야 하는 날은 같은 그림이 회색)
          box.append(el('span', { class: 'chip did', style: { background: act.color || '#8a6ce0' } }, act.icon));
        }
      } else if (log && log.done === false) {
        const s = L.SKIPS.find((x) => x.id === log.skipReason);
        box.append(el('div', { class: 'cell-mark faint' }, s ? s.icon : '·'));
      } else if (L.isRest(db, date, act.id)) {
        box.append(el('div', { class: 'cell-mark faint' }, '🌙'));
      } else if (L.isScheduled(act, date) && date >= sinceDate()) {
        box.append(el('span', { class: 'chip todo' }, act.icon));
      }
      return box;
    };
    const form = el('section', { class: 'panel' },
      el('h2', {}, `오늘 기록 · ${dateLabel(today)}`),
      recordForm({
        db, act, date: today, today, canEdit: canEdit(today, today), preview, senderName: senderName(),
        onPhoto: (pid) => { state.photo = pid; render(); }, onDone: doneAct,
      }));
    const calPanel = el('section', { class: 'panel cal-panel' },
      calendar(cellFn, (d) => { state.modal = { kind: 'record', date: d, actId: act.id }; render(); }, today),
      el('div', { class: 'cal-legend' },
        el('span', { class: 'chip todo' }, act.icon), '해야 해요',
        el('span', { class: 'chip did', style: { background: act.color || '#8a6ce0' } }, act.icon), '했어요'));
    const head = el('section', { class: 'panel act-head', style: { '--ac': act.color || '#8a6ce0' } },
      el('button', { class: 'back-all', onclick: backToAll, 'aria-label': '전체로 돌아가기' }, '‹ 전체'),
      el('span', { class: 'task-ico' }, act.icon), el('b', {}, act.name),
      el('span', { class: 'act-days' }, (act.days || []).length ? `${(act.days || []).map((d) => DOW_KO[d]).join('·')}요일` : ''));

    const right = [];
    if (act.kind === 'climbing') right.push(levelCard(act), colorBadgePanel(act), ...climbStats(act, today));
    right.push(...generalStats(act, today));
    return el('div', { class: 'two-col' },
      el('div', { class: 'col' }, head, homeworkPanel(act, today), form, calPanel),
      el('div', { class: 'col' }, ...right.filter(Boolean)));
  }

  // ---------- 숙제 칸 ----------
  // 빈 칸을 누르면 한 번 한 것으로 체크하고, 마지막으로 체크한 칸을 누르면 취소한다. 다 채우면 칭찬 화면이 나온다.
  function homeworkPanel(act, today) {
    // 숙제가 없으면 칸을 아예 보여 주지 않는다 (관리자가 숙제를 내면 나타난다). 날짜가 다른 숙제는 한 칸씩 따로 보인다.
    return L.homeworkVisible(db, today, act.id).map((hw) => {
      const done = L.homeworkDone(hw);
      const single = hw.target === 1;
      const day = L.homeworkDate(hw);
      const step = async (i) => {
        if (preview) { toast('미리보기에서는 바뀌지 않아요'); return; }
        const cur = db.get('homework', hw.id);
        if (!cur) return;
        if (i >= cur.count) {
          const next = L.homeworkStep(cur, 1, Date.now());
          db.set('homework', hw.id, next);
          if (!L.homeworkDone(next)) speak(`${next.count}번`);
        } else if (i === cur.count - 1) {
          if (await confirmBox('정말 취소할까?')) db.set('homework', hw.id, L.homeworkStep(cur, -1, Date.now()));
        }
      };
      const cells = el('div', { class: `hw-cells${single ? ' single' : ''}` });
      for (let i = 0; i < hw.target; i++) {
        const on = i < hw.count;
        cells.append(el('button', {
          class: `hw-cell${on ? ' on' : ''}${i === hw.count ? ' next' : ''}`, onclick: () => step(i),
          'aria-label': single ? '숙제 했어요' : `${i + 1}번`,
        }, single ? (on ? '✅ 숙제 했어요' : '👍 숙제 했어요') : (on ? '✅' : i + 1)));
      }
      return el('section', { class: 'panel hw-panel' },
        el('h2', {}, day === today ? '📚 숙제' : `📚 숙제 · ${dateLabel(day)}`),
        el('div', { class: 'level-sub' }, done ? '🎉 숙제를 다 했어요!'
          : single ? '숙제를 다 하면 눌러요' : `${hw.count} / ${hw.target}번 · 한 번 할 때마다 한 칸씩 눌러요`),
        cells);
    });
  }

  // ---------- 창 ----------
  function dateModal(date, today) {
    const body = el('div', { class: 'date-modal' });
    const stk = db.list('stickers').filter((s) => s.date === date);
    if (stk.length) body.append(el('div', { class: 'cell-stickers big' }, stk.map((s) => el('span', { class: 'stk' }, stickerFace(s.shape)))));
    if (!canEdit(date, today) && !preview) body.append(el('div', { class: 'ro-banner' }, '지난 기록은 볼 수만 있어요'));
    const acts = L.activities(db);
    const sorted = [...acts.filter((a) => L.isScheduled(a, date)), ...acts.filter((a) => !L.isScheduled(a, date))];
    for (const a of sorted) {
      const log = db.get('logs', L.logId(date, a.id));
      const st = statusOf(log);
      body.append(el('button', {
        class: `task ${st.cls}`, style: { '--ac': a.color || '#8a6ce0' },
        onclick: () => { state.modal = { kind: 'record', date, actId: a.id, from: 'date' }; render(); },
      },
      el('span', { class: 'task-ico' }, a.icon),
      el('span', { class: 'task-name' }, a.name, L.isScheduled(a, date) ? el('small', {}, ' 이날 활동') : null),
      el('span', { class: 'task-state' }, log && log.done === true && log.fun ? face(log.fun, 34) : null, st.text)));
    }
    if (!sorted.length) body.append(el('div', { class: 'empty-note' }, '활동이 없어요'));
    return body;
  }

  function recordModal(m, today) {
    const act = db.get('activities', m.actId);
    if (!act) return el('div', {}, '활동을 찾을 수 없어요');
    return recordForm({
      db, act, date: m.date, today, canEdit: canEdit(m.date, today), preview, senderName: senderName(),
      onPhoto: (pid) => { state.photo = pid; render(); }, onDone: doneAct,
    });
  }

  // 보상 목록: 보상마다 필요한 스티커 수와 지금 모은 정도를 보여 주고, 다 모았으면 받고 싶다고 알릴 수 있다
  function rewardList() {
    const sum = L.stickerSummary(db);
    const body = el('div', { class: 'rewards' });
    const pending = db.list('claims').filter((c) => c.status === 'pending');
    const rewards = db.list('rewards').filter((r) => !r.hidden).sort((a, b) => (a.order || 0) - (b.order || 0));
    for (const r of rewards) {
      // 같은 보상을 여러 번 부탁할 수 있다 (승인을 기다리지 않아도 됨). 기다리는 보상만큼은 쓸 수 있는 스티커에서 이미 빠져 있다.
      const waiting = pending.filter((c) => c.rewardId === r.id).length;
      const free = sum.available;
      const enough = free >= r.cost;
      const got = db.list('claims').filter((c) => c.status === 'given' && c.rewardId === r.id).length;
      body.append(el('div', { class: 'reward' },
        el('span', { class: 'reward-pic' }, r.picture || '🎁'),
        el('span', { class: 'reward-name' }, r.name, el('small', {}, ` ⭐ ${r.cost}개`),
          el('div', { class: 'progress sm' }, el('div', { class: 'progress-fill', style: { width: `${Math.min(1, free / Math.max(1, r.cost)) * 100}%`, background: '#ffc83d' } })),
          el('small', { class: 'reward-have' }, enough ? '다 모았어요!' : `${free} / ${r.cost}개`),
          el('small', { class: 'reward-got' }, `받은 횟수 ${got}번`),
          waiting ? el('small', { class: 'reward-wait' }, `⏳ ${waiting}개 ${stickerParent()} 확인 기다리는 중`) : null),
        el('button', {
          class: 'btn big primary', disabled: !enough || preview,
          onclick: () => {
            db.set('claims', uid(), { rewardId: r.id, name: r.name, picture: r.picture || '🎁', cost: r.cost, status: 'pending', createdAt: Date.now(), seenAt: null });
            sendPush(db, 'claim', '🎁 보상 부탁이 왔어요', `${r.picture || '🎁'} ${r.name} (스티커 ${r.cost}개)`);
            speak(`받고 싶어요! ${stickerParent()}한테 말해요`);
            toast(`${stickerParent()}에게 알렸어요`);
          },
        }, enough ? (waiting ? '또 받고 싶어요' : '받고 싶어요') : `${r.cost - free}개 더 모아요`)));
    }
    if (!rewards.length) body.append(el('div', { class: 'empty-note' }, '아직 보상이 없어요. 관리자 폰에서 추가해요'));
    return body;
  }

  // ---------- 하고 싶은 말 (음성으로 적어서 아빠·엄마에게 보내기) ----------
  const TALK_TO = { dad: { name: '아빠', icon: '👨' }, mom: { name: '엄마', icon: '👩' } };
  const SR = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
  let talkRec = null;
  function talkPanel() {
    const open = (to) => {
      if (preview) { toast('미리보기에서는 보낼 수 없어요'); return; }
      state.modal = { kind: 'talk', to, text: '', listening: false }; render();
      speak(`${TALK_TO[to].name}에게 하고 싶은 말을 해 봐요`);
    };
    return el('section', { class: 'panel talk-panel' },
      el('h2', {}, '💬 하고 싶은 말'),
      el('div', { class: 'talk-btns' },
        ...Object.keys(TALK_TO).map((to) => el('button', { class: `talk-btn ${to}`, onclick: () => open(to) },
          el('span', { class: 'talk-ico' }, TALK_TO[to].icon), el('span', {}, `${TALK_TO[to].name}에게`)))));
  }
  function showTalkText(m, interim = '') {
    const box = root.querySelector('.talk-text');
    if (!box) return;
    const t = (m.text + (interim ? ' ' + interim : '')).trim();
    box.textContent = t || '🎤 마이크를 누르고 말해요';
    box.classList.toggle('empty', !t);
  }
  function stopListen(abort = false) {
    const r = talkRec;
    talkRec = null;
    if (r) { try { abort ? r.abort() : r.stop(); } catch (e) { /* 이미 멈춤 */ } }
  }
  function startListen(m) {
    if (!SR) { toast('이 기기에서는 말로 적기가 안 돼요'); return; }
    if (talkRec) { stopListen(); return; }
    const rec = new SR();
    rec.lang = 'ko-KR'; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      let fin = '', mid = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) fin += t; else mid += t;
      }
      if (fin) m.text = (m.text ? m.text + ' ' : '') + fin.trim();
      showTalkText(m, mid);
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toast('마이크를 쓸 수 있게 허락해 주세요');
      else if (e.error === 'no-speech') toast('잘 안 들렸어요. 다시 말해 봐요');
      else if (e.error === 'network') toast('인터넷이 연결돼야 말로 적을 수 있어요');
    };
    rec.onend = () => { if (talkRec === rec) talkRec = null; m.listening = false; render(); };
    talkRec = rec;
    m.listening = true;
    try { rec.start(); } catch (e) { talkRec = null; m.listening = false; toast('지금은 들을 수 없어요. 다시 눌러 봐요'); }
    render();
  }
  function talkModal(m) {
    const who = TALK_TO[m.to];
    const send = async () => {
      const text = (m.text || '').trim();
      if (!text) { toast('먼저 마이크를 누르고 말해요'); return; }
      stopListen(true);
      db.set('kidMessages', uid(), { to: m.to, text, createdAt: Date.now(), seenAt: null });
      const c = pushConf(db) || {};
      sendPush(db, 'message', `💬 ${who.name}에게 하고 싶은 말`, c.showText === false ? '아이가 하고 싶은 말을 보냈어요' : text);
      state.modal = null; render();
      celebrate({ title: `${who.name}에게 보냈어요!`, sub: text, visual: el('div', { class: 'big-emoji' }, '💌'), say: `${who.name}에게 보냈어요` });
    };
    const text = (m.text || '').trim();
    return el('div', { class: 'talk-modal' },
      el('div', { class: `talk-text${text ? '' : ' empty'}` }, text || '🎤 마이크를 누르고 말해요'),
      SR ? el('button', { class: `talk-mic${m.listening ? ' on' : ''}`, onclick: () => startListen(m), 'aria-label': '말하기' },
        el('span', { class: 'talk-mic-ico' }, m.listening ? '👂' : '🎤'),
        el('span', {}, m.listening ? '듣고 있어요… (누르면 멈춰요)' : (text ? '더 말하기' : '눌러서 말하기')))
        : el('div', { class: 'empty-note' }, '이 기기에서는 말로 적기가 안 돼요. Chrome에서 열어 주세요'),
      el('div', { class: 'row gap talk-actions' },
        el('button', { class: 'btn big', disabled: !text, onclick: () => speak(m.text) }, '🔊 들어보기'),
        el('button', { class: 'btn big', disabled: !text, onclick: () => { m.text = ''; render(); } }, '🗑️ 지우기'),
        el('button', { class: 'btn big primary', disabled: !text || m.listening, onclick: send }, `📨 ${who.name}에게 보내기`)));
  }

  // 스티커 부탁: 받고 싶은 모양을 골라서 부탁한다
  function askModal() {
    const pendingN = db.list('stickerRequests').filter((r) => r.status === 'pending').length;
    const pick = (shape) => {
      db.set('stickerRequests', uid(), { status: 'pending', shape, createdAt: Date.now(), seenAt: null });
      state.modal = null; render();
      sendPush(db, 'request', '⭐ 스티커 부탁이 왔어요', '아이가 칭찬 스티커를 받고 싶대요');
      speak(`${stickerParent()}에게 부탁했어요`);
      toast(`${stickerParent()}에게 부탁했어요`);
    };
    return el('div', { class: 'ask-modal' },
      el('div', { class: 'hint' }, pendingN ? `받고 싶은 스티커를 눌러요 (${pendingN}개 기다리는 중)` : '받고 싶은 스티커를 눌러요'),
      el('div', { class: 'ask-shapes' }, L.stickerShapes(db).map((s) =>
        el('button', { class: 'board-cell on ask-shape', onclick: () => pick(s) }, el('span', { class: 'board-shape' }, stickerFace(s))))));
  }

  // 스티커판의 별을 눌렀을 때: 그 스티커를 어디에 쓸지 고른다
  function useModal(m) {
    const s = db.get('stickers', m.stickerId);
    return el('div', { class: 'use-modal' },
      s ? el('div', { class: 'use-head' }, el('span', { class: 'board-shape' }, stickerFace(s.shape)),
        el('span', {}, `${dateLabel(s.date)}에 받았어요${s.note ? ` · ${s.note}` : ''}`)) : null,
      el('div', { class: 'hint' }, `받고 싶은 보상을 고르면 ${stickerParent()}에게 부탁해요. 여러 번 부탁할 수 있어요`),
      rewardList());
  }

  function qrModal() {
    const link = joinLink(db.familyKey, 'admin');
    const holder = el('div', { class: 'qr-holder' }, '만드는 중...');
    cachedQr(link, 260).then((n) => {
      clear(holder);
      holder.append(n || el('div', { class: 'empty-note' }, 'QR을 만들지 못했어요. 아래 주소를 쓰세요'));
    });
    return el('div', { class: 'qr-modal' },
      el('p', {}, '부모님 폰으로 이 QR을 찍으면 관리자 화면이 연결돼요'),
      holder,
      el('textarea', { class: 'link-text', readOnly: true, rows: 3, value: link }),
      window.__backToAdmin ? el('button', { class: 'btn big', onclick: () => window.__backToAdmin() }, '🧑 관리자 화면으로 (체험 모드)') : null);
  }

  function photoViewer(pid) {
    const ov = el('div', { class: 'overlay center photo-view', onclick: () => { state.photo = null; render(); } },
      photoImg(db, pid, 'photo-big'));
    return ov;
  }

  // ---------- 아침미션 · 잠자기 탭 ----------
  // 위: 시간 바 (시작~끝 시각, 지금 위치, 등원·잠자기 같은 일정). 아래: 그림 미션 카드 (누르면 했어요/취소)
  const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
  function timeBar(r) {
    const night = r.kind === 'night';
    const [a, b] = L.routineRange(r);
    const now = nowMin();
    const pct = (m) => `${L.timePos(r, m) * 100}%`;
    const bar = el('div', { class: 'tbar' });
    bar.append(el('div', { class: 'tbar-past', style: { width: pct(now) } }));
    // 30분마다 눈금과 시각
    for (let m = Math.ceil(a / 30) * 30; m <= b; m += 30) {
      const hour = m % 60 === 0;
      bar.append(el('div', { class: `tbar-tick${hour ? ' hour' : ''}`, style: { left: pct(m) } }));
      // 30분마다 시각 글자 (정시는 크게, 30분은 조금 작게)
      bar.append(el('div', { class: `tbar-hour${hour ? '' : ' half'}`, style: { left: pct(m) } }, L.timeLabel(L.fromMin(m), night && hour)));
    }
    for (const e of L.sortedEvents(r)) {
      const m = L.toMin(e.time);
      if (m < a || m > b) continue;
      bar.append(el('div', { class: `tbar-event${m < now ? ' past' : ''}`, style: { left: pct(m) } },
        el('div', { class: 'tbar-flag' }, el('span', { class: 'tbar-flag-ico' }, e.icon || '📍'),
          el('span', {}, e.label), el('small', {}, L.timeLabel(e.time, night)))));
    }
    const inside = now >= a && now <= b;
    bar.append(el('div', { class: `tbar-now${inside ? '' : ' out'}`, style: { left: pct(now) } },
      el('div', { class: 'tbar-now-tag' }, '지금'), el('div', { class: 'tbar-now-line' })));
    // 남은 시간 한 줄
    const next = L.nextEvent(r, now);
    let say;
    if (now < a) say = `아직 ${r.name} 시간 전이에요 (${L.timeLabel(r.start, night)}부터)`;
    else if (next) {
      const left = L.toMin(next.time) - now;
      const h = Math.floor(left / 60); const m = left % 60;
      say = left === 0 ? `${next.icon || ''} 지금 ${next.label} 시간이에요!` : `${next.icon || ''} ${next.label}까지 ${h ? `${h}시간 ` : ''}${m ? `${m}분` : ''} 남았어요`;
    } else {
      const last = L.sortedEvents(r).slice(-1)[0];
      say = last ? `${last.label} 시간이 지났어요` : `${r.name} 시간이에요`;
    }
    const clock = `${night && Math.floor(now / 60) >= 12 ? '저녁 ' : ''}${L.timeLabel(L.fromMin(now))}`;
    return el('section', { class: 'panel time-panel' },
      el('div', { class: 'time-head' }, el('h2', {}, `${r.icon} ${r.name}`), el('div', { class: 'time-now' }, `지금 ${clock}`)),
      el('div', { class: 'time-say' }, say),
      el('div', { class: 'tbar-wrap' }, bar));
  }
  function routineTab(kind, today) {
    const r = L.routine(db, kind);
    const done = L.routineDone(db, today, kind);
    const prog = L.routineProgress(db, today, kind);
    const toggle = async (m) => {
      if (preview) { toast('미리보기에서는 바뀌지 않아요'); return; }
      const id = L.routineDayId(today, kind);
      const cur = db.get('routineDays', id) || { date: today, kind, done: {} };
      const next = { ...(cur.done || {}) };
      if (next[m.id]) {
        if (!(await confirmBox(`${m.label} 취소할까?`))) return;
        delete next[m.id];
        db.set('routineDays', id, { ...cur, date: today, kind, done: next });
        return;
      }
      next[m.id] = Date.now();
      db.set('routineDays', id, { ...cur, date: today, kind, done: next });
      const p = L.routineProgress(db, today, kind);
      if (p.all) {
        const ev = L.nextEvent(r, nowMin());
        sendPush(db, 'routine', `${r.icon || (kind === 'night' ? '🌙' : '☀️')} ${r.name} 다 했어요`, ev ? `${ev.label} 전에 미션 ${p.total}개를 모두 했어요` : `미션 ${p.total}개를 모두 했어요`);
        celebrate({
          title: '미션 완료!', sub: ev ? `${ev.label} 전에 다 했어요` : `${r.name}을 다 했어요`,
          visual: el('div', { class: 'big-emoji' }, kind === 'night' ? '🌟' : '🏆'),
          say: ev ? `${r.name} 완료! ${ev.label} 전에 다 했어요. 최고예요!` : `${r.name} 완료! 최고예요!`,
        });
      } else {
        speak(`${m.label} 했어요!`);
      }
    };
    const grid = el('div', { class: 'mission-grid' });
    for (const m of r.missions || []) {
      const on = !!done[m.id];
      grid.append(el('button', { class: `mission${on ? ' on' : ''}`, onclick: () => toggle(m), 'aria-pressed': on ? 'true' : 'false' },
        el('span', { class: 'mission-ico' }, m.icon || '⭐'),
        el('span', { class: 'mission-name' }, m.label),
        el('span', { class: 'mission-check' }, on ? '✅ 했어요' : '눌러요')));
    }
    if (!(r.missions || []).length) grid.append(el('div', { class: 'empty-note' }, '아직 미션이 없어요. 관리자 폰에서 추가해요'));
    return el('div', { class: 'routine' },
      timeBar(r),
      el('section', { class: 'panel' },
        el('div', { class: 'time-head' }, el('h2', {}, '오늘의 미션'),
          el('div', { class: `mission-count${prog.all ? ' all' : ''}` }, prog.all ? '🎉 다 했어요!' : `${prog.done} / ${prog.total} 했어요`)),
        el('div', { class: 'progress' }, el('div', { class: 'progress-fill', style: { width: `${prog.total ? (prog.done / prog.total) * 100 : 0}%`, background: '#3fbf7f' } })),
        grid));
  }

  // ---------- 전체 그리기 ----------
  function topBar(acts) {
    const tabs = el('nav', { class: 'tabs' });
    const mk = (id, icon, name, count, text, on) => el('button', {
      class: `tab${on ? ' on' : ''}`,
      onclick: () => (id === 'all' ? backToAll() : (state.tab = id, render())),
    }, el('span', { class: 'tab-ico' }, icon), el('span', { class: 'tab-name' }, name),
    count != null ? el('span', { class: 'tab-count' }, text) : null);
    const hwN = L.homeworkVisible(db, todayStr()).filter((h) => !L.homeworkDone(h) && acts.some((a) => a.id === h.activityId)).length;
    tabs.append(mk('all', '🏠', '전체', hwN ? 1 : null, hwN ? `📚 ${hwN}` : '', isAct() || state.tab === 'all'));
    // 아침미션 · 잠자기: 오늘 한 미션 수
    for (const kind of L.ROUTINE_KINDS) {
      const r = L.routine(db, kind);
      const p = L.routineProgress(db, todayStr(), kind);
      tabs.append(mk(kind, r.icon, r.name, 0, p.all ? '🎉 다 했어요' : `✅ ${p.done}/${p.total}`, state.tab === kind));
    }
    tabs.append(mk('stickers', '⭐', '칭찬스티커', 0, `⭐ ${L.stickerBoard(db).total}`, state.tab === 'stickers'));

    const right = el('div', { class: 'top-right' }, el('span', { class: 'ver', title: '앱 버전' }, APP_VERSION));
    if (!preview) {
      const qr = el('button', { class: 'qr-corner', 'aria-label': '관리자 연결 (2초 누르기)' }, '▦');
      const start = () => { timer = setTimeout(() => { state.modal = { kind: 'qr' }; render(); }, 2000); };
      const stop = () => { clearTimeout(timer); };
      qr.addEventListener('pointerdown', start);
      for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) qr.addEventListener(ev, stop);
      qr.addEventListener('contextmenu', (e) => e.preventDefault());
      right.append(qr);
    }
    return el('header', { class: 'topbar' }, tabs, right);
  }

  function render() {
    if (destroyed) return;
    if (typingIn(root, render)) return;
    if (!preview) setBackLevel(levelOf());
    const today = todayStr();
    const acts = L.activities(db);
    if (isAct() && !acts.some((x) => x.id === state.tab)) state.tab = 'all';

    const logsByDate = {};
    for (const l of db.list('logs')) (logsByDate[l.date] = logsByDate[l.date] || []).push(l);
    const stickersByDate = {};
    for (const s of db.list('stickers')) (stickersByDate[s.date] = stickersByDate[s.date] || []).push(s);

    const oldMain = root.querySelector('.kid-main');
    const scroll = oldMain ? oldMain.scrollTop : 0;
    const oldModal = root.querySelector('.modal-body');
    const modalScroll = oldModal ? oldModal.scrollTop : 0;

    clear(root);
    const main = el('main', { class: 'kid-main' },
      state.tab === 'all' ? allTab(today, acts, logsByDate, stickersByDate)
        : state.tab === 'stickers' ? stickerTab(today)
          : state.tab === 'morning' || state.tab === 'night' ? routineTab(state.tab, today)
          : actTab(db.get('activities', state.tab), today, logsByDate));
    const wrap = el('div', { class: `kid${preview ? ' preview' : ''}` }, topBar(acts), main);
    root.append(wrap);

    const m = state.modal;
    if (talkRec && !(m && m.kind === 'talk')) stopListen(true); // 창을 닫으면 듣기도 멈춘다
    if (m) {
      const close = () => {
        state.modal = m.from === 'date' ? { kind: 'date', date: m.date } : null;
        render();
      };
      let node = null;
      if (m.kind === 'date') node = modalNode(dateLabel(m.date), dateModal(m.date, today), close);
      else if (m.kind === 'record') {
        const act = db.get('activities', m.actId);
        node = modalNode(`${act ? act.icon + ' ' + act.name : ''} · ${dateLabel(m.date)}`, recordModal(m, today), close, { wide: true });
      } else if (m.kind === 'qr') node = modalNode('관리자 연결', qrModal(), close);
      else if (m.kind === 'use') node = modalNode('⭐ 스티커 쓰기', useModal(m), close, { wide: true });
      else if (m.kind === 'ask') node = modalNode('⭐ 스티커 부탁하기', askModal(), close, { wide: true });
      else if (m.kind === 'talk') node = modalNode(`${TALK_TO[m.to].icon} ${TALK_TO[m.to].name}에게 하고 싶은 말`, talkModal(m), close, { wide: true });
      if (node) {
        root.append(node);
        const mb = node.querySelector('.modal-body');
        if (mb && oldModal) mb.scrollTop = modalScroll;
      }
    }
    if (state.photo) root.append(photoViewer(state.photo));
    main.scrollTop = scroll;
    pump();
  }

  // ---------- 축하 화면 (아이 화면에서만) ----------
  const shown = new Set();
  const cheers = []; // "했어요"를 누른 활동: 다른 축하보다 먼저 칭찬 화면을 보여 준다
  let pumping = false;

  function nextJob() {
    const key = (k) => !shown.has(k);

    if (cheers.length) {
      const act = cheers.shift();
      return () => praiseDone(act);
    }

    for (const hw of db.list('homework')) {
      const act = db.get('activities', hw.activityId);
      const k = `hw_${hw.id}_${hw.doneAt}`;
      if (!act || act.status === 'hidden' || !L.homeworkDone(hw) || hw.seenAt || !key(k)) continue;
      return async () => {
        shown.add(k);
        await celebrate({
          title: '숙제 다 했어요!', sub: `${act.name} 숙제${hw.target > 1 ? ` ${hw.target}번` : ''} · 참 잘했어요`,
          visual: el('div', { class: 'big-emoji' }, '📚'), say: `${act.name} 숙제를 다 했어요! 참 잘했어요`,
        });
        if (db.get('homework', hw.id)) db.patch('homework', hw.id, { seenAt: Date.now() });
      };
    }

    for (const c of db.list('claims')) {
      if (c.status === 'given' && !c.seenAt && key(`claim_${c.id}`)) {
        return async () => {
          shown.add(`claim_${c.id}`);
          await celebrate({
            title: `${c.name} 받았어요!`, sub: '스티커로 바꿨어요',
            visual: el('div', { class: 'big-emoji' }, c.picture || '🎁'), say: `${c.name} 받았어요! 축하해요`,
          });
          db.patch('claims', c.id, { seenAt: Date.now() });
        };
      }
    }

    for (const act of L.activities(db)) {
      if (act.kind !== 'climbing') continue;
      const vis = L.visibleColors(act);
      if (!vis.length) continue;
      const idx = L.levelIndex(act, L.colorBadgeTotals(db, act));
      const cur = vis[idx];
      const main = db.get('settings', 'main') || {};
      const seen = (main.levelSeen || {})[act.id];
      if (seen === cur.id) continue;
      const setSeen = () => {
        const m = db.get('settings', 'main') || {};
        db.set('settings', 'main', { ...m, levelSeen: { ...(m.levelSeen || {}), [act.id]: cur.id } });
      };
      const seenIdx = vis.findIndex((c) => c.id === seen);
      if ((seen === undefined && idx === 0) || (seen !== undefined && seenIdx >= idx) || (seen !== undefined && seenIdx < 0)) {
        setSeen();
        continue;
      }
      if (!key(`level_${act.id}_${cur.id}`)) continue;
      return async () => {
        shown.add(`level_${act.id}_${cur.id}`);
        await celebrate({
          title: `레벨 업! ${cur.name} 레벨`, sub: `${act.name}에서 ${cur.name} 문제를 풀었어요`,
          visual: tape(cur.hex, 200, 90), say: `레벨 업! 이제 ${cur.name} 레벨이에요`,
        });
        setSeen();
      };
    }

    const badges = db.list('badges').filter((b) => !b.revoked && !b.seenAt && key(`badge_${b.id}`))
      .sort((a, b) => (a.achievedOn || '').localeCompare(b.achievedOn || '') || a.n - b.n);
    if (badges.length) {
      const b = badges[0];
      return async () => {
        shown.add(`badge_${b.id}`);
        const act = db.get('activities', b.actId);
        if (act) {
          let opts;
          if (b.kind === 'attend') {
            const every = Math.max(1, +act.badgeEvery || L.DEFAULT_ATTEND_EVERY);
            opts = {
              title: `${act.name} 배지!`, sub: `${b.n * every}번 했어요`,
              visual: medal({ fill: '#ffd34d', icon: act.icon, size: 150 }), say: `${act.name} 배지를 받았어요! 축하해요`,
            };
          } else {
            const c = (act.colors || []).find((x) => x.id === b.key) || { name: '', hex: '#ffd34d' };
            const per = Math.max(1, +act.badgeCount || L.DEFAULT_CLIMB_EVERY);
            opts = {
              title: `${c.name} 배지!`, sub: `${c.name} 문제를 ${b.n * per}개 풀었어요`,
              visual: medal({ fill: c.hex, icon: '★', size: 150 }), say: `${c.name} 배지를 받았어요! 축하해요`,
            };
          }
          sendPush(db, 'badge', `🏅 ${opts.title.replace(/!$/, '')}를 받았어요`, `${act.icon} ${act.name} · ${opts.sub}`);
          await celebrate(opts);
        }
        db.patch('badges', b.id, { seenAt: Date.now() });
      };
    }

    for (const monday of new Set([L.weekStart(todayStr()), L.weekStart(addDays(todayStr(), -1))])) {
      const wk = L.weekStatus(db, monday);
      const id = `week_${monday}`;
      if (wk.complete && !db.get('settings', id) && key(id)) {
        return async () => {
          shown.add(id);
          await celebrate({
            title: '이번 주 모두 완료!', sub: wk.acts.map((a) => a.act.icon).join(' ') + '\n이번 주 활동을 다 했어요',
            visual: el('div', { class: 'big-emoji' }, '🎉'), say: '이번 주 활동을 모두 했어요! 대단해요',
          });
          db.set('settings', id, { seenAt: Date.now(), monday });
        };
      }
    }

    const rej = db.list('stickerRequests').find((r) => r.status === 'rejected' && !r.seenAt && key(`rej_${r.id}`));
    if (rej) {
      return async () => {
        shown.add(`rej_${rej.id}`);
        const msg = `${stickerParent()}가 조금만 더 해보자고 했어요`;
        speak(msg);
        toast(msg);
        db.patch('stickerRequests', rej.id, { seenAt: Date.now() });
      };
    }

    const st = db.list('stickers').filter((s) => !s.seenAt && key(`sticker_${s.id}`)).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    if (st.length) {
      const s = st[0];
      return async () => {
        shown.add(`sticker_${s.id}`);
        await celebrate({
          title: '칭찬 스티커!', sub: s.note || '참 잘했어요! 멋져요',
          visual: el('div', { class: 'big-emoji' }, stickerFace(s.shape)), say: `칭찬 스티커를 받았어요! ${s.note || '최고예요'}`,
        });
        db.patch('stickers', s.id, { seenAt: Date.now() });
      };
    }

    const notes = db.list('dayNotes').filter((n) => n.text && !n.seenAt && key(`note_${n.id}`)).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    if (notes.length) {
      const n = notes[0];
      return async () => {
        shown.add(`note_${n.id}`);
        await celebrate({
          title: `${senderName()}의 한마디`, sub: n.text,
          visual: el('div', { class: 'big-emoji' }, '💌'), say: n.text,
          actions: [{ label: '🔊 다시 듣기', fn: () => speak(n.text) }],
        });
        db.patch('dayNotes', n.id, { seenAt: Date.now() });
      };
    }
    return null;
  }

  async function pump() {
    if (preview || pumping || destroyed) return;
    pumping = true;
    try {
      for (let guard = 0; guard < 50; guard++) {
        const job = nextJob();
        if (!job) break;
        await job();
      }
    } catch (e) {
      console.error(e);
    } finally {
      pumping = false;
    }
  }

  // ---------- 시작 ----------
  const unsub = db.subscribe(() => {
    const a = document.activeElement;
    if (a && root.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !a.readOnly) {
      setTimeout(render, 800);
      return;
    }
    render();
  });
  render();
  let lastMin = -1;
  const clockTick = setInterval(() => {
    const m = nowMin();
    if (m === lastMin) return;
    lastMin = m;
    if ((state.tab === 'morning' || state.tab === 'night') && !state.modal && !document.querySelector('.celebrate')) render();
  }, 10000);

  return {
    destroy() { destroyed = true; unsub(); clearTimeout(timer); clearInterval(clockTick); stopListen(true); window.removeEventListener('wooju-open', onOpen); clear(root); },
    refresh: render,
    // 관리자 미리보기에서 축하 화면을 시험해 볼 때 쓴다
    previewCelebrations: null,
  };
}
