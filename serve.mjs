// 체험용 작은 웹 서버: node serve.mjs  →  http://localhost:8080
// 기본은 체험 모드(이 PC에만 저장)로 연다. 실제 Firebase에 연결해 보려면: node serve.mjs --cloud
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const cloud = process.argv.includes('--cloud');
const root = path.dirname(fileURLToPath(import.meta.url));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

// 파일을 고치면 열려 있는 화면이 스스로 새로고침된다 (이 체험 서버에서만, 올리는 앱에는 들어가지 않는다)
const stamp = () => {
  let m = 0;
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'tests' || e.name === 'node_modules') continue;
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f); else m = Math.max(m, fs.statSync(f).mtimeMs);
    }
  };
  walk(root);
  return String(m);
};
const LIVE = [
  'let v = null;',
  'setInterval(async () => {',
  '  try {',
  "    const t = await (await fetch('/__stamp', { cache: 'no-store' })).text();",
  '    if (v === null) v = t; else if (t !== v) location.reload();',
  '  } catch (e) { /* 서버가 꺼져 있으면 그대로 둔다 */ }',
  '}, 1500);',
].join('\n');
const send = (res, type, body) => { res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };

http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/__stamp') return send(res, 'text/plain', stamp());
  if (p === '/__live.js') return send(res, types['.js'], LIVE);
  if (p.endsWith('/')) p += 'index.html';
  if (!cloud && p === '/js/firebase-config.js') { // 체험 모드: 설정값을 빈 값으로 내보내 실제 데이터에 닿지 않게 한다
    return send(res, types['.js'], "export const firebaseConfig = { apiKey: 'YOUR_API_KEY' };");
  }
  const f = path.resolve(path.join(root, p));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('없는 파일'); return; }
  if (p === '/index.html') {
    return send(res, types['.html'], fs.readFileSync(f, 'utf8').replace('</body>', '  <script src="/__live.js"></script>\n</body>'));
  }
  return send(res, types[path.extname(f)] || 'application/octet-stream', fs.readFileSync(f));
}).listen(8080, '127.0.0.1', () => console.log('http://localhost:8080' + (cloud ? ' (실제 Firebase 연결)' : ' (체험 모드)')));
