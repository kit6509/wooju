// 저장소: 같은 인터페이스로 Firebase(Firestore) 또는 체험 모드(이 기기에만 저장)를 쓴다.
// 화면은 db.list / db.get 으로 메모리의 최신 데이터를 읽고, db.set / db.del 로 바꾼다.
// 바뀔 때마다 db.subscribe 로 등록한 함수가 불린다.
import { firebaseConfig } from './firebase-config.js';

export const COLS = ['activities', 'logs', 'stickers', 'badges', 'rewards', 'claims', 'stickerRequests', 'homework', 'restDays', 'dayNotes', 'settings', 'routineDays', 'kidMessages'];

export const isCloudConfigured = () =>
  !!(firebaseConfig && firebaseConfig.apiKey && !String(firebaseConfig.apiKey).startsWith('YOUR_'));

const APP_URL = 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
const FS_URL = 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

const reportError = (err) => {
  console.error(err);
  window.dispatchEvent(new CustomEvent('db-error', { detail: err }));
};

const clean = (obj) => JSON.parse(JSON.stringify(obj)); // undefined 제거 (Firestore는 undefined를 거부)

export async function openDb(familyKey) {
  const data = Object.fromEntries(COLS.map((c) => [c, {}]));
  const listeners = new Set();
  let queued = false;
  const notify = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });
    });
  };
  const replace = (col, docs) => { data[col] = docs; notify(); };

  const backend = isCloudConfigured() ? await cloudBackend(familyKey) : localBackend(familyKey);
  await backend.start(data, replace);

  const photoCache = new Map();
  return {
    mode: backend.mode,
    familyKey,
    list: (col) => Object.values(data[col]),
    get: (col, id) => data[col][id],
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    set(col, id, obj) {
      const doc = { ...clean(obj), id };
      data[col][id] = doc;
      notify();
      Promise.resolve(backend.write(col, id, doc)).catch(reportError);
    },
    patch(col, id, partial) { this.set(col, id, { ...(data[col][id] || {}), ...partial }); },
    del(col, id) {
      delete data[col][id];
      notify();
      Promise.resolve(backend.remove(col, id)).catch(reportError);
    },
    async putPhoto(dataUrl, id) {
      id = id || `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      photoCache.set(id, dataUrl);
      await backend.putPhoto(id, dataUrl);
      return id;
    },
    async getPhoto(id) {
      if (photoCache.has(id)) return photoCache.get(id);
      const v = await backend.getPhoto(id);
      if (v) photoCache.set(id, v);
      return v;
    },
    delPhoto(id) {
      photoCache.delete(id);
      Promise.resolve(backend.delPhoto(id)).catch(reportError);
    },
    exportAll() { return clean(data); },
  };
}

// ---------- 체험 모드: localStorage + IndexedDB(사진) ----------
function localBackend(familyKey) {
  const KEY = `kid.data.${familyKey}`;
  let data;
  const idb = () => new Promise((res, rej) => {
    const r = indexedDB.open('kid-photos', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('p');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const tx = async (mode, fn) => {
    const d = await idb();
    return new Promise((res, rej) => {
      const t = d.transaction('p', mode);
      const req = fn(t.objectStore('p'));
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
    });
  };
  const save = () => {
    try { localStorage.setItem(KEY, JSON.stringify(data)); }
    catch (e) { reportError(new Error('저장 공간이 부족해요')); }
  };
  return {
    mode: 'local',
    async start(d, replace) {
      data = d;
      try {
        const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
        for (const c of COLS) if (saved[c]) d[c] = saved[c];
      } catch (e) { /* 새로 시작 */ }
      window.addEventListener('storage', (ev) => {
        if (ev.key !== KEY || !ev.newValue) return;
        try {
          const saved = JSON.parse(ev.newValue);
          for (const c of COLS) replace(c, saved[c] || {});
        } catch (e) { /* 무시 */ }
      });
    },
    write: () => save(),
    remove: () => save(),
    putPhoto: (id, v) => tx('readwrite', (s) => s.put(v, `${familyKey}/${id}`)),
    getPhoto: (id) => tx('readonly', (s) => s.get(`${familyKey}/${id}`)),
    delPhoto: (id) => tx('readwrite', (s) => s.delete(`${familyKey}/${id}`)),
  };
}

// ---------- Firebase Firestore ----------
async function cloudBackend(familyKey) {
  const [{ initializeApp }, fs] = await Promise.all([import(APP_URL), import(FS_URL)]);
  const app = initializeApp(firebaseConfig);
  let db;
  try {
    db = fs.initializeFirestore(app, {
      localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }),
    });
  } catch (e) {
    db = fs.getFirestore(app);
  }
  const ref = (col, id) => fs.doc(db, 'families', familyKey, col, id);
  return {
    mode: 'cloud',
    start(d, replace) {
      return new Promise((resolve) => {
        const first = new Set();
        const done = (c) => { first.add(c); if (first.size === COLS.length) resolve(); };
        for (const c of COLS) {
          fs.onSnapshot(fs.collection(db, 'families', familyKey, c), (snap) => {
            const m = {};
            snap.forEach((s) => { m[s.id] = { ...s.data(), id: s.id }; });
            replace(c, m);
            done(c);
          }, (err) => { reportError(err); done(c); });
        }
        setTimeout(resolve, 10000); // 오프라인에서 너무 오래 기다리지 않기
        // 화면을 내려 뒀다가 다시 열면 연결이 멈춰 있을 수 있다. 다시 연결해서 그동안 바뀐 것을 바로 받는다.
        let hiddenAt = 0;
        document.addEventListener('visibilitychange', () => {
          if (document.hidden) { hiddenAt = Date.now(); return; }
          if (Date.now() - hiddenAt < 3000) return;
          fs.disableNetwork(db).then(() => fs.enableNetwork(db)).catch(() => {});
        });
        window.addEventListener('online', () => { fs.enableNetwork(db).catch(() => {}); });
      });
    },
    write: (col, id, obj) => fs.setDoc(ref(col, id), obj),
    remove: (col, id) => fs.deleteDoc(ref(col, id)),
    putPhoto: (id, v) => fs.setDoc(ref('photos', id), { data: v, createdAt: Date.now() }),
    async getPhoto(id) {
      const s = await fs.getDoc(ref('photos', id));
      return s.exists() ? s.data().data : null;
    },
    delPhoto: (id) => fs.deleteDoc(ref('photos', id)),
  };
}
