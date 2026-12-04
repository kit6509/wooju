// 하루 기록 입력 칸: 아이 화면과 관리자 화면이 함께 쓴다.
// 했어요/안 했어요 → 재미 얼굴 또는 안 한 이유 → (클라이밍 색별 +/−) → 추가 항목 → 사진 → 부모 메모
import { el } from './util.js';
import { face, tape } from './faces.js';
import { FACES, SKIPS, visibleColors, logId, climbSum, ensureBadges, isRest, isScheduled } from './logic.js';
import { speak, confirmBox, miniCheer, toast } from './ui.js';
import { compressImage } from './photo.js';

// 하루 기록을 저장한다. 같은 날 같은 활동은 한 건.
export function saveLog(db, act, date, patch, today) {
  const id = logId(date, act.id);
  const cur = db.get('logs', id) || {};
  // 해야 하는 날이 아닌데 추가했다가 취소하면 그 기록은 남기지 않고 지운다 (오늘 할 일에서도 사라짐)
  if (patch.done === null && !isScheduled(act, date)) {
    db.del('logs', id);
    ensureBadges(db, today);
    return null;
  }
  const next = { ...cur, ...patch, date, activityId: act.id, updatedAt: Date.now() };
  // 안 했어요/취소로 바꾸면 했을 때만 적는 것(재미 얼굴, 클라이밍 푼 문제, 추가 항목)도 함께 지운다
  if (patch.done === false || patch.done === null) { next.fun = null; next.climbs = {}; next.values = {}; }
  if (patch.done === true || patch.done === null) next.skipReason = null;
  if (next.climbs) {
    const c = {};
    for (const [k, v] of Object.entries(next.climbs)) if (v > 0) c[k] = v;
    next.climbs = c;
  }
  db.set('logs', id, next);
  ensureBadges(db, today);
  return next;
}

// 사진 한 장 (저장소에서 불러오는 동안 빈 칸으로 보인다)
export function photoImg(db, id, cls = 'thumb') {
  const img = el('img', { class: cls, alt: '사진' });
  db.getPhoto(id).then((src) => { if (src) img.src = src; }).catch(() => {});
  return img;
}

export function recordForm({ db, act, date, today, canEdit, admin = false, preview = false, senderName = '엄마', onPhoto, onDone }) {
  const id = logId(date, act.id);
  const log = db.get('logs', id) || {};

  const save = (patch) => {
    if (!canEdit) { if (preview) toast('미리보기에서는 바뀌지 않아요'); return; }
    const hadFun = !!log.fun;
    // 아이가 "했어요"로 바꾼 순간 칭찬 화면을 예약한다 (저장보다 먼저 알려야 배지 축하보다 앞에 나온다)
    if (!admin && onDone && patch.done === true && log.done !== true) onDone(act);
    saveLog(db, act, date, patch, today);
    if (!admin && patch.fun && !hadFun) miniCheer();
  };

  const choose = async (val) => {
    if (log.done === val) { // 같은 것을 다시 누르면 취소
      if (!canEdit) return save({});
      if (await confirmBox('정말 취소할까?')) save({ done: null });
      return;
    }
    // 했어요에서 안 했어요로 바꾸면 적어 둔 것이 지워지므로 먼저 물어본다
    const wrote = climbSum(log) > 0 || Object.values(log.values || {}).some((v) => v != null && v !== '');
    if (canEdit && log.done === true && val === false && wrote && !(await confirmBox('안 했어요로 바꾸면 적어 둔 기록(푼 문제 등)도 지워져요. 바꿀까?'))) return;
    save({ done: val });
  };

  const form = el('div', { class: `record-form${canEdit ? '' : ' ro'}` });

  if (isRest(db, date, act.id) && log.done !== true) {
    form.append(el('div', { class: 'rest-banner' }, '🌙 쉬는 날이에요'));
  }
  if (!canEdit && !preview && !admin) {
    form.append(el('div', { class: 'ro-banner' }, '지난 기록은 볼 수만 있어요'));
  }

  // 1) 했어요 / 안 했어요
  form.append(
    el('div', { class: 'q-label' }, '했어요?'),
    el('div', { class: 'choices' },
      el('button', { class: `choice yes${log.done === true ? ' on' : ''}`, onclick: () => choose(true) },
        el('span', { class: 'choice-ico' }, '👍'), '했어요'),
      el('button', { class: `choice no${log.done === false ? ' on' : ''}`, onclick: () => choose(false) },
        el('span', { class: 'choice-ico' }, '🙅'), '안 했어요')));

  // 2) 재미 얼굴 5단계 (했어요일 때) / 안 한 이유 (안 했어요일 때)
  if (log.done === true) {
    form.append(
      el('div', { class: 'q-label' }, '얼마나 재미있었어?'),
      el('div', { class: 'faces' }, FACES.map((f) =>
        el('button', {
          class: `face-btn${log.fun === f.v ? ' on' : ''}`,
          onclick: () => { speak(f.name); save({ fun: f.v }); },
        }, face(f.v, 64), el('span', {}, f.name)))));
  } else if (log.done === false) {
    form.append(
      el('div', { class: 'q-label' }, '왜 안 했어?'),
      el('div', { class: 'choices' }, SKIPS.map((s) =>
        el('button', {
          class: `choice reason${log.skipReason === s.id ? ' on' : ''}`,
          onclick: () => { speak(s.name); save({ skipReason: s.id }); },
        }, el('span', { class: 'choice-ico' }, s.icon), s.name))));
  }

  // 3) 클라이밍: 테이프 색별로 푼 문제를 +로 체크
  if (act.kind === 'climbing') {
    const setClimb = (cid, cur, next) => {
      if (next < 0) return;
      const climbs = { ...(log.climbs || {}), [cid]: next };
      save(next > cur ? { climbs, done: true } : { climbs });
    };
    form.append(
      el('div', { class: 'q-label' }, `오늘 푼 문제 · ${climbSum(log)}개`),
      el('div', { class: 'climb-rows' }, visibleColors(act).map((c) => {
        const n = (log.climbs || {})[c.id] || 0;
        return el('div', { class: 'climb-row' },
          tape(c.hex, 64, 30),
          el('span', { class: 'climb-name' }, c.name),
          el('button', { class: 'pm', 'aria-label': `${c.name} 빼기`, onclick: () => setClimb(c.id, n, n - 1) }, '−'),
          el('span', { class: 'climb-n' }, n),
          el('button', { class: 'pm plus', 'aria-label': `${c.name} 더하기`, onclick: () => setClimb(c.id, n, n + 1) }, '+'));
      })));
  }

  // 4) 관리자가 정한 추가 항목 (했어요일 때)
  const fields = (act.fields || []).filter((f) => !f.archived);
  if (log.done === true) {
    for (const f of fields) {
      const vals = log.values || {};
      const setVal = (v) => save({ values: { ...vals, [f.id]: v } });
      const block = el('div', { class: 'field' }, el('div', { class: 'q-label' }, f.label));
      if (f.type === 'single') {
        block.append(el('div', { class: 'opts' }, (f.options || []).map((o) =>
          el('button', {
            class: `opt${vals[f.id] === o.id ? ' on' : ''}`,
            onclick: () => { speak(o.label); setVal(vals[f.id] === o.id ? null : o.id); },
          }, o.icon ? el('span', { class: 'opt-ico' }, o.icon) : null, o.label))));
      } else if (f.type === 'multi') {
        const cur = Array.isArray(vals[f.id]) ? vals[f.id] : [];
        block.append(el('div', { class: 'opts' }, (f.options || []).map((o) =>
          el('button', {
            class: `opt${cur.includes(o.id) ? ' on' : ''}`,
            onclick: () => { speak(o.label); setVal(cur.includes(o.id) ? cur.filter((x) => x !== o.id) : [...cur, o.id]); },
          }, o.icon ? el('span', { class: 'opt-ico' }, o.icon) : null, o.label))));
      } else if (f.type === 'number') {
        const n = +vals[f.id] || 0;
        block.append(el('div', { class: 'climb-row' },
          el('button', { class: 'pm', onclick: () => n > 0 && setVal(n - 1) }, '−'),
          el('span', { class: 'climb-n' }, n),
          el('button', { class: 'pm plus', onclick: () => setVal(n + 1) }, '+')));
      } else if (f.type === 'photo') {
        const photos = log.photos || [];
        const input = el('input', {
          type: 'file', accept: 'image/*', hidden: true,
          onchange: async (e) => {
            const file = e.target.files[0];
            e.target.value = '';
            if (!file) return;
            if (!canEdit) { save({}); return; }
            try {
              const url = await compressImage(file);
              const pid = await db.putPhoto(url);
              const cur = (db.get('logs', id) || {}).photos || [];
              save({ photos: [...cur, pid] });
            } catch (err) {
              console.error(err);
              toast('사진을 저장하지 못했어요');
            }
          },
        });
        block.append(el('div', { class: 'photo-row' },
          ...photos.map((pid) => el('div', { class: 'thumb-wrap' },
            el('button', { class: 'thumb-btn', onclick: () => onPhoto && onPhoto(pid) }, photoImg(db, pid)),
            admin && canEdit
              ? el('button', {
                class: 'thumb-del', 'aria-label': '사진 지우기',
                onclick: async () => {
                  if (!(await confirmBox('이 사진을 지울까요?'))) return;
                  save({ photos: photos.filter((x) => x !== pid) });
                  db.delPhoto(pid);
                },
              }, '✕')
              : null)),
          el('label', { class: 'btn big photo-add' }, '📷 사진 찍기', input)));
      }
      form.append(block);
    }
  }

  // 5) 부모 메모
  if (admin) {
    const ta = el('textarea', {
      class: 'note-input', rows: 2, placeholder: '아이에게 남길 한마디 (예: 오늘 멋졌어!)', value: log.parentNote || '',
    });
    form.append(
      el('div', { class: 'q-label' }, `${senderName}의 한마디`),
      ta,
      el('div', { class: 'row' },
        el('button', {
          class: 'btn primary',
          onclick: () => {
            const text = ta.value.trim();
            saveLog(db, act, date, { parentNote: text || null, parentNoteSeenAt: null }, today);
            toast(text ? '아이 화면에 보여 줄게요' : '메모를 지웠어요');
          },
        }, '메모 보내기')));
  } else if (log.parentNote) {
    form.append(el('div', { class: 'note-bubble' },
      el('div', { class: 'note-from' }, `💌 ${senderName}의 한마디`),
      el('div', { class: 'note-text' }, log.parentNote),
      el('button', { class: 'btn', onclick: () => speak(log.parentNote) }, '🔊 다시 듣기')));
  }

  return form;
}
