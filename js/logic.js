// 화면과 상관없는 계산: 활동, 쉬는 날, 레벨, 배지, 스티커, 통계.
// DOM을 쓰지 않으므로 Node에서도 테스트할 수 있다.
import { addDays, dow, monthOf, addMonths } from './util.js';

// 참여 배지를 주는 기본 횟수 (활동마다 관리자가 바꿀 수 있다)
export const DEFAULT_ATTEND_EVERY = 5;

// 아이가 스티커를 부탁하는 사람 이름 기본값 (관리자가 바꿀 수 있다)
export const DEFAULT_STICKER_PARENT = '아빠';

// 칭찬스티커판 칸 수 기본값 (관리자가 바꿀 수 있다)
export const DEFAULT_BOARD_SIZE = 50;
// 색깔 배지 기본 간격 (문제 5개마다 그 색 배지 1개). 레벨은 배지를 받은 가장 어려운 색이다.
export const DEFAULT_CLIMB_EVERY = 5;

export const FACES = [
  { v: 1, name: '싫었어' },
  { v: 2, name: '별로였어' },
  { v: 3, name: '그냥 그랬어' },
  { v: 4, name: '재밌었어' },
  { v: 5, name: '최고였어' },
];
export const SKIPS = [
  { id: 'rest', name: '쉬는 날', icon: '🌙' },
  { id: 'sick', name: '아팠어요', icon: '🤒' },
  { id: 'skip', name: '그냥 안 했어요', icon: '🙅' },
];
export const DEFAULT_COLORS = [
  // 쉬운 것부터 어려운 순서: 흰색-노랑-주황-초록-파랑-빨강
  { id: 'white', name: '흰색', hex: '#FFFFFF', order: 1 },
  { id: 'yellow', name: '노랑', hex: '#FFD400', order: 2 },
  { id: 'orange', name: '주황', hex: '#FF8A00', order: 3 },
  { id: 'green', name: '초록', hex: '#2DB84D', order: 4 },
  { id: 'blue', name: '파랑', hex: '#2F7DF6', order: 5 },
  { id: 'red', name: '빨강', hex: '#E5383B', order: 6 },
  // 나중을 위해 미리 만들어 둔 색: 처음에는 숨겨 두고, 관리자 활동 화면에서 "보이기"를 누르면 아이 화면에 나온다
  { id: 'purple', name: '보라', hex: '#8B4FD8', order: 7, hidden: true },
];
// 이미 만든 클라이밍 활동에 없는 기본 색을 맨 뒤에 (숨긴 채로) 더한다. 바뀌었으면 새 colors, 아니면 null
export function withAllColors(act) {
  const have = act.colors || [];
  const ids = new Set(have.map((c) => c.id));
  const names = new Set(have.map((c) => c.name));
  const add = DEFAULT_COLORS.filter((c) => !ids.has(c.id) && !names.has(c.name));
  if (!add.length) return null;
  const top = have.reduce((m, c) => Math.max(m, c.order || 0), 0);
  return [...have, ...add.map((c, i) => ({ ...c, order: top + i + 1, hidden: true }))];
}
// 이미 만든 클라이밍 활동의 기본 색을 난이도 순서(흰-노-주-초-파-빨)로 맞추고 파랑·빨강을 보이게 한다.
// 직접 더한 색은 기본 색 뒤에 원래 순서대로 둔다. 바뀌었으면 새 colors, 아니면 null
export function withColorOrder(act) {
  const have = [...(act.colors || [])].sort(byOrder);
  const defOf = (c) => DEFAULT_COLORS.find((d) => d.id === c.id || d.name === c.name);
  let extra = DEFAULT_COLORS.length;
  const next = have.map((c) => {
    const d = defOf(c);
    if (!d) return { ...c, order: ++extra };
    const out = { ...c, order: d.order };
    if (d.id === 'blue' || d.id === 'red') delete out.hidden;
    return out;
  }).sort(byOrder);
  const same = next.length === have.length && next.every((c, i) => c.id === have[i].id && c.order === have[i].order && !!c.hidden === !!have[i].hidden);
  return same ? null : next;
}
export const STICKER_SHAPES = ['⭐', '❤️', '👑', '🌈', '🦄', '🍀', '🎀', '🌸'];
// 고를 수 있는 스티커 모양: 기본 모양 + 활동 아이콘 + 클라이밍 배지 색 메달("medal:#색", 숨긴 색 포함)
export function stickerShapes(db) {
  const acts = activities(db);
  return [...new Set([
    ...STICKER_SHAPES,
    ...acts.map((a) => a.icon).filter(Boolean),
    ...acts.filter((a) => a.kind === 'climbing').flatMap((a) => [...(a.colors || [])].sort(byOrder).map((c) => 'medal:' + c.hex)),
  ])];
}

export const logId = (date, actId) => `${date}_${actId}`;
const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);

export function activities(db, { hidden = false } = {}) {
  return db.list('activities').filter((a) => hidden || a.status !== 'hidden').sort(byOrder);
}
export const visibleColors = (act) => (act.colors || []).filter((c) => !c.hidden).sort(byOrder);
export const logsOf = (db, actId) => db.list('logs').filter((l) => l.activityId === actId);
export const climbSum = (log) => Object.values(log.climbs || {}).reduce((a, b) => a + (+b || 0), 0);
export const isScheduled = (act, date) => (act.days || []).includes(dow(date));

export function isRest(db, date, actId) {
  return db.list('restDays').some((r) =>
    r.from <= date && date <= r.to &&
    (r.activityIds === 'all' || (Array.isArray(r.activityIds) && r.activityIds.includes(actId))));
}

// 아이는 오늘과 어제만 고칠 수 있고, 관리자는 모든 날짜를 고칠 수 있다 (미래 제외 안 함)
export function canEditDate(role, date, today) {
  if (role === 'admin') return true;
  return date <= today && date >= addDays(today, -1);
}

// ---- 클라이밍 ----
export function climbTotals(db, act) {
  const t = {};
  for (const l of logsOf(db, act.id)) {
    for (const [k, v] of Object.entries(l.climbs || {})) t[k] = (t[k] || 0) + (+v || 0);
  }
  return t;
}
// 현재 레벨 = 지금까지 푼 문제 중 가장 어려운 색 (아무것도 안 풀었으면 첫 색)
// 색깔 배지 개수(색마다)를 받아, 배지를 하나라도 받은 가장 어려운 색을 레벨로 한다
export function colorBadgeTotals(db, act) {
  const out = {};
  for (const c of visibleColors(act)) out[c.id] = badgeCount(db, 'climbColor', act.id, c.id);
  return out;
}
export function levelIndex(act, totals) {
  let idx = 0;
  visibleColors(act).forEach((c, i) => { if ((totals[c.id] || 0) > 0) idx = i; });
  return idx;
}
export function climbFirstDates(db, act) {
  const first = {};
  for (const l of logsOf(db, act.id).sort((a, b) => a.date.localeCompare(b.date))) {
    for (const [k, v] of Object.entries(l.climbs || {})) if (v > 0 && !first[k]) first[k] = l.date;
  }
  return first;
}
export function climbMonthly(db, act) {
  const m = {};
  const vis = visibleColors(act);
  for (const l of logsOf(db, act.id)) {
    const ym = monthOf(l.date);
    m[ym] = m[ym] || { totals: {}, sum: 0 };
    for (const [k, v] of Object.entries(l.climbs || {})) {
      m[ym].totals[k] = (m[ym].totals[k] || 0) + (+v || 0);
      m[ym].sum += +v || 0;
    }
  }
  for (const ym of Object.keys(m)) {
    let hi = -1;
    vis.forEach((c, i) => { if ((m[ym].totals[c.id] || 0) > 0) hi = i; });
    m[ym].highest = hi;
  }
  return m;
}

// ---- 배지 ----
// 참여 배지: 활동을 "했어요"로 기록한 날 수 5번(기본)마다 1개
// 색깔 배지: 클라이밍에서 같은 색을 누적 10개 풀 때마다 1개
export function entitledBadges(db) {
  const out = [];
  for (const act of db.list('activities')) {
    const every = Math.max(1, +act.badgeEvery || DEFAULT_ATTEND_EVERY);
    const attend = logsOf(db, act.id).filter((l) => l.done === true).length;
    for (let n = 1; n <= Math.floor(attend / every); n++) {
      out.push({ id: `attend_${act.id}_${n}`, kind: 'attend', actId: act.id, key: act.id, n });
    }
    if (act.kind === 'climbing') {
      const per = Math.max(1, +act.badgeCount || DEFAULT_CLIMB_EVERY);
      const totals = climbTotals(db, act);
      for (const c of act.colors || []) {
        for (let n = 1; n <= Math.floor((totals[c.id] || 0) / per); n++) {
          out.push({ id: `climbColor_${act.id}_${c.id}_${n}`, kind: 'climbColor', actId: act.id, key: c.id, n });
        }
      }
    }
  }
  return out;
}
// 배지를 기록과 맞춘다. 새로 받을 배지는 만들고(회수한 것은 다시 만들지 않음),
// 기록이 줄어 더는 받을 수 없게 된 배지는 지운다. 그래서 배지 수는 항상 지금 기록과 같다.
export function ensureBadges(db, today) {
  const want = new Set();
  for (const b of entitledBadges(db)) {
    want.add(b.id);
    if (!db.get('badges', b.id)) db.set('badges', b.id, { ...b, achievedOn: today, seenAt: null, revoked: false });
  }
  for (const b of db.list('badges')) {
    if ((b.kind === 'attend' || b.kind === 'climbColor') && !want.has(b.id)) db.del('badges', b.id);
  }
}
export function badgeList(db, kind, actId, key) {
  return db.list('badges')
    .filter((b) => !b.revoked && b.kind === kind && b.actId === actId && (kind === 'attend' || b.key === key))
    .sort((a, b) => a.n - b.n);
}
export const badgeCount = (db, kind, actId, key) => badgeList(db, kind, actId, key).length;

// 칭찬스티커판: 날짜 순서대로 칸을 채우고, 칸이 다 차면 다음 판으로 넘어간다.
// 보상에 쓴 스티커는 맨 앞(가장 이른 날짜) 것부터 판에서 없어진다. 아빠 확인을 기다리는 보상만큼은
// 그다음 앞쪽 스티커를 "기다리는 중"(hold)으로 표시한다. 그래서 판에 보이는 스티커가 곧 남은 스티커다.
export function stickerBoard(db) {
  const main = db.get('settings', 'main') || {};
  const size = Math.min(200, Math.max(5, Math.floor(+main.stickerBoardSize) || DEFAULT_BOARD_SIZE));
  // 스티커는 붙인 날짜 순서로 놓는다 (지난 날짜로 나중에 준 스티커도 그 날짜 자리에 들어간다)
  const left = db.list('stickers').sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.createdAt || 0) - (b.createdAt || 0));
  const earned = left.length;
  // 보상을 준 순서대로, 그때 이미 있던 스티커 가운데 맨 앞 것부터 없앤다.
  // (나중에 지난 날짜로 준 스티커가 예전에 쓴 것으로 처리되어 사라지지 않게 한다)
  const given = db.list('claims').filter((c) => c.status === 'given').sort((a, b) => (a.givenAt || 0) - (b.givenAt || 0));
  for (const c of given) {
    let need = Math.floor(+c.cost || 0);
    const at = c.givenAt || 0;
    for (let i = 0; i < left.length && need > 0;) {
      if ((left[i].createdAt || 0) <= at) { left.splice(i, 1); need--; } else i++;
    }
    while (need > 0 && left.length) { left.shift(); need--; }
  }
  const spent = earned - left.length;
  const total = left.length;
  const index = total === 0 ? 0 : Math.floor((total - 1) / size);
  const filled = left.slice(index * size, (index + 1) * size);
  const hold = Math.min(filled.length, Math.max(0, Math.min(total, pendingCost(db)) - index * size));
  return { size, total, earned, spent, index, completed: index + (total > 0 && total % size === 0 ? 1 : 0), filled, hold };
}

// ---- 이번 주 모두 완료 ----
// 한 주는 월요일부터 일요일까지. 활동마다 그 주에 정해진 요일 수만큼 "했어요"가 있어야 한다.
// 관리자가 정한 쉬는 날, 아이가 "쉬는 날"로 고른 날은 빼 준다. 아팠어요/그냥 안 했어요는 빼 주지 않는다.
export function weekStart(date) {
  const d = dow(date);
  return addDays(date, d === 0 ? -6 : 1 - d);
}
export function weekStatus(db, monday) {
  const dates = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const acts = [];
  for (const act of activities(db)) {
    const sched = dates.filter((d) => isScheduled(act, d));
    if (!sched.length) continue;
    const excused = sched.filter((d) => {
      const log = db.get('logs', logId(d, act.id));
      return isRest(db, d, act.id) || (log && log.done === false && log.skipReason === 'rest');
    }).length;
    const required = sched.length - excused;
    const done = dates.filter((d) => (db.get('logs', logId(d, act.id)) || {}).done === true).length;
    acts.push({ act, required, done: Math.min(done, required) });
  }
  const need = acts.filter((a) => a.required > 0);
  const total = need.reduce((s, a) => s + a.required, 0);
  const got = need.reduce((s, a) => s + a.done, 0);
  return { monday, acts: need, total, got, complete: need.length > 0 && got >= total };
}

// ---- 숙제 ----
// 활동마다 지금 숙제 한 건: homework/{활동id} = { activityId, target(해야 하는 횟수), count(한 횟수), createdAt, doneAt, seenAt }
// 몬테소리처럼 한 번 하면 끝나는 숙제는 target 1, 피아노 연습처럼 여러 번 하는 숙제는 target 10.
export const HOMEWORK_MAX = 30;
export const homeworkTimes = (act) =>
  Math.min(HOMEWORK_MAX, Math.max(1, Math.floor(+act.homeworkTimes) || (act.id === 'piano' ? 10 : 1)));
const dayOf = (ts) => new Date((+ts || 0) + 9 * 3600000).toISOString().slice(0, 10); // 한국 시간 날짜
// 숙제 날짜(그 숙제를 하는 날). 관리자가 어떤 날이든 골라서 낼 수 있다. 날짜 없이 저장된 예전 숙제는 낸 날로 본다.
export const homeworkDate = (hw) => hw.date || dayOf(hw.createdAt);
export const homeworkId = (actId, date) => `${date}_${actId}`;
export const newHomework = (act, target, now, date) =>
  ({ activityId: act.id, date: date || dayOf(now), target: Math.min(HOMEWORK_MAX, Math.max(1, Math.floor(+target) || 1)), count: 0, createdAt: now, doneAt: null, seenAt: null });
// 그 활동의 그 날짜 숙제 (없으면 null)
export function homeworkOn(db, actId, date) {
  return db.list('homework').find((h) => h.activityId === actId && homeworkDate(h) === date) || null;
}
// 아이 화면에 보이는 숙제: 숙제 날짜가 오늘이거나 지났고, 아직 다 안 했거나 오늘 숙제이거나 오늘 끝낸 것.
// 앞날 숙제는 그날이 되면 보이고, 지난 숙제는 다 할 때까지 남는다.
export function homeworkVisible(db, today, actId) {
  return db.list('homework')
    .filter((h) => (!actId || h.activityId === actId) && homeworkDate(h) <= today
      && (!homeworkDone(h) || homeworkDate(h) === today || (!!h.doneAt && dayOf(h.doneAt) === today)))
    .sort((a, b) => homeworkDate(a).localeCompare(homeworkDate(b)) || (a.createdAt || 0) - (b.createdAt || 0));
}
export const homeworkDone = (hw) => !!hw && hw.count >= hw.target;
// 한 번 체크(+1)하거나 취소(-1)한 뒤의 숙제. 다 채우면 doneAt이 생기고, 다시 줄이면 축하를 다시 볼 수 있게 지운다.
export function homeworkStep(hw, delta, now) {
  const count = Math.min(hw.target, Math.max(0, (hw.count || 0) + delta));
  const done = count >= hw.target;
  return { ...hw, count, doneAt: done ? (hw.doneAt || now) : null, seenAt: done ? (hw.seenAt || null) : null };
}

// ---- 칭찬스티커와 보상 ----
// 아빠 확인을 기다리는 보상이 쓰려고 잡아 둔 스티커 수 (요청 중에 다른 보상을 또 고르지 못하게 한다)
export function pendingCost(db) {
  return db.list('claims').filter((c) => c.status === 'pending').reduce((s, c) => s + (+c.cost || 0), 0);
}
export function stickerSummary(db) {
  const earned = db.list('stickers').length;
  const spent = db.list('claims').filter((c) => c.status === 'given').reduce((s, c) => s + (+c.cost || 0), 0);
  // 아빠 확인을 기다리는 보상은 쓸 수 있는 스티커에서 미리 뺀다 (중복 요청 방지)
  return { earned, spent, available: Math.max(0, earned - spent - pendingCost(db)) };
}

// ---- 통계 ----
export const doneLogs = (logs) => logs.filter((l) => l.done === true);
export function monthlyCounts(logs, months) {
  return months.map((ym) => ({ ym, count: doneLogs(logs).filter((l) => monthOf(l.date) === ym).length }));
}
export function funCounts(logs) {
  const c = [0, 0, 0, 0, 0];
  for (const l of doneLogs(logs)) if (l.fun >= 1 && l.fun <= 5) c[l.fun - 1]++;
  return c;
}
export function bestFunMonth(logs) {
  const m = {};
  for (const l of doneLogs(logs)) {
    if (!(l.fun >= 1)) continue;
    const ym = monthOf(l.date);
    m[ym] = m[ym] || { sum: 0, n: 0 };
    m[ym].sum += l.fun; m[ym].n++;
  }
  let best = null;
  for (const [ym, v] of Object.entries(m)) {
    const avg = v.sum / v.n;
    if (!best || avg > best.avg || (avg === best.avg && ym > best.ym)) best = { ym, avg };
  }
  return best;
}
export function skipCounts(logs) {
  const c = { rest: 0, sick: 0, skip: 0 };
  for (const l of logs) if (l.done === false && c[l.skipReason] != null) c[l.skipReason]++;
  return c;
}
// 가장 큰 값의 달 (같으면 최근 달)
export function maxMonth(byMonth) {
  let best = null;
  for (const [ym, n] of Object.entries(byMonth)) {
    if (n > 0 && (!best || n > best.n || (n === best.n && ym > best.ym))) best = { ym, n };
  }
  return best;
}
export function prevMonthsKey(ym, n) { return addMonths(ym, -n); }

// ---- 아침미션 · 잠자기 (하루 일과) ----
// 설정은 settings/routine_morning, settings/routine_night 에 둔다. 저장된 것이 없으면 기본값을 쓴다.
// 그날 한 미션은 routineDays/{날짜}_{종류} = { date, kind, done: { 미션id: 시각 } }
export const ROUTINE_KINDS = ['morning', 'night'];
export const ROUTINE_ICONS = ['🥤', '🥄', '🪥', '🍚', '🎒', '👕', '🧼', '🚽', '💧', '🥛', '🍎', '🧦', '👟', '🧢', '🧥', '🪮', '💊', '🛏️', '🧸', '📖', '📚', '✏️', '🛁', '👚', '🙏', '🌙', '😴', '⏰', '🏫', '🚌', '🍽️', '🧹', '🌞', '🎵'];
export const ROUTINE_DEFAULTS = {
  morning: {
    name: '아침미션', icon: '☀️', start: '07:00', end: '10:00',
    events: [{ id: 'kinder', time: '08:20', label: '유치원 등원', icon: '🏫' }],
    missions: [
      { id: 'bottle', label: '물통 챙기기', icon: '🥤' },
      { id: 'spoon', label: '수저 챙기기', icon: '🥄' },
      { id: 'wash', label: '씻고 양치하기', icon: '🪥' },
      { id: 'breakfast', label: '아침밥 먹기', icon: '🍚' },
      { id: 'bag', label: '준비물 챙기기', icon: '🎒' },
      { id: 'clothes', label: '옷 입기', icon: '👕' },
    ],
  },
  night: {
    name: '잠자기', icon: '🌙', start: '19:00', end: '22:00',
    events: [{ id: 'sleep', time: '21:00', label: '잠자기', icon: '😴' }],
    missions: [
      { id: 'dinner', label: '저녁밥 먹기', icon: '🍚' },
      { id: 'teeth', label: '치카하기', icon: '🪥' },
      { id: 'bath', label: '목욕하기', icon: '🛁' },
    ],
  },
};
export const routineDocId = (kind) => `routine_${kind}`;
export function routine(db, kind) {
  const d = ROUTINE_DEFAULTS[kind];
  const saved = db.get('settings', routineDocId(kind)) || {};
  return { ...JSON.parse(JSON.stringify(d)), ...saved, kind };
}
// "07:30" ↔ 분(450)
export const toMin = (t) => { const [h, m] = String(t || '0:0').split(':').map((x) => parseInt(x, 10) || 0); return h * 60 + m; };
export const fromMin = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
// 아이가 읽기 쉬운 시각: "8시 20분", "9시", 낮 12시 넘으면 "저녁 9시"
export function timeLabel(t, night = false) {
  const n = toMin(t);
  const h = Math.floor(n / 60); const m = n % 60;
  const hh = h > 12 ? h - 12 : h;
  return `${night && h >= 12 ? '저녁 ' : ''}${hh}시${m ? ` ${m}분` : ''}`;
}
// 시간 바의 시작·끝(분). 끝이 시작보다 같거나 이르면 한 시간 뒤로 본다.
export function routineRange(r) {
  const a = toMin(r.start); let b = toMin(r.end);
  if (b <= a) b = a + 60;
  return [a, b];
}
// 시간 바 위 위치(0~1). 범위 밖이면 양 끝에 붙인다.
export function timePos(r, min) {
  const [a, b] = routineRange(r);
  return Math.min(1, Math.max(0, (min - a) / (b - a)));
}
export const sortedEvents = (r) => [...(r.events || [])].sort((x, y) => toMin(x.time) - toMin(y.time));
// 지금 다음에 오는 일정 (없으면 null)
export function nextEvent(r, min) {
  return sortedEvents(r).find((e) => toMin(e.time) >= min) || null;
}
export const routineDayId = (date, kind) => `${date}_${kind}`;
export function routineDone(db, date, kind) {
  return (db.get('routineDays', routineDayId(date, kind)) || {}).done || {};
}
// 지금 있는 미션 가운데 한 것만 센다 (지운 미션은 세지 않는다)
export function routineProgress(db, date, kind) {
  const r = routine(db, kind);
  const done = routineDone(db, date, kind);
  const n = (r.missions || []).filter((m) => done[m.id]).length;
  return { done: n, total: (r.missions || []).length, all: (r.missions || []).length > 0 && n === (r.missions || []).length };
}

// ---------- 부모 한마디 (메모) ----------
// dayNotes/{id} = { date, text, createdAt, seenAt } — 날짜마다 여러 개, 활동과는 상관없다
export function notesOn(db, date) {
  return db.list('dayNotes').filter((n) => n.date === date && n.text).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}
export function allNotes(db) {
  return db.list('dayNotes').filter((n) => n.text).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
}
// 아이 전체 화면에 보일 메모: 오늘 것 + 아직 안 본 지난 것 (새 것이 위)
export function kidNotes(db, today) {
  return allNotes(db).filter((n) => n.date === today || (!n.seenAt && n.date <= today));
}
// 예전 방식(활동 기록마다 붙던 parentNote)을 날짜 메모로 옮긴다. 옮길 것이 있었는지 돌려준다
export function migrateLogNotes(db) {
  let moved = false;
  for (const l of db.list('logs')) {
    if (!l.parentNote) continue;
    const date = l.date || String(l.id).slice(0, 10);
    db.set('dayNotes', `log_${l.id}`, { date, text: l.parentNote, createdAt: l.updatedAt || Date.now(), seenAt: l.parentNoteSeenAt || null });
    db.set('logs', l.id, { ...l, parentNote: null, parentNoteSeenAt: null });
    moved = true;
  }
  return moved;
}
