// 그림 부품: 재미 얼굴 5단계, 배지 메달. 모두 SVG로 직접 그려서 기기마다 모양이 달라지지 않는다.
import { svg } from './util.js';

const FACE_FILL = { 1: '#d5d7dc', 2: '#c3def5', 3: '#fff1ad', 4: '#ffd9a0', 5: '#ffb8d1' };
const INK = '#5b4636';
const line = { fill: 'none', stroke: INK, 'stroke-width': 4.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };

export function face(level, size = 48) {
  const kids = [svg('circle', { cx: 50, cy: 50, r: 46, fill: FACE_FILL[level], stroke: INK, 'stroke-width': 4 })];
  const dot = (cx) => svg('circle', { cx, cy: 46, r: 5, fill: INK });
  if (level === 1) {
    kids.push(
      svg('path', { ...line, d: 'M27 36 L43 46 L27 56' }),
      svg('path', { ...line, d: 'M73 36 L57 46 L73 56' }),
      svg('path', { ...line, d: 'M32 76 Q50 56 68 76' }),
    );
  } else if (level === 2) {
    kids.push(dot(34), dot(66), svg('path', { ...line, d: 'M36 72 Q50 61 64 72' }));
  } else if (level === 3) {
    kids.push(dot(34), dot(66), svg('path', { ...line, d: 'M36 68 L64 68' }));
  } else if (level === 4) {
    kids.push(dot(34), dot(66), svg('path', { ...line, d: 'M33 62 Q50 80 67 62' }));
  } else {
    kids.push(
      svg('circle', { cx: 24, cy: 62, r: 7, fill: '#ff8aa8', opacity: 0.55 }),
      svg('circle', { cx: 76, cy: 62, r: 7, fill: '#ff8aa8', opacity: 0.55 }),
      svg('path', { ...line, d: 'M25 50 Q34 36 43 50' }),
      svg('path', { ...line, d: 'M57 50 Q66 36 75 50' }),
      svg('path', { d: 'M30 60 Q50 92 70 60 Z', fill: '#8b2c4a', stroke: INK, 'stroke-width': 4, 'stroke-linejoin': 'round' }),
    );
  }
  return svg('svg', { viewBox: '0 0 100 100', width: size, height: size, class: 'face', role: 'img' }, ...kids);
}

// 배지 메달: fill=메달 안쪽 색, icon=가운데 글자/이모지
export function medal({ fill = '#ffd34d', icon = '★', size = 64, dim = false, stroke = '#d9a000' } = {}) {
  return svg('svg', {
    viewBox: '0 0 100 120', width: size, height: size * 1.2,
    class: dim ? 'medal dim' : 'medal', role: 'img',
  },
  svg('polygon', { points: '30,2 54,50 40,58 14,8', fill: '#ef5b5b' }),
  svg('polygon', { points: '70,2 46,50 60,58 86,8', fill: '#4c8df6' }),
  svg('circle', { cx: 50, cy: 74, r: 38, fill: '#e8b100' }),
  svg('circle', { cx: 50, cy: 74, r: 31, fill, stroke, 'stroke-width': 2 }),
  svg('text', {
    x: 50, y: 74, 'text-anchor': 'middle', 'dominant-baseline': 'central',
    'font-size': 34, fill: '#8a6400',
  }, icon));
}

// 클라이밍 테이프 한 조각
export function tape(hex, w = 40, h = 18) {
  return svg('svg', { viewBox: '0 0 40 18', width: w, height: h, class: 'tape' },
    svg('rect', { x: 1, y: 1, width: 38, height: 16, rx: 3, fill: hex, stroke: '#9a8f86', 'stroke-width': 1.5 }));
}

// 칭찬 스티커 모양 그리기: 보통은 이모지 글자, "medal:#색"이면 그 색의 클라이밍 배지 메달.
// 메달은 글자 크기(em)를 따라가서 이모지 스티커와 같은 크기로 보인다.
export const MEDAL_PREFIX = 'medal:';
export function stickerFace(shape) {
  const s = shape || '⭐';
  if (!s.startsWith(MEDAL_PREFIX)) return s;
  const hex = s.slice(MEDAL_PREFIX.length);
  const m = medal({ fill: hex, icon: '★', size: 100, stroke: hex.toUpperCase() === '#FFFFFF' ? '#d1d5db' : undefined });
  m.setAttribute('width', '0.9em');
  m.setAttribute('height', '1.08em');
  m.setAttribute('class', 'medal stk-medal');
  return m;
}
