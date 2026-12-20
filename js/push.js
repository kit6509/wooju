// 부모 폰 알림 (텔레그램 봇): 앱이 꺼져 있어도 부모 폰의 텔레그램으로 알림이 간다.
// 설정은 settings/main.telegram = { on, botToken, chatId, events: { 종류: false면 끔 }, showText }
// 브라우저에서 api.telegram.org로 보낼 때는 헤더를 붙이지 않고 URLSearchParams(단순 요청)로 보낸다.
// JSON으로 보내면 CORS preflight(OPTIONS)가 먼저 가는데 api.telegram.org는 OPTIONS에 501을 돌려준다.

const TG_API = 'https://api.telegram.org';

export const PUSH_EVENTS = [
  { id: 'request', label: '⭐ 스티커 부탁' },
  { id: 'claim', label: '🎁 보상 부탁' },
  { id: 'badge', label: '🏅 배지 받음' },
  { id: 'done', label: '✅ 활동 했어요' },
  { id: 'routine', label: '☀️ 아침미션 · 잠자기 다 함' },
  { id: 'message', label: '💬 아이가 보낸 말' },
];

export function pushConf(db) {
  const m = db.get('settings', 'main') || {};
  return m.telegram || null;
}

export function pushOn(db, event) {
  const c = pushConf(db);
  if (!c || !c.on || !c.botToken || !c.chatId) return false;
  return !event || !c.events || c.events[event] !== false;
}

// 마지막 sendPush()가 실패한 원인 (성공하면 빈 문자열)
let lastPushError = '';
export function getLastPushError() { return lastPushError; }

// event: PUSH_EVENTS의 id. force: 꺼져 있어도 보낸다 (시험 알림)
export async function sendPush(db, event, title, message, { force = false } = {}) {
  lastPushError = '';
  const c = pushConf(db);
  if (!c || !c.botToken || !c.chatId) { lastPushError = '봇 토큰 또는 챗 ID가 없어요'; return false; }
  if (!force && !pushOn(db, event)) { lastPushError = '알림 꺼짐'; return false; }
  const text = message ? `${title}\n${message}` : title;
  if (window.__pushHook) { window.__pushHook({ chat_id: c.chatId, text }); return true; } // 확인용 (실제로 보내지 않는다)
  try {
    // 헤더 없는 POST + URLSearchParams = CORS 단순 요청 (preflight 없음)
    const r = await fetch(`${TG_API}/bot${encodeURIComponent(c.botToken)}/sendMessage`, {
      method: 'POST',
      body: new URLSearchParams({ chat_id: c.chatId, text }),
    });
    let data = null;
    try { data = await r.json(); } catch (e) { data = null; }
    if (!r.ok || !data || !data.ok) {
      lastPushError = data && data.description ? `HTTP ${r.status}: ${data.description}` : `HTTP ${r.status}`;
      return false;
    }
    return true;
  } catch (e) {
    lastPushError = (e && (e.name ? `${e.name}: ${e.message}` : String(e))) || '알 수 없는 오류';
    return false; // 인터넷이 끊겨도 앱은 그대로 쓴다
  }
}

// 봇 방에서 /start를 누른 뒤 getUpdates에서 그 대화(chat)의 ID를 찾아 준다
export async function findTelegramChatId(botToken) {
  const token = String(botToken || '').trim();
  if (!token) return { ok: false, error: '봇 토큰을 먼저 넣어 주세요' };
  try {
    const r = await fetch(`${TG_API}/bot${encodeURIComponent(token)}/getUpdates`);
    let data = null;
    try { data = await r.json(); } catch (e) { data = null; }
    if (!r.ok || !data || !data.ok) {
      const why = data && data.description;
      return { ok: false, error: why ? `HTTP ${r.status}: ${why}` : `HTTP ${r.status}` };
    }
    const list = Array.isArray(data.result) ? data.result : [];
    for (let i = list.length - 1; i >= 0; i--) {
      const u = list[i] || {};
      const chat = (u.message && u.message.chat)
        || (u.edited_message && u.edited_message.chat)
        || (u.my_chat_member && u.my_chat_member.chat)
        || (u.callback_query && u.callback_query.message && u.callback_query.message.chat);
      if (chat) {
        return {
          ok: true,
          chatId: String(chat.id),
          label: chat.username ? `@${chat.username}` : (chat.first_name || chat.title || String(chat.id)),
        };
      }
    }
    return { ok: false, error: '봇 방에서 "시작(/start)"을 누른 뒤 다시 시도해요' };
  } catch (e) {
    return { ok: false, error: (e && (e.name ? `${e.name}: ${e.message}` : String(e))) || '알 수 없는 오류' };
  }
}
