// 공통 도우미: DOM 만들기, 날짜 계산 (한국 시간 기준)
// 화면은 innerHTML 없이 el()/svg()로만 만든다.

const SVG_NS = 'http://www.w3.org/2000/svg';

// 앱 버전 (sw.js의 CACHE 'wooju-v7'과 맞춘다. 캐시를 올리면 여기도 함께 올린다)
export const APP_VERSION = 'v7';

function append(node, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false || c === true) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function el(tag, props, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'style' && typeof v === 'object') {
      for (const [sk, sv] of Object.entries(v)) {
        if (sk.startsWith('--')) node.style.setProperty(sk, sv);
        else node.style[sk] = sv;
      }
    }
    else if (k === 'style') node.setAttribute('style', v);
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k in node) {
      try { node[k] = v; } catch (e) { node.setAttribute(k, v === true ? '' : v); } // list 처럼 읽기 전용인 것
    }
    else node.setAttribute(k, v === true ? '' : v);
  }
  append(node, children);
  return node;
}

export function svg(tag, attrs, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    node.setAttribute(k, v);
  }
  append(node, children);
  return node;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// ---- 날짜 (모두 'YYYY-MM-DD' 문자열, 한국 시간) ----
export function todayStr() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
}
const parse = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
export const addDays = (s, n) => {
  const d = parse(s);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const dow = (s) => parse(s).getUTCDay();
export const monthOf = (s) => s.slice(0, 7);
export function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}
export const monthLabel = (ym) => `${Number(ym.slice(0, 4))}년 ${Number(ym.slice(5, 7))}월`;
export const shortMonth = (ym) => `${Number(ym.slice(5, 7))}월`;
export const DOW_KO = ['일', '월', '화', '수', '목', '금', '토'];
export const dateLabel = (s) => `${Number(s.slice(5, 7))}월 ${Number(s.slice(8, 10))}일 (${DOW_KO[dow(s)]})`;
export const dayNum = (s) => Number(s.slice(8, 10));

// 달력 칸: 앞쪽 빈칸(null) + 날짜들 + 뒤쪽 빈칸
export function monthCells(ym) {
  const [y, m] = ym.split('-').map(Number);
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = Array(lead).fill(null);
  for (let d = 1; d <= n; d++) cells.push(`${ym}-${String(d).padStart(2, '0')}`);
  while (cells.length % 7) cells.push(null);
  return cells;
}

// 최근 n개월 (끝 달 포함)
export function lastMonths(endYm, n) {
  return Array.from({ length: n }, (_, i) => addMonths(endYm, i - (n - 1)));
}

// ---- 가족 키 ----
export function makeFamilyKey() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}
export const validFamilyKey = (k) => /^[A-Za-z0-9]{16,40}$/.test(k || '');
