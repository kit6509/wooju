// 부모 폰 알림 (ntfy): 앱이 꺼져 있어도 부모 폰의 ntfy 앱으로 알림이 간다.
// 설정은 settings/main.ntfy = { on, topic, events: { 종류: false면 끔 }, showText }
// 채널 이름(topic)이 비밀번호 역할을 하므로 길고 추측하기 어렵게 만든다. 알림에는 짧은 문구만 넣는다.

export const PUSH_SERVER = 'https://ntfy.sh';

export const PUSH_EVENTS = [
  { id: 'request', label: '⭐ 스티커 부탁' },
  { id: 'claim', label: '🎁 보상 부탁' },
  { id: 'badge', label: '🏅 배지 받음' },
  { id: 'done', label: '✅ 활동 했어요' },
  { id: 'routine', label: '☀️ 아침미션 · 잠자기 다 함' },
  { id: 'message', label: '💬 아이가 보낸 말' },
];

export function makeTopic() {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  return 'wooju-' + [...bytes].map((b) => abc[b % abc.length]).join('');
}

export function pushConf(db) {
  const m = db.get('settings', 'main') || {};
  return m.ntfy || null;
}

export function pushOn(db, event) {
  const c = pushConf(db);
  if (!c || !c.on || !c.topic) return false;
  return !event || !c.events || c.events[event] !== false;
}

// 마지막 sendPush()가 실패한 원인 (성공하면 빈 문자열)
let lastPushError = '';
export function getLastPushError() { return lastPushError; }

// event: PUSH_EVENTS의 id. force: 꺼져 있어도 보낸다 (시험 알림)
export async function sendPush(db, event, title, message, { force = false } = {}) {
  lastPushError = '';
  const c = pushConf(db);
  if (!c || !c.topic) { lastPushError = '채널(topic) 설정 없음'; return false; }
  if (!force && !pushOn(db, event)) { lastPushError = '알림 꺼짐'; return false; }
  const body = { topic: c.topic, title, message: message || '눌러서 확인해요', priority: 4 };
  if (window.__pushHook) { window.__pushHook(body); return true; } // 확인용 (실제로 보내지 않는다)
  try {
    // JSON 글자로 보내면 브라우저가 따로 허락을 묻지 않는 단순 요청이 된다
    const r = await fetch(PUSH_SERVER + '/', { method: 'POST', body: JSON.stringify(body) });
    if (!r.ok) {
      const txt = (await r.text().catch(() => '')).replace(/\s+/g, ' ').trim();
      lastPushError = 'HTTP ' + r.status + (txt ? ': ' + txt.slice(0, 80) : '');
      return false;
    }
    return true;
  } catch (e) {
    lastPushError = (e && (e.name ? `${e.name}: ${e.message}` : String(e))) || '알 수 없는 오류';
    return false; // 인터넷이 끊겨도 앱은 그대로 쓴다
  }
}
