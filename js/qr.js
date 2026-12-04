// QR 코드 그리기. 만드는 라이브러리는 필요할 때만 CDN에서 불러온다.
import { el, svg } from './util.js';

const LIB = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';
let loading;
function loadLib() {
  if (window.qrcode) return Promise.resolve();
  loading = loading || new Promise((res, rej) => {
    const s = el('script', { src: LIB, onload: res, onerror: () => rej(new Error('QR 라이브러리를 불러오지 못했어요')) });
    document.head.append(s);
  });
  return loading;
}

// text를 QR 그림(svg)으로 만든다. 실패하면 null.
export async function qrSvg(text, px = 240) {
  try {
    await loadLib();
    const qr = window.qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const m = 2;
    let d = '';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
    }
    return svg('svg', { viewBox: `0 0 ${n + m * 2} ${n + m * 2}`, width: px, height: px, class: 'qr', 'shape-rendering': 'crispEdges' },
      svg('rect', { width: n + m * 2, height: n + m * 2, fill: '#fff' }),
      svg('path', { d, fill: '#000' }));
  } catch (e) {
    return null;
  }
}

// 기기 연결 주소: 이 앱의 주소 뒤에 #join=가족키&mode=kid|admin
export function joinLink(familyKey, mode) {
  return `${location.origin}${location.pathname}#join=${familyKey}&mode=${mode}`;
}
