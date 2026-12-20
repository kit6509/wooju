// 겹쳐 뜨는 화면 부품: 알림 글, 확인 창, 축하 화면, 소리, 읽어 주기
import { el } from './util.js';

// ---- 소리 ----
// 안드로이드/크롬은 u.lang만 정해 두면 기본(외국어) 목소리로 읽는 경우가 있어, 한국어 목소리를 직접 골라 넣는다.
const KOREAN_VOICE_HINTS = ['google 한국', 'ko-kr-x-ism', 'ko-kr-x-kob', 'yuna', 'sora', 'sunhi', 'heami', 'samsung'];
const NON_KOREAN_HINTS = ['chinese', 'japanese', 'english', 'espanol', 'español', 'francais', 'français', 'deutsch', '中文', '日本語', '영어', '일본어', '중국어'];
const TTS_VOICE_KEY = 'wooju_tts_voice';

// 목소리 목록을 미리 불러 두고, 목록이 늦게 올 때(voiceschanged)도 받아 둔다.
if ('speechSynthesis' in window) {
  try {
    speechSynthesis.getVoices();
    speechSynthesis.addEventListener('voiceschanged', () => { try { speechSynthesis.getVoices(); } catch (e) { /* 무시 */ } });
  } catch (e) { /* 무시 */ }
}

function voiceLang(v) {
  return String((v && v.lang) || '').toLowerCase().replace(/_/g, '-');
}

// 한국어 목소리 점수: 기기(OS) 기본 목소리 > ko-KR > 자연스러운 목소리 > 이름에 한국어 > 기기 내장
function koreanVoiceScore(v) {
  const lang = voiceLang(v);
  const name = String(v.name || '').toLowerCase();
  let score = 0;
  if (v && v.default) score += 200; // 기기 기본 목소리가 이름순 상관없이 항상 1순위
  if (lang === 'ko-kr' || lang.startsWith('ko-kr')) score += 100; // ko-kr 우선
  if (KOREAN_VOICE_HINTS.some((h) => name.includes(h))) score += 50; // 자연스러운 한국어 목소리 우선
  if (name.includes('한국') || name.includes('korean') || name.includes('ko-kr')) score += 10;
  if (v && v.localService) score += 1; // 점수가 같으면 기기에 내장된 목소리 쪽
  return score;
}

function rankedKoreanVoices(voices) {
  let list = voices;
  if (!list) {
    try { list = ('speechSynthesis' in window) ? speechSynthesis.getVoices() : []; } catch (e) { list = []; }
  }
  const ranked = [];
  for (const v of (list || [])) {
    const lang = voiceLang(v);
    if (!lang.startsWith('ko')) continue; // 한국어가 아닌 목소리는 제외
    const name = String(v.name || '').toLowerCase();
    if (NON_KOREAN_HINTS.some((h) => name.includes(h))) continue; // 이름부터 다른 언어인 것도 제외
    ranked.push({ v, score: koreanVoiceScore(v) });
  }
  ranked.sort((a, b) => b.score - a.score || String(a.v.name || '').localeCompare(String(b.v.name || '')));
  return ranked;
}

export function pickKoreanVoice(voices) {
  const ranked = rankedKoreanVoices(voices);
  return ranked.length ? ranked[0].v : null;
}

// 설정 화면의 목소리 목록 (pickKoreanVoice와 같은 점수 순서)
export function listKoreanVoices(voices) {
  return rankedKoreanVoices(voices).map((r) => r.v);
}

// 이 기기에 저장해 둔 목소리 고르기 값 ('' = 자동, 'system' = 예전 방식, 그 밖 = voiceURI 또는 이름)
export function getTtsVoicePref() {
  try { return localStorage.getItem(TTS_VOICE_KEY) || ''; } catch (e) { return ''; }
}

export function setTtsVoicePref(val) {
  try {
    const v = String(val || '');
    if (v) localStorage.setItem(TTS_VOICE_KEY, v);
    else localStorage.removeItem(TTS_VOICE_KEY);
  } catch (e) { /* 무시 */ }
}

function findVoiceByPref(pref) {
  try {
    const all = ('speechSynthesis' in window) ? speechSynthesis.getVoices() : [];
    for (const v of (all || [])) {
      if (v && (v.voiceURI === pref || v.name === pref)) return v;
    }
  } catch (e) { /* 무시 */ }
  return null;
}

export function speak(text) {
  try {
    if (!('speechSynthesis' in window) || !text) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const pref = getTtsVoicePref();
    if (pref === 'system') {
      // 예전 방식(v5 전): 목소리를 넣지 않고 언어만 정해 기기 기본 목소리 그대로 읽는다
      u.lang = 'ko-KR';
    } else {
      // 고른 목소리가 이 기기에 있으면 그것, 없거나 자동이면 기기 기본 한국어 목소리
      const match = (pref && pref !== 'auto') ? findVoiceByPref(pref) : null;
      const v = match || pickKoreanVoice();
      if (v) {
        u.voice = v;
        u.lang = v.lang || 'ko-KR';
      } else {
        u.lang = 'ko-KR';
      }
    }
    u.rate = 0.95;
    speechSynthesis.speak(u);
  } catch (e) { /* 소리 없이 진행 */ }
}

let audioCtx;
export function fanfare() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const t0 = audioCtx.currentTime;
    [523, 659, 784, 1047].forEach((f, i) => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = 'triangle';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + i * 0.12);
      g.gain.exponentialRampToValueAtTime(0.25, t0 + i * 0.12 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.12 + 0.3);
      o.connect(g).connect(audioCtx.destination);
      o.start(t0 + i * 0.12);
      o.stop(t0 + i * 0.12 + 0.32);
    });
  } catch (e) { /* 소리 없이 진행 */ }
}

// ---- 알림 글 ----
export function toast(msg) {
  const t = el('div', { class: 'toast' }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), 2400);
}

// ---- 확인 창 (아이에게도 보이므로 큰 버튼) ----
export function confirmBox(message, { yes = '네', no = '아니요' } = {}) {
  return new Promise((resolve) => {
    const close = (v) => { ov.remove(); resolve(v); };
    const ov = el('div', { class: 'overlay center' },
      el('div', { class: 'dialog' },
        el('div', { class: 'dialog-msg' }, message),
        el('div', { class: 'dialog-btns' },
          el('button', { class: 'btn big', onclick: () => close(false) }, no),
          el('button', { class: 'btn big primary', onclick: () => close(true) }, yes))));
    document.body.append(ov);
  });
}

// ---- 폭죽 ----
const CONFETTI = ['#ff6b8b', '#ffc83d', '#4cc9a0', '#5aa9ff', '#a98bff', '#ff9d4d'];
function confetti(parent, n = 44) {
  for (let i = 0; i < n; i++) {
    parent.append(el('span', {
      class: 'confetti',
      style: {
        left: `${Math.random() * 100}%`,
        background: CONFETTI[i % CONFETTI.length],
        animationDelay: `${Math.random() * 0.9}s`,
        animationDuration: `${1.8 + Math.random() * 1.6}s`,
        transform: `rotate(${Math.random() * 360}deg)`,
      },
    }));
  }
}

// ---- 축하 화면: 화면을 누르면 닫히고, 닫힌 뒤에 promise가 끝난다 ----
// opts: { title, sub, visual(Node), say(읽어 줄 말), actions:[{label, fn}] }
export function celebrate(opts) {
  return new Promise((resolve) => {
    let ready = false;
    setTimeout(() => { ready = true; }, 700);
    const ov = el('div', {
      class: 'celebrate',
      onclick: () => {
        if (!ready) return;
        try { speechSynthesis.cancel(); } catch (e) { /* 무시 */ }
        ov.remove();
        resolve();
      },
    });
    confetti(ov);
    ov.append(el('div', { class: 'cel-card' },
      opts.visual ? el('div', { class: 'cel-visual' }, opts.visual) : null,
      el('div', { class: 'cel-title' }, opts.title),
      opts.sub ? el('div', { class: 'cel-sub' }, opts.sub) : null,
      opts.actions && opts.actions.length
        ? el('div', { class: 'cel-actions' }, opts.actions.map((a) =>
          el('button', { class: 'btn big', onclick: (e) => { e.stopPropagation(); a.fn(); } }, a.label)))
        : null,
      el('div', { class: 'cel-hint' }, '화면을 누르면 닫혀요')));
    document.body.append(ov);
    fanfare();
    if (opts.say) setTimeout(() => speak(opts.say), 500);
  });
}

// 아이가 "했어요"를 누를 때마다 보여 주는 칭찬 화면
const PRAISES = ['참 잘했어요!', '최고예요!', '멋져요!', '대단해요!', '해냈어요!'];
export function praiseDone(act) {
  const title = PRAISES[Math.floor(Math.random() * PRAISES.length)];
  return celebrate({
    title, sub: `${act.name} 했어요`,
    visual: el('div', { class: 'big-emoji' }, act.icon || '👍'), say: `${act.name} 했어요! ${title}`,
  });
}

// 작은 칭찬: 누르는 것을 막지 않고 잠깐 보였다가 사라진다
export function miniCheer(text = '참 잘했어요!') {
  const ov = el('div', { class: 'mini-cheer' }, el('div', { class: 'mini-cheer-text' }, text));
  confetti(ov, 18);
  document.body.append(ov);
  fanfare();
  speak(text);
  setTimeout(() => ov.remove(), 2000);
}

// 모달 창 노드 (큰 화면 위에 뜨는 카드). 화면을 다시 그릴 때마다 새로 만들어 쓴다.
export function modalNode(title, bodyNode, close, { wide = false } = {}) {
  const ov = el('div', { class: 'overlay', onclick: (e) => { if (e.target === ov) close(); } },
    el('div', { class: wide ? 'modal wide' : 'modal' },
      el('div', { class: 'modal-head' },
        el('div', { class: 'modal-title' }, title),
        el('button', { class: 'btn icon', 'aria-label': '닫기', onclick: close }, '✕')),
      el('div', { class: 'modal-body' }, bodyNode)));
  return ov;
}

// body에 바로 붙이는 모달. close 함수를 돌려준다.
export function openModal(title, bodyNode, opts = {}) {
  const close = () => { ov.remove(); if (opts.onClose) opts.onClose(); };
  const ov = modalNode(title, bodyNode, close, opts);
  document.body.append(ov);
  return { close, ov };
}

// ---- 뒤로 가기 버튼: 열린 창을 한 단계씩 닫는다. 처음 화면에서는 그대로 앱을 나간다 ----
let navDepth = 0; // 앱이 쌓아 둔 기록 수 (열린 창 단계 수와 같아야 한다)
let navSkip = 0;  // 우리가 history.go로 되돌릴 때 생기는 popstate 수 (무시한다)
let navBack = null;
let navReady = false;
export function setBackHandler(onBack) {
  navBack = onBack;
  if (navReady) return;
  navReady = true;
  window.addEventListener('popstate', () => {
    if (navSkip > 0) { navSkip--; return; }
    if (navDepth <= 0) return;
    navDepth--;
    if (navBack) navBack();
  });
}
// 지금 열린 창 단계 수에 맞춰 기록을 쌓거나 되돌린다
export function setBackLevel(level) {
  while (navDepth < level) { history.pushState({ wooju: navDepth + 1 }, ''); navDepth++; }
  if (navDepth > level) {
    const n = navDepth - level;
    navDepth = level;
    navSkip += 1; // history.go는 여러 단계를 한 번에 되돌려도 popstate는 한 번만 온다
    history.go(-n);
  }
}

// ---- 입력 중에는 화면을 다시 그리지 않는다 ----
// 다만 입력 칸에 커서만 남아 있고 5초 넘게 아무것도 치지 않으면, 값을 저장(blur)하고 다시 그린다.
// (폰에서는 입력을 끝내도 커서가 칸에 남아서, 다른 기기에서 온 부탁이 화면에 안 나오던 문제)
let lastTyped = 0;
const markTyped = () => { lastTyped = Date.now(); };
window.addEventListener('input', markTyped, true);
window.addEventListener('focusin', markTyped, true);
let typingTimer = null;
export function typingIn(root, retry) {
  const a = document.activeElement;
  if (!a || !root.contains(a) || !/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.readOnly) return false;
  const idle = Date.now() - lastTyped;
  if (idle < 5000) {
    clearTimeout(typingTimer);
    typingTimer = setTimeout(retry, 5000 - idle + 50);
    return true;
  }
  a.blur(); // 바뀐 값은 여기서 저장된다
  return false;
}
