// 시작점: 기기 연결(가족 키, 아이/관리자) → 저장소 열기 → 화면 올리기
import { el, clear, makeFamilyKey, validFamilyKey, todayStr } from './util.js';
import { ensureBadges, withAllColors, withColorOrder, visibleColors, levelIndex, colorBadgeTotals, migrateLogNotes } from './logic.js';
import { openDb, isCloudConfigured } from './db.js';
import { seedFamily } from './seed.js';
import { mountKid } from './kid.js';
import { mountAdmin } from './admin.js';
import { toast, confirmBox } from './ui.js';
import { pushOn } from './push.js';

const root = document.getElementById('app');
const LS_KEY = 'kid.familyKey';
const LS_MODE = 'kid.mode';

// 주소의 #join=가족키&mode=kid|admin 을 읽어 기기에 저장하고 주소에서 지운다
function readJoin(text) {
  const m = /join=([A-Za-z0-9]{16,40})/.exec(text || '');
  if (!m) return null;
  const mode = /mode=(kid|admin)/.exec(text);
  return { key: m[1], mode: mode ? mode[1] : null };
}

function store(key, mode) {
  localStorage.setItem(LS_KEY, key);
  localStorage.setItem(LS_MODE, mode);
}

function forget() {
  localStorage.removeItem(LS_KEY);
  localStorage.removeItem(LS_MODE);
  history.replaceState(null, '', location.pathname);
  location.reload();
}

function setupScreen(preKey) {
  clear(root);
  const choose = (mode, key, isNew) => {
    store(key, mode);
    if (isNew) localStorage.setItem('kid.seed', '1');
    start();
  };
  const create = async (mode) => {
    if (await confirmBox('새로 만들까요?\n이미 폰에서 만들었다면 아니요를 눌러요', { yes: '새로 만들기', no: '아니요' })) choose(mode, makeFamilyKey(), true);
  };
  const input = el('input', { type: 'text', class: 'f-in', placeholder: '연결 주소 또는 가족 키 붙여 넣기' });
  const useLink = (mode) => {
    const j = readJoin(input.value) || (validFamilyKey(input.value.trim()) ? { key: input.value.trim(), mode: null } : null);
    if (!j) { toast('주소를 다시 확인해요'); return; }
    choose(mode || j.mode || 'kid', j.key, false);
  };
  root.append(el('div', { class: 'setup' },
    el('div', { class: 'setup-logo' }, '🚀'),
    el('h1', {}, '우주 활동 기록'),
    isCloudConfigured() ? null : el('div', { class: 'ro-banner' }, '체험 모드: 이 기기에만 저장돼요. 여러 기기에서 쓰려면 firebase-config.js를 채워요.'),
    el('section', { class: 'panel' },
      el('h2', {}, '연결하기 (이미 만들었어요)'),
      el('p', { class: 'hint' }, '관리자 폰의 설정에서 QR을 찍거나, 연결 주소를 붙여 넣어요.'),
      input,
      el('div', { class: 'row gap' },
        el('button', { class: 'btn big primary', onclick: () => useLink('kid') }, '🧒 아이 태블릿으로 연결'),
        el('button', { class: 'btn big', onclick: () => useLink('admin') }, '🧑 관리자로 연결'))),
    el('section', { class: 'panel' },
      el('h2', {}, '처음 만들기'),
      el('p', { class: 'hint' }, '아직 아무 기기도 연결하지 않았을 때만 눌러요. 부모님 폰에서 먼저 시작하는 걸 권해요. 태블릿에서는 누르지 마세요.'),
      el('button', { class: 'btn big primary', onclick: () => create('admin') }, '🧑 부모님(관리자)으로 시작'),
      el('button', { class: 'btn big', onclick: () => create('kid') }, '🧒 아이 화면으로 시작 (체험)'))));
  if (preKey) input.value = preKey;
}

let current = null;

async function start() {
  const key = localStorage.getItem(LS_KEY);
  const mode = localStorage.getItem(LS_MODE);
  if (!validFamilyKey(key) || (mode !== 'kid' && mode !== 'admin')) { setupScreen(); return; }
  clear(root);
  root.append(el('div', { class: 'loading' }, '🚀 불러오는 중...'));
  let db;
  try {
    db = await openDb(key);
  } catch (e) {
    console.error(e);
    clear(root);
    root.append(el('div', { class: 'setup' }, el('h1', {}, '연결하지 못했어요'),
      el('p', { class: 'hint' }, '인터넷과 firebase-config.js를 확인해요.'),
      el('button', { class: 'btn big primary', onclick: () => location.reload() }, '다시 시도'),
      el('button', { class: 'btn', onclick: forget }, '연결 끊기')));
    return;
  }
  // 새로 만든 가족이면 처음 값을 한 번 넣는다
  if (localStorage.getItem('kid.seed') === '1') {
    if (!db.list('activities').length && !db.list('settings').length) seedFamily(db);
    localStorage.removeItem('kid.seed');
  }
  // 참여 배지 기본 간격이 10번에서 5번으로 바뀌었다. 예전 기본값 10이 활동에 저장돼 있으면 한 번만 지워서
  // 새 기본값(5번)을 따르게 하고, 그 기준으로 받을 배지를 채운다. 그 뒤에 관리자가 정한 값은 건드리지 않는다.
  const main0 = db.get('settings', 'main');
  if (main0 && !main0.attendEvery5) {
    for (const a of db.list('activities')) {
      if (+a.badgeEvery !== 10) continue;
      const { badgeEvery, ...rest } = a;
      db.set('activities', a.id, rest);
    }
    db.set('settings', 'main', { ...main0, attendEvery5: true });
    ensureBadges(db, todayStr());
  }
  const main1 = db.get('settings', 'main');
  if (main1 && !main1.climbEvery5) {
    for (const a of db.list('activities')) {
      if (a.kind !== 'climbing' || +a.badgeCount !== 10) continue;
      const { badgeCount, ...rest } = a;
      db.set('activities', a.id, rest);
    }
    db.set('settings', 'main', { ...db.get('settings', 'main'), climbEvery5: true });
    ensureBadges(db, todayStr());
  }
  // 클라이밍 색을 흰색~보라 7가지까지 갖춘다 (새로 더한 파랑·빨강·보라는 숨긴 채로)
  const main2 = db.get('settings', 'main');
  if (main2 && !main2.colors7) {
    for (const a of db.list('activities')) {
      if (a.kind !== 'climbing') continue;
      const next = withAllColors(a);
      if (next) db.set('activities', a.id, { ...a, colors: next });
    }
    db.set('settings', 'main', { ...db.get('settings', 'main'), colors7: true });
  }
  // 클라이밍 색을 난이도 순서(흰-노-주-초-파-빨)로 바꾸고 파랑·빨강을 보이게 한다.
  // 순서가 바뀌어 레벨이 달라져도 "레벨 업" 축하가 잘못 뜨지 않게 지금 레벨을 본 것으로 둔다.
  const main4 = db.get('settings', 'main');
  if (main4 && !main4.colorsOrder6) {
    const levelSeen = { ...(main4.levelSeen || {}) };
    for (const a of db.list('activities')) {
      if (a.kind !== 'climbing') continue;
      const next = withColorOrder(a);
      if (!next) continue;
      const act = { ...a, colors: next };
      db.set('activities', a.id, act);
      const vis = visibleColors(act);
      if (levelSeen[a.id] && vis.length) levelSeen[a.id] = vis[levelIndex(act, colorBadgeTotals(db, act))].id;
    }
    db.set('settings', 'main', { ...db.get('settings', 'main'), levelSeen, colorsOrder6: true });
  }
  // 활동마다 붙던 부모 메모를 날짜 메모(dayNotes)로 옮긴다
  const main3 = db.get('settings', 'main');
  if (main3 && !main3.notes2) {
    migrateLogNotes(db);
    db.set('settings', 'main', { ...db.get('settings', 'main'), notes2: true });
  }
  // 배지를 지금 기록과 맞춘다 (기록이 없는데 남아 있던 배지를 지운다). 자료를 못 불러온 상태에서는 건드리지 않는다.
  if (db.list('activities').length && db.get('settings', 'main')) ensureBadges(db, todayStr());
  if (current) current.destroy();
  clear(root);
  // 아이 화면은 분홍색 바탕, 관리자 화면은 보라색 바탕 (style.css의 data-mode)
  document.documentElement.dataset.mode = mode;
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) themeMeta.setAttribute('content', mode === 'kid' ? '#b3245f' : '#4b2fa8');
  window.__db = db; // 확인용
  current = mode === 'admin'
    ? mountAdmin(root, db, {
      onReset: forget,
      onSwitchRole: () => { localStorage.setItem(LS_MODE, 'kid'); start(); },
    })
    : mountKid(root, db);
  watchNews(db, mode);
  askNotify();
  // 알림을 눌러 새로 열린 경우: 알림이 가리킨 화면으로 간다
  openFromHash();
  if (mode === 'kid' && db.mode === 'local') {
    // 체험 모드에서는 아이 화면 구석에서 관리자 화면으로 돌아갈 수 있게 한다
    window.__backToAdmin = () => { localStorage.setItem(LS_MODE, 'admin'); start(); };
  }
}

window.addEventListener('db-error', (e) => {
  console.error(e.detail);
  toast('저장 중 문제가 생겼어요. 인터넷을 확인해요');
});

// ---- 새 소식 알림 ----
// 관리자: 아이가 스티커·보상을 부탁하면 알린다. 아이: 보상이나 스티커를 받으면 알린다.
// 앱이 보이는 동안에는 화면 안에서(관리자는 작은 알림글), 화면을 내려 둔 동안에는 기기 알림으로 알린다.
// 앱을 완전히 닫은 동안의 알림은 서버가 있어야 해서 여기서는 하지 않는다.
let stopNews = null;
function watchNews(db, mode) {
  if (stopNews) stopNews();
  const items = () => (mode === 'admin'
    ? [
      ...db.list('stickerRequests').filter((r) => r.status === 'pending').map((r) => ({ id: `req_${r.id}`, title: '⭐ 스티커 부탁이 왔어요', body: '눌러서 확인해요' })),
      ...db.list('claims').filter((c) => c.status === 'pending').map((c) => ({ id: `claim_${c.id}`, title: '🎁 보상 부탁이 왔어요', body: `${c.picture || '🎁'} ${c.name} (스티커 ${c.cost}개)` })),
      ...db.list('kidMessages').filter((m) => !m.seenAt).map((m) => ({ id: `talk_${m.id}`, title: `💬 ${m.to === 'dad' ? '아빠' : '엄마'}에게 하고 싶은 말`, body: m.text })),
    ]
    : [
      ...db.list('claims').filter((c) => c.status === 'given' && !c.seenAt).map((c) => ({ id: `given_${c.id}`, title: '🎁 보상을 받았어요!', body: `${c.picture || '🎁'} ${c.name}` })),
      ...db.list('stickers').filter((s) => !s.seenAt).map((s) => ({ id: `stk_${s.id}`, title: '⭐ 칭찬 스티커를 받았어요!', body: s.note || '눌러서 확인해요' })),
    ]);
  const seen = new Set(items().map((it) => it.id)); // 앱을 열 때 이미 있던 것은 알리지 않는다
  stopNews = db.subscribe(() => {
    for (const it of items()) {
      if (seen.has(it.id)) continue;
      seen.add(it.id);
      announce(it, mode, db);
    }
  });
}
async function announce(it, mode, db) {
  if (window.__notifyHook) window.__notifyHook(it); // 확인용
  if (!document.hidden) { if (mode === 'admin') toast(it.title); return; }
  if (mode === 'admin' && pushOn(db)) return; // ntfy로 이미 가니 두 번 울리지 않는다
  if (!('Notification' in window) || Notification.permission !== 'granted' || !('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification(it.title, {
      body: it.body, tag: it.id, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png',
      data: { view: mode === 'admin' ? 'today' : 'stickers' },
    });
  } catch (e) { /* 알림을 띄우지 못해도 앱은 그대로 쓴다 */ }
}
// 알림 허락은 처음 화면을 누를 때 한 번만 묻는다 (브라우저가 누른 직후에만 물을 수 있게 한다)
function askNotify() {
  if (!('Notification' in window) || Notification.permission !== 'default' || localStorage.getItem('kid.notifAsked')) return;
  const once = () => {
    window.removeEventListener('pointerup', once);
    localStorage.setItem('kid.notifAsked', '1');
    try { Promise.resolve(Notification.requestPermission()).catch(() => {}); } catch (e) { /* 지원하지 않는 기기 */ }
  };
  window.addEventListener('pointerup', once);
}

function openFromHash() {
  const open = /#open=(\w+)/.exec(location.hash);
  if (!open) return;
  history.replaceState(null, '', location.pathname);
  window.dispatchEvent(new CustomEvent('wooju-open', { detail: open[1] }));
}

// ---- 시작 ----
function handleJoin() {
  const joined = readJoin(location.hash);
  if (!joined) return false;
  history.replaceState(null, '', location.pathname);
  if (joined.mode) {
    store(joined.key, joined.mode);
    start();
  } else {
    setupScreen(joined.key);
  }
  return true;
}
window.addEventListener('hashchange', () => { if (!handleJoin()) openFromHash(); });
// 알림을 누르면 서비스 워커가 열려 있는 앱에 어느 화면을 열지 알려 준다
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'wooju-open') window.dispatchEvent(new CustomEvent('wooju-open', { detail: e.data.view }));
  });
}
if (!handleJoin()) start();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
