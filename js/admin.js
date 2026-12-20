// 관리자 화면 (부모 폰): 오늘, 기록, 활동 관리, 더보기(쉬는 날·배지·스티커·보상·미리보기·설정)
import {
  el, clear, uid, todayStr, addDays, monthOf, addMonths, monthLabel, DOW_KO, dateLabel, dayNum, monthCells, APP_VERSION,
} from './util.js';
import { face, medal, tape, stickerFace } from './faces.js';
import * as L from './logic.js';
import { recordForm } from './recordform.js';
import { celebrate, praiseDone, confirmBox, toast, speak, setBackHandler, setBackLevel, typingIn, listKoreanVoices, getTtsVoicePref, setTtsVoicePref } from './ui.js';
import { qrSvg, joinLink } from './qr.js';
import { mountKid } from './kid.js';
import { PUSH_EVENTS, pushConf, sendPush, getLastPushError, findTelegramChatId } from './push.js';

const EMOJIS = ['🤸', '🎨', '🧗', '🏊', '🎹', '⚽', '🥋', '🩰', '🎻', '📚', '🚴', '🏃', '🎤', '🧩', '🎾', '🏀'];
const SECTION_TITLE = {
  today: '오늘', records: '기록', date: '기록 고치기', acts: '활동', actEdit: '활동 고치기',
  rest: '쉬는 날', badges: '배지', stickers: '칭찬 스티커', rewards: '보상',
  preview: '아이 화면 미리보기', settings: '설정', routines: '아침미션 · 잠자기',
};

export function mountAdmin(root, db, { onReset, onSwitchRole } = {}) {
  const state = {
    stack: [{ name: 'today' }], month: monthOf(todayStr()), stickerShape: L.STICKER_SHAPES[0], stickerNote: '',
  };
  let previewHandle = null;
  let pendingRender = false;
  let destroyed = false;

  const top = () => state.stack[state.stack.length - 1];
  const go = (v) => { state.stack.push(v); render(); };
  const back = () => { if (state.stack.length > 1) state.stack.pop(); render(); };
  setBackHandler(back);
  // 알림을 눌러 들어오면 오늘 화면(부탁 목록)을 연다
  const onOpen = () => setRoot('today');
  window.addEventListener('wooju-open', onOpen);
  const setRoot = (name) => { state.stack = [{ name }]; render(); };
  const main = () => db.get('settings', 'main') || {};
  const senderName = () => main().senderName || '엄마';

  // ---------- 작은 부품 ----------
  const btn = (label, fn, cls = '') => el('button', { class: `btn ${cls}`, onclick: fn }, label);
  const section = (title, ...kids) => el('section', { class: 'panel' }, title ? el('h2', {}, title) : null, ...kids);
  const field = (label, ...ctrls) => el('label', { class: 'f-row' }, el('span', { class: 'f-label' }, label), ...ctrls);
  const textIn = (value, onChange, props = {}) => el('input', {
    type: 'text', value: value ?? '', class: 'f-in', onchange: (e) => onChange(e.target.value.trim()), ...props,
  });
  const numIn = (value, onChange, min = 1) => el('input', {
    type: 'number', value: value ?? '', min, class: 'f-in short', inputMode: 'numeric',
    onchange: (e) => { const n = Math.max(min, parseInt(e.target.value, 10) || min); onChange(n); },
  });
  const updAct = (act, patch) => db.set('activities', act.id, { ...db.get('activities', act.id), ...patch });

  // ---------- 접었다 펴는 칸 (화면을 짧게 쓰려고) ----------
  const foldPanel = (title, key, ...kids) => {
    const d = el('details', { class: 'panel fold', ontoggle: () => { state[key] = d.open; } }, el('summary', {}, title), ...kids);
    if (state[key]) d.open = true;
    return d;
  };
  const foldBox = (title, key, ...kids) => {
    const d = el('details', { class: 'fold-box', ontoggle: () => { state[key] = d.open; } }, el('summary', {}, title), ...kids);
    if (state[key]) d.open = true;
    return d;
  };

  // 스티커 모양: 기본 모양 + 지금 있는 활동 아이콘(리듬체조, 클라이밍 등과 같은 모양)
  // 클라이밍 배지 색과 같은 메달 모양도 고를 수 있다 ("medal:#색")
  const stickerShapes = () => L.stickerShapes(db);

  // ---------- 스티커 주기 (pick이면 날짜를 골라 어떤 날이든 붙일 수 있다) ----------
  function giveSticker(date, folded = false, pick = folded) {
    const day = pick ? (state.giveDate || date) : date;
    const note = el('input', { type: 'text', class: 'f-in', placeholder: '한마디 (선택)', value: state.stickerNote, onchange: (e) => { state.stickerNote = e.target.value.trim(); } });
    const kids = [
      pick ? field('붙일 날짜', el('input', {
        type: 'date', class: 'f-in', value: day,
        onchange: (e) => { state.giveDate = e.target.value || date; e.target.blur(); render(); },
      })) : null,
      el('div', { class: 'opts' }, stickerShapes().map((s) =>
        el('button', { class: 'opt' + (state.stickerShape === s ? ' on' : ''), onclick: () => { state.stickerShape = s; render(); } }, stickerFace(s)))),
      note,
      btn(dateLabel(day) + '에 붙이기', () => {
        db.set('stickers', uid(), { shape: state.stickerShape, date: day, note: note.value.trim() || null, createdAt: Date.now(), seenAt: null });
        state.stickerNote = '';
        toast('스티커를 붙였어요. 아이 화면에서 축하해요');
      }, 'primary big'),
    ];
    return folded ? foldPanel('⭐ 칭찬 스티커 주기', 'giveOpen', ...kids) : section('⭐ 칭찬 스티커 주기', ...kids);
  }

  // ---------- 숙제 (날짜를 골라 낸다. 숙제 날짜가 되면 아이 화면에 숙제 칸이 생긴다) ----------
  function homeworkSection(date, folded) {
    const day = folded ? (state.hwDate || date) : date;
    const rows = L.activities(db).map((a) => {
      const hw = L.homeworkOn(db, a.id, day);
      const give = () => {
        db.set('homework', hw ? hw.id : L.homeworkId(a.id, day), L.newHomework(a, L.homeworkTimes(a), Date.now(), day));
        toast(a.name + ' 숙제를 냈어요 (' + dateLabel(day) + ')');
      };
      const remove = async () => {
        if (hw.count > 0 && !L.homeworkDone(hw) && !(await confirmBox('하던 숙제를 없앨까요?'))) return;
        db.del('homework', hw.id);
      };
      let state1; let ctrls;
      if (!hw) {
        state1 = '숙제 없음';
        ctrls = [numIn(L.homeworkTimes(a), (n) => updAct(a, { homeworkTimes: Math.min(L.HOMEWORK_MAX, n) })), el('span', { class: 'hw-unit' }, '번'), btn('숙제 있음', give, 'primary')];
      } else if (L.homeworkDone(hw)) {
        state1 = hw.target > 1 ? '✅ ' + hw.target + '번 다 했어요' : '✅ 했어요';
        ctrls = [btn('새 숙제', give, 'primary'), btn('숙제 없음', remove)];
      } else {
        state1 = hw.target > 1 ? '📚 ' + hw.count + '/' + hw.target + '번 했어요' : '📚 아직 안 했어요';
        ctrls = [btn('숙제 없음', remove)];
      }
      return el('div', { class: 'claim hw-row' + (hw ? ' on' : '') },
        el('span', { class: 'reward-pic' }, a.icon),
        el('span', { class: 'reward-name' }, a.name, el('small', {}, ' ' + state1)),
        ...ctrls);
    });
    if (!rows.length) return null;
    // 다른 날짜에 낸 숙제 가운데 아직 안 끝난 것도 여기서 보고 없앨 수 있다
    const others = db.list('homework')
      .filter((h) => L.homeworkDate(h) !== day && !L.homeworkDone(h) && db.get('activities', h.activityId))
      .sort((x, y) => L.homeworkDate(x).localeCompare(L.homeworkDate(y)))
      .map((h) => {
        const a = db.get('activities', h.activityId);
        return el('div', { class: 'claim hw-row on' },
          el('span', { class: 'reward-pic' }, a.icon),
          el('span', { class: 'reward-name' }, a.name,
            el('small', {}, ' ' + dateLabel(L.homeworkDate(h)) + (h.target > 1 ? ' · ' + h.count + '/' + h.target + '번' : ' · 아직 안 했어요'))),
          btn('없애기', async () => { if (await confirmBox('이 숙제를 없앨까요?')) db.del('homework', h.id); }));
      });
    const kids = [
      folded ? field('숙제 날짜', el('input', {
        type: 'date', class: 'f-in', value: day,
        onchange: (e) => { state.hwDate = e.target.value || date; e.target.blur(); render(); },
      })) : null,
      el('div', { class: 'hint' }, '"숙제 있음"을 누르면 그 날짜부터 아이 화면에 숙제 칸이 생겨요. 지난 날이나 앞날도 고를 수 있어요. 횟수가 1이면 한 번 체크, 10이면 연습할 때마다 한 칸씩 체크해요.'),
      ...rows,
      others.length ? el('h3', { class: 'sub-h' }, '다른 날 숙제 (아직 안 끝남)') : null,
      ...others,
    ];
    const active = db.list('homework').filter((h) => !L.homeworkDone(h)).length;
    return folded
      ? foldPanel('📚 숙제' + (active ? ' · 진행 중 ' + active : ''), 'hwOpen', ...kids)
      : section('📚 숙제 · ' + dateLabel(day), ...kids);
  }

  // ---------- 스티커 요청 (아이가 빈 칸을 눌러 부탁한 것) ----------
  function requestCards(today) {
    const reqs = db.list('stickerRequests').filter((r) => r.status === 'pending').sort((a, b) => a.createdAt - b.createdAt);
    if (!reqs.length) return null;
    const praise = el('input', { type: 'text', class: 'f-in', placeholder: '칭찬 한마디 (비우면 "참 잘했어요!")', value: state.approveNote || '', onchange: (e) => { state.approveNote = e.target.value.trim(); } });
    const approve = (r) => {
      const sid = uid();
      const note = praise.value.trim() || '참 잘했어요! 멋져요';
      state.approveNote = '';
      db.set('stickers', sid, { shape: r.shape || state.stickerShape, date: today, note, createdAt: Date.now(), seenAt: null, requestId: r.id });
      db.patch('stickerRequests', r.id, { status: 'approved', decidedAt: Date.now(), stickerId: sid, seenAt: Date.now() });
      toast('스티커를 줬어요. 아이 화면에서 축하해요');
    };
    // 아이가 모양을 골라 부탁했으면 그 모양으로 준다. 고르지 않은 부탁만 아래에서 고른 모양으로 준다.
    return section('⭐ 스티커를 부탁했어요',
      foldBox(el('span', {}, '모양·칭찬 바꾸기 (', stickerFace(state.stickerShape), ')'), 'reqOpen',
        el('div', { class: 'hint' }, '아이가 모양을 고른 부탁은 그 모양으로 줘요. 여기서 고른 모양은 모양을 안 고른 부탁에 써요.'),
        el('div', { class: 'opts' }, stickerShapes().map((s) =>
          el('button', { class: 'opt' + (state.stickerShape === s ? ' on' : ''), onclick: () => { state.stickerShape = s; render(); } }, stickerFace(s)))),
        praise),
      ...reqs.map((r) => el('div', { class: 'claim' },
        el('span', { class: 'reward-pic' }, r.shape ? stickerFace(r.shape) : '🙋'),
        el('span', { class: 'reward-name' }, r.shape ? '이 모양 스티커 부탁' : '스티커 부탁',
          el('small', {}, ` ${dateLabel(new Date(r.createdAt + 9 * 3600000).toISOString().slice(0, 10))}`)),
        btn(el('span', {}, stickerFace(r.shape || state.stickerShape), ' 승인'), () => approve(r), 'primary'),
        btn('거절', () => db.patch('stickerRequests', r.id, { status: 'rejected', decidedAt: Date.now(), seenAt: null })))));
  }

  // ---------- 기록 달력 ----------
  function recordsView(today) {
    const ym = state.month;
    const logsByDate = {};
    for (const l of db.list('logs')) (logsByDate[l.date] = logsByDate[l.date] || []).push(l);
    const stk = {};
    for (const s of db.list('stickers')) (stk[s.date] = stk[s.date] || []).push(s);
    const acts = L.activities(db);
    const grid = el('div', { class: 'cal-grid' });
    for (const date of monthCells(ym)) {
      if (!date) { grid.append(el('div', { class: 'cell empty' })); continue; }
      const logs = logsByDate[date] || [];
      const chips = el('div', { class: 'chips' });
      for (const l of logs) {
        const a = db.get('activities', l.activityId);
        if (!a) continue;
        if (l.done === true) chips.append(el('span', { class: 'chip sm', style: { background: a.color || '#ccc' } }, a.icon));
        else if (l.done === false) chips.append(el('span', { class: 'chip sm faint' }, '✕'));
      }
      const body = el('div', { class: 'cell-body' }, chips);
      if (stk[date]) body.append(el('div', { class: 'cell-stickers' }, stk[date].map((s) => el('span', { class: 'stk' }, stickerFace(s.shape)))));
      if (!logs.length && acts.some((a) => L.isRest(db, date, a.id))) body.append(el('div', { class: 'cell-mark faint' }, '🌙'));
      grid.append(el('button', {
        class: `cell${date === today ? ' today' : ''}${date > today ? ' future' : ''}`,
        onclick: () => go({ name: 'date', date, actId: (acts.find((a) => L.isScheduled(a, date)) || acts[0] || {}).id }),
      }, el('div', { class: 'cell-num' }, dayNum(date)), body));
    }
    return section(null,
      el('div', { class: 'cal' },
        el('div', { class: 'cal-head' },
          btn('◀', () => { state.month = addMonths(ym, -1); render(); }, 'icon'),
          el('div', { class: 'cal-title' }, monthLabel(ym)),
          btn('▶', () => { state.month = addMonths(ym, 1); render(); }, 'icon')),
        el('div', { class: 'cal-grid cal-dow' }, DOW_KO.map((d, i) => el('div', { class: `dow d${i}` }, d))),
        grid),
      el('div', { class: 'hint' }, '날짜를 누르면 그날 기록을 고치거나 메모를 보낼 수 있어요'),
      notesList());
  }
  // 기록 탭 아래: 보낸 메모 전체 (최근 것부터)
  function notesList() {
    const all = L.allNotes(db);
    const shown = all.slice(0, state.notesMore ? all.length : 10);
    return el('div', { class: 'note-all' },
      el('h3', {}, `💌 보낸 메모 ${all.length}개`),
      all.length ? el('div', { class: 'note-list' }, shown.map((n) => noteItem(n, true))) : el('div', { class: 'empty-note' }, '아직 보낸 메모가 없어요'),
      all.length > shown.length ? btn(`더 보기 (${all.length - shown.length}개)`, () => { state.notesMore = true; render(); }) : null);
  }

  function dateView(v, today) {
    const acts = L.activities(db);
    const act = db.get('activities', v.actId) || acts[0];
    const parts = [];
    const chips = el('div', { class: 'opts' }, acts.map((a) => {
      const log = db.get('logs', L.logId(v.date, a.id));
      return el('button', {
        class: `opt${act && act.id === a.id ? ' on' : ''}`,
        onclick: () => { v.actId = a.id; render(); },
      }, el('span', { class: 'opt-ico' }, a.icon), a.name, log && log.done === true ? ' ✅' : log && log.done === false ? ' ✕' : '');
    }));
    parts.push(section(dateLabel(v.date), chips));
    if (act) {
      if (L.isRest(db, v.date, act.id)) parts.push(el('div', { class: 'rest-banner' }, '🌙 이날은 쉬는 날로 정해져 있어요'));
      parts.push(section(`${act.icon} ${act.name}`, recordForm({
        db, act, date: v.date, today, canEdit: true, admin: true, senderName: senderName(),
      })));
    } else parts.push(el('div', { class: 'empty-note' }, '활동이 없어요. 활동 탭에서 추가해요'));
    parts.push(noteSection(v.date));
    parts.push(homeworkSection(v.date, false));
    parts.push(giveSticker(v.date));
    return el('div', { class: 'stack' }, ...parts);
  }

  // ---------- 부모 한마디 ----------
  function noteItem(n, withDate) {
    return el('div', { class: 'note-row' },
      el('div', { class: 'note-row-text' },
        withDate ? el('small', { class: 'note-row-date' }, dateLabel(n.date)) : null,
        el('span', {}, n.text),
        el('small', { class: 'note-row-seen' }, n.seenAt ? ' · 읽었어요' : ' · 아직 안 봤어요')),
      btn('✕', async () => {
        if (!(await confirmBox('이 메모를 지울까요? 아이 화면에서도 사라져요'))) return;
        db.del('dayNotes', n.id);
        toast('메모를 지웠어요');
      }, 'icon note-del'));
  }
  function noteSection(date) {
    state.noteDraft = state.noteDraft || {};
    const ta = el('textarea', {
      class: 'note-input', rows: 2, placeholder: '아이에게 남길 한마디 (예: 오늘 멋졌어!)', value: state.noteDraft[date] || '',
      oninput: (e) => { state.noteDraft[date] = e.target.value; },
    });
    const list = L.notesOn(db, date);
    return section(`💌 ${senderName()}의 한마디 · ${dateLabel(date)}`,
      ta,
      el('div', { class: 'row' },
        btn('메모 보내기', () => {
          const text = ta.value.trim();
          if (!text) { toast('보낼 말을 적어 주세요'); return; }
          db.set('dayNotes', uid(), { date, text, createdAt: Date.now(), seenAt: null });
          state.noteDraft[date] = '';
          ta.value = '';
          toast('아이 화면에 보여 줄게요');
        }, 'primary')),
      list.length ? el('div', { class: 'note-list' }, list.map((n) => noteItem(n, false))) : null);
  }

  // ---------- 아이가 보낸 말 ----------
  const TALK_NAME = { dad: '👨 아빠에게', mom: '👩 엄마에게' };
  const timeOf = (ts) => {
    const d = new Date(ts || 0);
    return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  function kidMessagesSection() {
    const all = db.list('kidMessages').filter((m) => m.text).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    if (!all.length) return null;
    const shown = all.slice(0, state.talkMore ? all.length : 5);
    const unseen = all.filter((m) => !m.seenAt);
    // 화면에 보였으면 읽은 것으로 (잠깐 뒤에, 다른 화면으로 바로 넘어가면 그대로 둔다)
    if (unseen.length && !document.hidden) {
      setTimeout(() => {
        if (destroyed || top().name !== 'today' || document.hidden) return;
        for (const m of unseen) if (db.get('kidMessages', m.id) && !db.get('kidMessages', m.id).seenAt) db.patch('kidMessages', m.id, { seenAt: Date.now() });
      }, 2500);
    }
    return section(`💬 아이가 보낸 말${unseen.length ? ` · 새로 ${unseen.length}개` : ''}`,
      el('div', { class: 'note-list' }, shown.map((m) => el('div', { class: `note-row talk-row${m.seenAt ? '' : ' new'}` },
        el('div', { class: 'note-row-text' },
          el('small', { class: 'note-row-date' }, `${TALK_NAME[m.to] || ''} · ${timeOf(m.createdAt)}`),
          el('span', {}, m.text)),
        btn('🔊', () => speak(m.text), 'icon'),
        btn('✕', async () => {
          if (!(await confirmBox('이 말을 지울까요?'))) return;
          db.del('kidMessages', m.id);
          toast('지웠어요');
        }, 'icon note-del')))),
      all.length > shown.length ? btn(`더 보기 (${all.length - shown.length}개)`, () => { state.talkMore = true; render(); }) : null);
  }

  // ---------- 폰 알림 (텔레그램) ----------
  function pushSection() {
    const c = pushConf(db) || {};
    const save = (patchObj) => db.set('settings', 'main', { ...main(), telegram: { ...(pushConf(db) || {}), ...patchObj } });
    const ev = c.events || {};
    const toggle = (label, on, fn) => el('button', { class: `opt${on ? ' on' : ''}`, onclick: fn }, on ? '✅ ' : '⬜ ', label);
    const tokenIn = el('input', {
      type: 'password', class: 'f-in', value: c.botToken || '', placeholder: '123456789:ABC...',
      autocomplete: 'off', spellcheck: false,
    });
    const chatIn = el('input', {
      type: 'text', class: 'f-in', value: c.chatId || '', placeholder: '예: 123456789',
      inputmode: 'numeric', autocomplete: 'off', spellcheck: false,
    });
    const inputValues = () => ({ botToken: tokenIn.value.trim(), chatId: chatIn.value.trim() });
    // 화면을 다시 그릴 때 입력 중인 값이 날아가지 않게, 비어 있지 않은 입력값도 함께 저장한다
    const saveWithInputs = (patchObj) => {
      const v = inputValues();
      save({ ...(v.botToken ? { botToken: v.botToken } : {}), ...(v.chatId ? { chatId: v.chatId } : {}), ...patchObj });
    };
    return section('📱 폰 알림 (텔레그램)',
      el('div', { class: 'hint' }, '앱을 닫아 둬도 이 폰의 텔레그램으로 알림이 와요. 텔레그램 앱에서 봇을 하나 만들면 돼요 (무료, 회원가입은 텔레그램 앱에서 한 번만).'),
      el('ol', { class: 'push-steps' },
        el('li', {}, '텔레그램 ', el('b', {}, '@BotFather'), '에서 ', el('b', {}, '/newbot'), '으로 봇 만들고 ', el('b', {}, '봇 토큰'), ' 복사'),
        el('li', {}, '아래에 봇 토큰 넣고 저장한 뒤, 내 봇 방에서 ', el('b', {}, '시작(/start)'), ' 누르기'),
        el('li', {}, el('b', {}, '🔍 내 챗 ID 자동 찾기'), ' 누르기'),
        el('li', {}, el('b', {}, '🔔 시험 알림 보내기'), '로 폰에 뜨는지 확인')),
      el('div', { class: 'opts' }, toggle(c.on ? '알림 켜짐' : '알림 꺼짐', !!c.on, () => saveWithInputs({ on: !c.on }))),
      field('봇 토큰', tokenIn),
      field('챗 ID', chatIn),
      el('div', { class: 'row gap' },
        btn('저장', () => { save(inputValues()); toast('저장했어요'); }),
        btn('🔍 내 챗 ID 자동 찾기', async () => {
          const { botToken } = inputValues();
          if (!botToken) { toast('봇 토큰을 먼저 넣어 주세요'); return; }
          save({ botToken });
          const got = await findTelegramChatId(botToken);
          if (!got.ok) { toast(got.error || '챗 ID를 찾지 못했어요'); return; }
          save({ botToken, chatId: got.chatId, on: true });
          toast(`챗 ID를 찾았어요 (${got.label})`);
        }),
        btn('🔔 시험 알림 보내기', async () => {
          const v = inputValues();
          const patchObj = {};
          if (v.botToken) patchObj.botToken = v.botToken;
          if (v.chatId) patchObj.chatId = v.chatId;
          if (Object.keys(patchObj).length) save(patchObj);
          const ok = await sendPush(db, 'test', '🔔 우주 시험 알림', '이 알림이 보이면 연결됐어요', { force: true });
          toast(ok ? '보냈어요. 폰에 알림이 왔는지 봐요' : `보내지 못했어요 (${getLastPushError() || '원인 미상'})`);
        }, 'primary')),
      el('div', { class: 'q-label' }, '알려 줄 것'),
      el('div', { class: 'opts' }, PUSH_EVENTS.map((e) => toggle(e.label, ev[e.id] !== false, () => saveWithInputs({ events: { ...ev, [e.id]: ev[e.id] === false } })))),
      el('div', { class: 'opts' }, toggle('아이가 보낸 말 내용도 알림에 보이기', c.showText !== false, () => saveWithInputs({ showText: c.showText === false }))),
      el('div', { class: 'hint' }, '봇 토큰을 아는 사람은 이 봇으로 알림을 보낼 수 있어요. 다른 사람에게 알려 주지 마세요. 알림은 아이 태블릿이 인터넷에 연결돼 있을 때 보내져요. 알림이 늦게 오면 폰 설정에서 텔레그램 앱의 배터리 최적화를 꺼 주세요.'));
  }

  // ---------- 오늘 ----------
  function claimCard(c, withGive = true) {
    const sum = L.stickerSummary(db);
    return el('div', { class: 'claim' },
      el('span', { class: 'reward-pic' }, c.picture || '🎁'),
      el('span', { class: 'reward-name' }, c.name, el('small', {}, ` ⭐ ${c.cost}개`)),
      withGive ? btn('승인', () => {
        const have = sum.earned - sum.spent; // 요청 때 잡아 둔 스티커는 아직 차감 전이므로 실제 남은 수로 본다
        if (have < c.cost) { toast(`스티커가 모자라요 (${have}/${c.cost})`); return; }
        db.patch('claims', c.id, { status: 'given', givenAt: Date.now(), seenAt: null }); // 승인하는 순간 스티커를 회수하고 보상을 준다
        toast('승인했어요. 스티커를 회수하고 보상을 줬어요');
      }, 'primary') : null,
      withGive ? btn('거절', () => db.patch('claims', c.id, { status: 'cancelled' })) : null);
  }

  function todayView(today) {
    const acts = L.activities(db);
    const sum = L.stickerSummary(db);
    const pend = db.list('claims').filter((c) => c.status === 'pending');
    const parts = [];
    // 한눈에 보는 요약은 맨 위에, 확인할 일(부탁·보상)은 그 아래에
    parts.push(el('div', { class: 'sum-row' },
      el('div', { class: 'sum' }, el('b', {}, sum.earned), '받은 스티커'),
      el('div', { class: 'sum' }, el('b', {}, sum.available), '쓸 수 있는'),
      el('div', { class: 'sum' }, el('b', {}, db.list('badges').filter((b) => !b.revoked).length), '배지')));
    const talk = kidMessagesSection();
    if (talk) parts.push(talk);
    const reqs = requestCards(today);
    if (reqs) parts.push(reqs);
    if (pend.length) parts.push(section('🎁 보상을 기다려요', ...pend.map((c) => claimCard(c))));
    const list = el('div', { class: 'task-cards' });
    for (const a of acts) {
      const log = db.get('logs', L.logId(today, a.id));
      const sched = L.isScheduled(a, today);
      if (!sched && !(log && log.done != null)) continue;
      const st = !log || log.done == null ? '아직' : log.done ? '했어요' : '안 했어요';
      list.append(el('button', {
        class: 'task ' + (!log || log.done == null ? 'none' : log.done ? 'done' : 'skip'), style: { '--ac': a.color || '#8a6ce0' },
        onclick: () => go({ name: 'date', date: today, actId: a.id }),
      }, el('span', { class: 'task-ico' }, a.icon), el('span', { class: 'task-name' }, a.name),
      el('span', { class: 'task-state' }, log && log.done === true && log.fun ? face(log.fun, 28) : null, st)));
    }
    if (!list.children.length) list.append(el('div', { class: 'empty-note' }, '오늘은 정해진 활동이 없어요'));
    parts.push(section('오늘 · ' + dateLabel(today), list,
      btn('다른 날 기록 고치기', () => setRoot('records'))));
    parts.push(noteSection(today));
    parts.push(homeworkSection(today, true));
    parts.push(giveSticker(today, true));
    return el('div', { class: 'stack' }, ...parts);
  }

  // ---------- 활동 ----------
  function actsView() {
    const acts = L.activities(db, { hidden: true });
    const reorder = (i, d) => {
      const arr = [...acts];
      const j = i + d;
      if (j < 0 || j >= arr.length) return;
      [arr[i], arr[j]] = [arr[j], arr[i]];
      arr.forEach((a, k) => { if (a.order !== k + 1) updAct(a, { order: k + 1 }); });
    };
    const list = el('div', { class: 'stack' });
    acts.forEach((a, i) => {
      list.append(el('div', { class: `act-row${a.status === 'hidden' ? ' dim' : ''}` },
        el('span', { class: 'task-ico' }, a.icon),
        el('div', { class: 'act-info' }, el('b', {}, a.name),
          el('small', {}, `${a.category || ''} · ${(a.days || []).map((d) => DOW_KO[d]).join('·') || '요일 없음'}${a.status === 'hidden' ? ' · 숨김' : ''}`)),
        btn('▲', () => reorder(i, -1), 'icon'), btn('▼', () => reorder(i, 1), 'icon'),
        btn('고치기', () => go({ name: 'actEdit', id: a.id }))));
    });
    if (!acts.length) list.append(el('div', { class: 'empty-note' }, '활동이 없어요'));
    list.append(btn('＋ 활동 추가', () => {
      const id = uid();
      db.set('activities', id, {
        name: '새 활동', icon: '⭐', color: '#6c4bd6', category: '기타', days: [], kind: 'basic', fields: [],
        status: 'active', order: acts.length + 1,
      });
      go({ name: 'actEdit', id });
    }, 'primary big'));
    return list;
  }

  function fieldEditor(act) {
    const fields = act.fields || [];
    const setFields = (f) => updAct(act, { fields: f });
    const patchField = (i, p) => setFields(fields.map((f, k) => (k === i ? { ...f, ...p } : f)));
    const box = el('div', { class: 'stack' });
    fields.forEach((f, i) => {
      const card = el('div', { class: `field-card${f.archived ? ' dim' : ''}` },
        field('질문', textIn(f.label, (v) => patchField(i, { label: v || '항목' }))),
        field('종류', el('select', {
          class: 'f-in', onchange: (e) => patchField(i, { type: e.target.value, options: f.options || [] }),
        }, [['single', '하나 고르기'], ['multi', '여러 개 고르기'], ['number', '숫자 (+/−)'], ['photo', '사진']].map(([v, t]) =>
          el('option', { value: v, selected: f.type === v }, t)))));
      if (f.type === 'single' || f.type === 'multi') {
        (f.options || []).forEach((o, k) => {
          const setOpts = (opts) => patchField(i, { options: opts });
          card.append(el('div', { class: 'opt-edit' },
            textIn(o.icon, (v) => setOpts(f.options.map((x, n) => (n === k ? { ...x, icon: v } : x))), { class: 'f-in emoji', placeholder: '🙂', maxLength: 4 }),
            textIn(o.label, (v) => setOpts(f.options.map((x, n) => (n === k ? { ...x, label: v || '선택' } : x))), { placeholder: '선택지' }),
            btn('✕', () => setOpts(f.options.filter((_, n) => n !== k)), 'icon')));
        });
        card.append(btn('＋ 선택지', () => patchField(i, { options: [...(f.options || []), { id: uid(), label: '새 선택지', icon: '' }] })));
      }
      card.append(el('div', { class: 'row gap' },
        btn(f.archived ? '다시 보이기' : '숨기기 (기록은 남아요)', () => patchField(i, { archived: !f.archived })),
        btn('지우기', async () => { if (await confirmBox('이 항목을 지울까요? 기록된 값은 안 보이게 돼요')) setFields(fields.filter((_, k) => k !== i)); })));
      box.append(card);
    });
    box.append(btn('＋ 입력 항목 추가', () => setFields([...fields, { id: uid(), label: '새 항목', type: 'single', options: [{ id: uid(), label: '좋아요', icon: '👍' }] }])));
    return box;
  }

  function colorEditor(act) {
    const colors = [...(act.colors || [])].sort((a, b) => (a.order || 0) - (b.order || 0));
    const setColors = (c) => updAct(act, { colors: c.map((x, i) => ({ ...x, order: i + 1 })) });
    const patchC = (i, p) => setColors(colors.map((c, k) => (k === i ? { ...c, ...p } : c)));
    const move = (i, d) => {
      const j = i + d;
      if (j < 0 || j >= colors.length) return;
      const arr = [...colors];
      [arr[i], arr[j]] = [arr[j], arr[i]];
      setColors(arr);
    };
    const box = el('div', { class: 'stack' }, field('배지 받는 개수', numIn(act.badgeCount || L.DEFAULT_CLIMB_EVERY, (n) => updAct(act, { badgeCount: n }))));
    colors.forEach((c, i) => {
      box.append(el('div', { class: `opt-edit${c.hidden ? ' dim' : ''}` },
        tape(c.hex, 38, 18),
        textIn(c.name, (v) => patchC(i, { name: v || '색' })),
        el('input', { type: 'color', class: 'color-in', value: c.hex, onchange: (e) => patchC(i, { hex: e.target.value }) }),
        btn('▲', () => move(i, -1), 'icon'), btn('▼', () => move(i, 1), 'icon'),
        btn(c.hidden ? '보이기' : '숨기기', () => patchC(i, { hidden: !c.hidden }))));
    });
    box.append(btn('＋ 색 추가 (더 어려운 난이도)', () => setColors([...colors, { id: uid(), name: '새 색', hex: '#4c8df6' }])));
    box.append(el('div', { class: 'hint' }, '순서가 아래일수록 어려운 색이에요. 숨긴 색은 아이 화면에서 안 보이지만 기록은 남아요.'));
    return box;
  }

  function actEditView(v) {
    const act = db.get('activities', v.id);
    if (!act) return el('div', { class: 'empty-note' }, '활동이 없어요');
    const icons = el('div', { class: 'opts' }, EMOJIS.map((e) =>
      el('button', { class: `opt${act.icon === e ? ' on' : ''}`, onclick: () => updAct(act, { icon: e }) }, e)));
    const days = el('div', { class: 'opts' }, DOW_KO.map((d, i) => {
      const on = (act.days || []).includes(i);
      return el('button', {
        class: `opt${on ? ' on' : ''}`,
        onclick: () => updAct(act, { days: on ? act.days.filter((x) => x !== i) : [...(act.days || []), i].sort() }),
      }, d);
    }));
    const parts = [
      section('기본',
        field('이름', textIn(act.name, (t) => updAct(act, { name: t || '활동' }))),
        field('그림', textIn(act.icon, (t) => updAct(act, { icon: t || '⭐' }), { class: 'f-in emoji', maxLength: 4 })), icons,
        field('색', el('input', { type: 'color', class: 'color-in', value: act.color || '#6c4bd6', onchange: (e) => updAct(act, { color: e.target.value }) })),
        field('분류', textIn(act.category, (t) => updAct(act, { category: t }), { list: 'cats', placeholder: '운동 / 학원' }),
          el('datalist', { id: 'cats' }, ['운동', '학원', '기타'].map((c) => el('option', { value: c })))),
        el('div', { class: 'q-label' }, '하는 요일'), days,
        field('참여 배지 (몇 번마다)', numIn(act.badgeEvery || L.DEFAULT_ATTEND_EVERY, (n) => updAct(act, { badgeEvery: n }))),
        field('종류', el('select', {
          class: 'f-in',
          onchange: (e) => {
            const kind = e.target.value;
            const patch = { kind };
            if (kind === 'climbing' && !(act.colors || []).length) { patch.colors = L.DEFAULT_COLORS.map((c) => ({ ...c })); patch.badgeCount = act.badgeCount || L.DEFAULT_CLIMB_EVERY; }
            updAct(act, patch);
          },
        }, [['basic', '일반'], ['climbing', '클라이밍 (색깔 레벨)']].map(([k, t]) => el('option', { value: k, selected: act.kind === k }, t))))),
    ];
    if (act.kind === 'climbing') parts.push(section('클라이밍 색깔 (쉬운 색 → 어려운 색)', colorEditor(act)));
    parts.push(section('기록할 항목 (했어요일 때 아이가 고르는 것)', fieldEditor(act)));
    parts.push(section('관리',
      btn(act.status === 'hidden' ? '다시 보이기' : '아이 화면에서 숨기기 (기록은 남아요)', () => updAct(act, { status: act.status === 'hidden' ? 'active' : 'hidden' }), 'big'),
      btn('이 활동과 기록 모두 지우기', async () => {
        if (!(await confirmBox(`'${act.name}'과 그 기록·배지를 모두 지울까요? 되돌릴 수 없어요`, { yes: '지우기', no: '그만' }))) return;
        for (const l of L.logsOf(db, act.id)) db.del('logs', l.id);
        for (const b of db.list('badges').filter((x) => x.actId === act.id)) db.del('badges', b.id);
        for (const h of db.list('homework').filter((x) => x.activityId === act.id)) db.del('homework', h.id);
        db.del('activities', act.id);
        state.stack = [{ name: 'acts' }];
        render();
      }, 'danger big')));
    return el('div', { class: 'stack' }, ...parts);
  }

  // ---------- 쉬는 날 ----------
  function restView(today) {
    const acts = L.activities(db);
    const draft = state.restDraft || (state.restDraft = { from: today, to: today, all: true, ids: [], note: '' });
    const scope = el('div', { class: 'opts' },
      el('button', { class: `opt${draft.all ? ' on' : ''}`, onclick: () => { draft.all = true; render(); } }, '모든 활동'),
      ...acts.map((a) => el('button', {
        class: `opt${!draft.all && draft.ids.includes(a.id) ? ' on' : ''}`,
        onclick: () => {
          draft.all = false;
          draft.ids = draft.ids.includes(a.id) ? draft.ids.filter((x) => x !== a.id) : [...draft.ids, a.id];
          render();
        },
      }, a.icon, ' ', a.name)));
    const add = section('쉬는 날 추가',
      field('시작', el('input', { type: 'date', class: 'f-in', value: draft.from, onchange: (e) => { draft.from = e.target.value; if (draft.to < draft.from) draft.to = draft.from; render(); } })),
      field('끝', el('input', { type: 'date', class: 'f-in', value: draft.to, onchange: (e) => { draft.to = e.target.value; } })),
      scope,
      field('메모', textIn(draft.note, (t) => { draft.note = t; }, { placeholder: '예: 여름방학' })),
      btn('쉬는 날로 정하기', () => {
        if (!draft.from || !draft.to || draft.to < draft.from) { toast('날짜를 다시 확인해요'); return; }
        if (!draft.all && !draft.ids.length) { toast('활동을 골라요'); return; }
        db.set('restDays', uid(), { from: draft.from, to: draft.to, activityIds: draft.all ? 'all' : draft.ids, note: draft.note || null, createdAt: Date.now() });
        state.restDraft = null;
        toast('저장했어요');
      }, 'primary big'));
    const rest = db.list('restDays').sort((a, b) => b.from.localeCompare(a.from));
    const list = section('정해 둔 쉬는 날', ...rest.map((r) => {
      const names = r.activityIds === 'all' ? '모든 활동' : (r.activityIds || []).map((id) => (db.get('activities', id) || {}).name).filter(Boolean).join(', ');
      return el('div', { class: 'claim' },
        el('span', { class: 'reward-name' }, r.from === r.to ? dateLabel(r.from) : `${dateLabel(r.from)} ~ ${dateLabel(r.to)}`,
          el('small', {}, ` ${names}${r.note ? ` · ${r.note}` : ''}`)),
        btn('지우기', () => db.del('restDays', r.id)));
    }), rest.length ? null : el('div', { class: 'empty-note' }, '없어요'));
    return el('div', { class: 'stack' }, add, list);
  }

  // ---------- 배지 ----------
  function badgesView() {
    const parts = [];
    for (const a of L.activities(db, { hidden: true })) {
      const list = db.list('badges').filter((b) => b.actId === a.id).sort((x, y) => x.kind.localeCompare(y.kind) || (x.key || '').localeCompare(y.key || '') || x.n - y.n);
      if (!list.length) continue;
      parts.push(section(`${a.icon} ${a.name}`, ...list.map((b) => {
        const c = b.kind === 'climbColor' ? (a.colors || []).find((x) => x.id === b.key) : null;
        return el('div', { class: `claim${b.revoked ? ' dim' : ''}` },
          medal({ fill: c ? c.hex : '#ffd34d', icon: c ? '★' : a.icon, size: 34 }),
          el('span', { class: 'reward-name' }, b.kind === 'attend' ? `참여 배지 ${b.n}` : `${c ? c.name : ''} 배지 ${b.n}`,
            el('small', {}, ` ${b.achievedOn || ''}${b.revoked ? ' · 회수됨' : ''}`)),
          btn(b.revoked ? '되돌리기' : '회수', () => db.patch('badges', b.id, { revoked: !b.revoked })));
      })));
    }
    if (!parts.length) parts.push(el('div', { class: 'empty-note' }, '아직 받은 배지가 없어요'));
    return el('div', { class: 'stack' }, el('div', { class: 'hint' }, '배지는 기록에 맞춰 자동으로 생기고, 기록을 지우면 함께 없어져요. 잘못 받은 배지는 회수해요. 회수한 배지는 다시 생기지 않아요.'), ...parts);
  }

  // ---------- 스티커 ----------
  function stickersView(today) {
    const sum = L.stickerSummary(db);
    const list = db.list('stickers').sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
    return el('div', { class: 'stack' },
      requestCards(today),
      section('스티커 수', el('div', { class: 'sum-row' },
        el('div', { class: 'sum' }, el('b', {}, sum.earned), '받은 전체'),
        el('div', { class: 'sum' }, el('b', {}, sum.spent), '보상에 쓴'),
        el('div', { class: 'sum' }, el('b', {}, sum.available), '쓸 수 있는'))),
      section('스티커판 칸 수',
        el('div', { class: 'hint' }, '아이 화면 칭찬스티커 탭의 판 크기예요. 칸이 다 차면 다음 판으로 넘어가요. 이미 받은 스티커는 그대로예요.'),
        field('칸 수', numIn(L.stickerBoard(db).size, (n) => db.set('settings', 'main', { ...main(), stickerBoardSize: Math.min(200, Math.max(5, n)) }), 5))),
      section('스티커·보상을 부탁받는 사람',
        el('div', { class: 'hint' }, '아이가 스티커나 보상을 부탁하면 "○○에게 부탁했어요"라고 나와요.'),
        field('이름', textIn(main().stickerParent || L.DEFAULT_STICKER_PARENT, (t) => db.set('settings', 'main', { ...main(), stickerParent: t || L.DEFAULT_STICKER_PARENT })))),
      giveSticker(today, false, true),
      section('붙인 스티커', ...list.map((s) => el('div', { class: 'claim' },
        el('span', { class: 'reward-pic' }, stickerFace(s.shape)),
        el('span', { class: 'reward-name' }, dateLabel(s.date), el('small', {}, s.note ? ` ${s.note}` : '')),
        btn('떼기', async () => { if (await confirmBox('이 스티커를 뗄까요?')) db.del('stickers', s.id); }))),
      list.length ? null : el('div', { class: 'empty-note' }, '없어요')));
  }

  // ---------- 보상 ----------
  function rewardsView() {
    const rewards = db.list('rewards').sort((a, b) => (a.order || 0) - (b.order || 0));
    // 순서 바꾸기: 위아래로 한 칸씩 옮기고 번호를 다시 매긴다 (아이 화면 보상 목록도 이 순서)
    const move = (i, d) => {
      const j = i + d;
      if (j < 0 || j >= rewards.length) return;
      const arr = [...rewards];
      [arr[i], arr[j]] = [arr[j], arr[i]];
      arr.forEach((r, k) => { if (r.order !== k + 1) db.patch('rewards', r.id, { order: k + 1 }); });
    };
    const gotOf = (r) => db.list('claims').filter((c) => c.status === 'given' && c.rewardId === r.id).length;
    const edit = section('보상 목록', ...rewards.map((r, i) => el('div', { class: `field-card${r.hidden ? ' dim' : ''}` },
      el('small', { class: 'reward-got' }, `받은 횟수 ${gotOf(r)}번`),
      el('div', { class: 'opt-edit' },
        textIn(r.picture, (v) => db.patch('rewards', r.id, { picture: v || '🎁' }), { class: 'f-in emoji', maxLength: 4 }),
        textIn(r.name, (v) => db.patch('rewards', r.id, { name: v || '보상' }), { placeholder: '보상 이름' }),
        btn('▲', () => move(i, -1), 'icon'), btn('▼', () => move(i, 1), 'icon')),
      field('필요한 스티커', numIn(r.cost, (n) => db.patch('rewards', r.id, { cost: n }))),
      el('div', { class: 'row gap' },
        btn(r.hidden ? '다시 보이기' : '숨기기', () => db.patch('rewards', r.id, { hidden: !r.hidden })),
        btn('바로 주기', async () => {
          const sum = L.stickerSummary(db);
          if (sum.available < r.cost && !(await confirmBox(`스티커가 모자라요 (${sum.available}/${r.cost}). 그래도 줄까요?`))) return;
          db.set('claims', uid(), { rewardId: r.id, name: r.name, picture: r.picture || '🎁', cost: r.cost, status: 'given', createdAt: Date.now(), givenAt: Date.now(), seenAt: null });
          toast('줬어요. 스티커에서 빠져요');
        }),
        btn('지우기', async () => { if (await confirmBox('이 보상을 지울까요?')) db.del('rewards', r.id); })))),
    btn('＋ 보상 추가', () => db.set('rewards', uid(), { name: '새 보상', picture: '🎁', cost: 10, order: rewards.length + 1, hidden: false }), 'primary big'));
    const pend = db.list('claims').filter((c) => c.status === 'pending');
    const given = db.list('claims').filter((c) => c.status === 'given').sort((a, b) => (b.givenAt || 0) - (a.givenAt || 0)).slice(0, 10);
    return el('div', { class: 'stack' },
      section('받고 싶어요', ...pend.map((c) => claimCard(c)), pend.length ? null : el('div', { class: 'empty-note' }, '없어요')),
      edit,
      section('준 기록', ...given.map((c) => el('div', { class: 'claim' },
        el('span', { class: 'reward-pic' }, c.picture || '🎁'),
        el('span', { class: 'reward-name' }, c.name, el('small', {}, ` ⭐ ${c.cost}개 · ${c.givenAt ? dateLabel(new Date(c.givenAt + 9 * 3600000).toISOString().slice(0, 10)) : ''}`)))),
      given.length ? null : el('div', { class: 'empty-note' }, '없어요')));
  }

  // ---------- 아이 화면 미리보기 ----------
  function previewView() {
    const acts = L.activities(db);
    const climb = acts.find((a) => a.kind === 'climbing');
    const act0 = acts[0];
    const samples = [
      ['👍 했어요 칭찬', () => praiseDone(act0 || { name: '활동', icon: '👍' })],
      ['🏅 참여 배지', () => celebrate({ title: `${act0 ? act0.name : '활동'} 배지!`, sub: '5번 했어요', visual: medal({ fill: '#ffd34d', icon: act0 ? act0.icon : '⭐', size: 150 }), say: '배지를 받았어요! 축하해요' })],
      ['🧗 색깔 배지', () => celebrate({ title: '주황 배지!', sub: '주황 문제를 5개 풀었어요', visual: medal({ fill: '#FF8A00', icon: '★', size: 150 }), say: '주황 배지를 받았어요! 축하해요' })],
      ['⬆️ 레벨 업', () => celebrate({ title: '레벨 업! 노랑 레벨', sub: `${climb ? climb.name : '클라이밍'}에서 노랑 문제를 풀었어요`, visual: tape('#FFD400', 200, 90), say: '레벨 업! 이제 노랑 레벨이에요' })],
      ['📚 숙제 완료', () => celebrate({ title: '숙제 다 했어요!', sub: '참 잘했어요', visual: el('div', { class: 'big-emoji' }, '📚'), say: '숙제를 다 했어요! 참 잘했어요' })],
      ['🎉 이번 주 완료', () => celebrate({ title: '이번 주 모두 완료!', sub: '이번 주 활동을 다 했어요', visual: el('div', { class: 'big-emoji' }, '🎉'), say: '이번 주 활동을 모두 했어요! 대단해요' })],
      ['⭐ 칭찬 스티커', () => celebrate({ title: '칭찬 스티커!', sub: '오늘 멋졌어', visual: el('div', { class: 'big-emoji' }, '⭐'), say: '칭찬 스티커를 받았어요! 최고예요' })],
      ['🎁 보상', () => celebrate({ title: '아이스크림 받았어요!', sub: '스티커로 바꿨어요', visual: el('div', { class: 'big-emoji' }, '🍦'), say: '아이스크림 받았어요! 축하해요' })],
      ['💌 한마디', () => celebrate({ title: `${senderName()}의 한마디`, sub: '오늘도 최고였어!', visual: el('div', { class: 'big-emoji' }, '💌'), say: '오늘도 최고였어!' })],
    ];
    const holder = el('div', { class: 'preview-frame', id: 'preview-root' });
    return el('div', { class: 'stack' },
      el('div', { class: 'ro-banner' }, '👀 볼 수만 있어요. 눌러도 기록은 바뀌지 않아요'),
      holder,
      section('축하 화면 미리 보기', el('div', { class: 'opts' }, samples.map(([t, fn]) => btn(t, fn)))));
  }

  // ---------- 설정 ----------
  function qrBlock(title, mode, desc) {
    const link = joinLink(db.familyKey, mode);
    const holder = el('div', { class: 'qr-holder' }, '만드는 중...');
    qrSvg(link, 220).then((n) => {
      clear(holder);
      holder.append(n || el('div', { class: 'empty-note' }, 'QR을 만들지 못했어요 (인터넷 확인). 아래 주소를 쓰세요'));
    });
    return section(title, el('div', { class: 'hint' }, desc), holder,
      el('textarea', { class: 'link-text', readOnly: true, rows: 3, value: link, onclick: (e) => e.target.select() }),
      btn('주소 복사', async () => {
        try { await navigator.clipboard.writeText(link); toast('복사했어요'); } catch (e) { toast('길게 눌러 복사해요'); }
      }));
  }

  // ---------- 아침미션 · 잠자기 설정 ----------
  function routinesView(today) {
    const kind = state.rtKind || 'morning';
    const r = L.routine(db, kind);
    const save = (patch) => { const { kind: _k, ...rest } = r; db.set('settings', L.routineDocId(kind), { ...rest, ...patch }); };
    const timeIn = (value, onChange) => el('input', {
      type: 'time', class: 'f-in rt-time', value, step: 300,
      onchange: (e) => { if (e.target.value) onChange(e.target.value); e.target.blur(); },
    });
    // 그림 고르기: 그림을 누르면 아래에 고를 그림들이 펼쳐진다
    const iconPick = (key, icon, onPick) => {
      const open = state.rtPick === key;
      return [
        el('button', { class: 'btn icon rt-ico' + (open ? ' on' : ''), onclick: () => { state.rtPick = open ? null : key; render(); }, 'aria-label': '그림 바꾸기' }, icon || '⭐'),
        open ? el('div', { class: 'opts rt-icons' }, L.ROUTINE_ICONS.map((ic) =>
          el('button', { class: 'opt' + (ic === icon ? ' on' : ''), onclick: () => { state.rtPick = null; onPick(ic); } }, ic))) : null,
      ];
    };
    const prog = L.routineProgress(db, today, kind);
    const done = L.routineDone(db, today, kind);

    const tabsRow = el('div', { class: 'opts' }, L.ROUTINE_KINDS.map((k) => {
      const x = L.routine(db, k);
      return el('button', { class: 'opt' + (k === kind ? ' on' : ''), onclick: () => { state.rtKind = k; state.rtPick = null; render(); } }, `${x.icon} ${x.name}`);
    }));

    const events = L.sortedEvents(r);
    const setEvents = (list) => save({ events: list });
    const eventRows = events.map((e) => el('div', { class: 'rt-row' },
      ...iconPick('ev_' + e.id, e.icon, (ic) => setEvents(events.map((x) => (x.id === e.id ? { ...x, icon: ic } : x)))),
      timeIn(e.time, (t) => setEvents(events.map((x) => (x.id === e.id ? { ...x, time: t } : x)))),
      textIn(e.label, (v) => setEvents(events.map((x) => (x.id === e.id ? { ...x, label: v || '일정' } : x)))),
      btn('✕', async () => { if (await confirmBox(`"${e.label}" 일정을 지울까요?`)) setEvents(events.filter((x) => x.id !== e.id)); }, 'icon rt-del')));

    const missions = r.missions || [];
    const setMissions = (list) => save({ missions: list });
    const move = (i, d) => {
      const j = i + d;
      if (j < 0 || j >= missions.length) return;
      const arr = [...missions];
      [arr[i], arr[j]] = [arr[j], arr[i]];
      setMissions(arr);
    };
    const missionRows = missions.map((m, i) => el('div', { class: 'rt-row' },
      ...iconPick('ms_' + m.id, m.icon, (ic) => setMissions(missions.map((x) => (x.id === m.id ? { ...x, icon: ic } : x)))),
      textIn(m.label, (v) => setMissions(missions.map((x) => (x.id === m.id ? { ...x, label: v || '미션' } : x)))),
      el('span', { class: 'rt-today' }, done[m.id] ? '✅' : ''),
      btn('▲', () => move(i, -1), 'icon'), btn('▼', () => move(i, 1), 'icon'),
      btn('✕', async () => { if (await confirmBox(`"${m.label}" 미션을 지울까요?`)) setMissions(missions.filter((x) => x.id !== m.id)); }, 'icon rt-del')));

    return el('div', { class: 'stack' },
      tabsRow,
      section(`오늘 ${r.name}`,
        el('div', { class: 'hint' }, prog.total ? `${prog.done} / ${prog.total}개 했어요${prog.all ? ' 🎉' : ''}` : '미션이 없어요'),
        prog.done ? btn('오늘 한 것 모두 지우기', async () => {
          if (await confirmBox(`오늘 ${r.name} 기록을 지울까요?`)) db.del('routineDays', L.routineDayId(today, kind));
        }) : null),
      section('⏰ 시간 바',
        el('div', { class: 'hint' }, '아이 화면 맨 위에 이 시간만큼 가로 바로 보여 주고, 지금 시각을 표시해요.'),
        field('시작', timeIn(r.start, (t) => save({ start: t }))),
        field('끝', timeIn(r.end, (t) => save({ end: t })))),
      section('📍 시간 바에 표시할 일정',
        el('div', { class: 'hint' }, '예: 8시 20분 유치원 등원. 아이 화면에서 "등원까지 몇 분 남았어요"라고 알려 줘요.'),
        ...eventRows,
        btn('＋ 일정 추가', () => setEvents([...events, { id: uid(), time: L.fromMin(Math.min(L.routineRange(r)[1], L.routineRange(r)[0] + 60)), label: '새 일정', icon: '📍' }]))),
      section('🧩 미션',
        el('div', { class: 'hint' }, '아이가 그림 카드를 눌러 했어요로 체크해요. 그림을 누르면 바꿀 수 있어요. ✅는 오늘 한 미션이에요.'),
        ...missionRows,
        btn('＋ 미션 추가', () => setMissions([...missions, { id: uid(), label: '새 미션', icon: '⭐' }]))),
      el('div', { class: 'row gap' },
        btn('기본값으로 되돌리기', async () => {
          if (await confirmBox(`${r.name}의 시간·일정·미션을 처음 상태로 되돌릴까요?`)) db.del('settings', L.routineDocId(kind));
        })));
  }

  // ---------- 읽어주기 목소리 (이 기기에 있는 한국어 목소리 중에서 고른다) ----------
  function ttsVoiceSection() {
    const sel = el('select', {
      class: 'f-in',
      onchange: (e) => { setTtsVoicePref(e.target.value); toast('목소리 설정을 저장했어요'); },
    });
    const fill = () => {
      const cur = getTtsVoicePref();
      clear(sel);
      sel.append(
        el('option', { value: '' }, '자동 (기기 기본 한국어 우선)'),
        el('option', { value: 'system' }, '예전 방식 (기기 기본 그대로)'),
        ...listKoreanVoices().map((v) => el('option', { value: v.voiceURI || v.name }, `${v.name}${v.default ? ' · 기본' : ''}`)));
      sel.value = cur;
      if (sel.selectedIndex < 0) sel.value = ''; // 저장해 둔 목소리가 이 기기에 없으면 자동으로 보인다
    };
    fill();
    // 목소리 목록이 늦게 올 때(voiceschanged)도 다시 채운다
    if ('speechSynthesis' in window) {
      const onVoices = () => {
        if (!sel.isConnected) {
          try { speechSynthesis.removeEventListener('voiceschanged', onVoices); } catch (e) { /* 무시 */ }
          return;
        }
        fill();
      };
      try { speechSynthesis.addEventListener('voiceschanged', onVoices); } catch (e) { /* 무시 */ }
    }
    return section('🔊 읽어주기 목소리',
      el('div', { class: 'hint' }, '아이 화면에서 읽어 줄 때 쓰는 목소리예요. 이 기기에 있는 한국어 목소리 가운데 고를 수 있어요. "🔊 들어보기"로 미리 들어 봐요.'),
      field('목소리', sel),
      el('div', { class: 'row gap' }, btn('🔊 들어보기', () => speak('우주야, 오늘도 정말 잘했어!'))));
  }

  function settingsView() {
    const perm = 'Notification' in window ? Notification.permission : 'none';
    const parts = [
      section('알림',
        el('div', { class: 'hint' }, '아이가 스티커나 보상을 부탁하면 이 폰에 알려 줘요. 앱 화면을 내려 둔 동안에 오고, 앱을 완전히 닫으면 오지 않아요. 앱을 닫아도 받으려면 아래 "폰 알림 (텔레그램)"을 켜요.'),
        perm === 'granted' ? el('span', { class: 'pill' }, '🔔 알림이 켜져 있어요')
          : perm === 'denied' ? el('div', { class: 'empty-note' }, '이 기기에서 알림이 막혀 있어요. 브라우저(앱) 설정에서 알림을 허용해요')
            : perm === 'none' ? el('div', { class: 'empty-note' }, '이 기기는 알림을 쓸 수 없어요')
              : btn('🔔 알림 켜기', () => { Promise.resolve(Notification.requestPermission()).then(() => render()).catch(() => {}); }, 'primary')),
      pushSection(),
      section('한마디 보내는 이름',
        field('아이에게 보이는 이름', textIn(senderName(), (t) => db.set('settings', 'main', { ...main(), senderName: t || '엄마' })))),
      ttsVoiceSection(),
      qrBlock('📱 태블릿 연결 QR', 'kid', '아이 태블릿 Chrome에서 이 앱 주소를 열고, 처음 화면에서 이 QR을 찍거나 아래 주소를 붙여 넣어요.'),
      qrBlock('🧑 관리자 추가 QR', 'admin', '다른 부모님 폰을 관리자로 연결할 때 써요.'),
      section('데이터',
        btn('💾 기록 내려받기 (JSON)', () => {
          const blob = new Blob([JSON.stringify(db.exportAll(), null, 2)], { type: 'application/json' });
          const a = el('a', { href: URL.createObjectURL(blob), download: `우주-기록-${todayStr()}.json` });
          document.body.append(a); a.click(); a.remove();
        }, 'big'),
        el('div', { class: 'hint' }, db.mode === 'local'
          ? '지금은 체험 모드예요. 이 기기에만 저장돼요. firebase-config.js를 채우면 기기끼리 연결돼요.'
          : '사진은 내려받는 파일에 들어가지 않아요.')),
    ];
    if (db.mode === 'local' && onSwitchRole) parts.push(section('체험 모드', btn('🧒 아이 화면으로 바꾸기', onSwitchRole, 'big')));
    parts.push(section('이 기기 연결 해제', el('div', { class: 'hint' }, '이 기기에서만 연결을 끊어요. 기록은 지워지지 않아요.'),
      btn('연결 끊기', async () => { if (await confirmBox('이 기기의 연결을 끊을까요?') && onReset) onReset(); }, 'danger')));
    return el('div', { class: 'stack' }, ...parts);
  }

  // ---------- 그리기 ----------
  function stopPreview() { if (previewHandle) { previewHandle.destroy(); previewHandle = null; } }

  function render() {
    if (destroyed) return;
    const v = top();
    if (typingIn(root, render)) { pendingRender = true; return; }
    pendingRender = false;
    setBackLevel(state.stack.length - 1);
    if (v.name === 'preview' && previewHandle) return; // 미리보기는 스스로 갱신한다
    stopPreview();

    const today = todayStr();
    const oldMain = root.querySelector('.a-main');
    const scroll = oldMain ? oldMain.scrollTop : 0;
    const sameView = oldMain && oldMain.dataset.view === v.name;

    let body;
    switch (v.name) {
      case 'today': body = todayView(today); break;
      case 'records': body = recordsView(today); break;
      case 'date': body = dateView(v, today); break;
      case 'acts': body = actsView(); break;
      case 'actEdit': body = actEditView(v); break;
      case 'rest': body = restView(today); break;
      case 'badges': body = badgesView(); break;
      case 'stickers': body = stickersView(today); break;
      case 'rewards': body = rewardsView(); break;
      case 'preview': body = previewView(); break;
      case 'settings': body = settingsView(); break;
      case 'routines': body = routinesView(today); break;
      default: body = el('div', {});
    }
    const rootName = state.stack[0].name;
    const todo = db.list('stickerRequests').filter((r) => r.status === 'pending').length + db.list('claims').filter((c) => c.status === 'pending').length;
    const navItem = (name, icon, label) => el('button', {
      class: `nav-item${rootName === name ? ' on' : ''}`, onclick: () => setRoot(name),
    }, el('span', { class: 'nav-ico' }, icon), label, name === 'today' && todo ? el('span', { class: 'nav-badge' }, todo) : null);

    clear(root);
    root.append(el('div', { class: 'admin' + (v.name === 'preview' ? '' : ' compact') },
      el('header', { class: 'a-head' },
        state.stack.length > 1 ? btn('‹', back, 'icon') : el('span', { class: 'a-logo' }, '🚀'),
        el('h1', {}, SECTION_TITLE[v.name] || ''),
        el('span', { class: 'a-sub' }, db.mode === 'local' ? '체험 모드' : ''),
        el('span', { class: 'ver', title: '앱 버전' }, APP_VERSION)),
      el('main', { class: 'a-main', dataset: { view: v.name } }, body),
      el('nav', { class: 'a-nav' },
        navItem('today', '🏠', '오늘'), navItem('records', '📅', '기록'), navItem('acts', '🧩', '활동'), navItem('routines', '⏰', '하루미션'), navItem('rest', '🌙', '쉬는날'),
        navItem('badges', '🏅', '배지'), navItem('stickers', '⭐', '스티커'), navItem('rewards', '🎁', '보상'), navItem('preview', '👀', '미리보기'), navItem('settings', '⚙️', '설정'))));
    const m = root.querySelector('.a-main');
    if (sameView) m.scrollTop = scroll;

    if (v.name === 'preview') {
      previewHandle = mountKid(root.querySelector('#preview-root'), db, { preview: true });
    }
  }

  const unsub = db.subscribe(render);
  root.addEventListener('focusout', () => setTimeout(() => { if (pendingRender) render(); }, 60));
  render();
  void addDays; void speak;
  return { destroy() { destroyed = true; unsub(); stopPreview(); window.removeEventListener('wooju-open', onOpen); clear(root); } };
}
