// Ubin warna dari atas untuk track_limits.py: node scripts/track_topview.mjs <port-chrome-debug> <id> <tiles.json> <folder-keluaran>
// Butuh dev server (localhost:3000) dan Chrome headless dengan --remote-debugging-port. Membuka public/_debug/track-view.html.
import fs from 'node:fs';
const [port, id, list, outDir] = process.argv.slice(2);
const tiles = JSON.parse(fs.readFileSync(list, 'utf8'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let target;
for (let i = 0; i < 60 && !target; i++) {
  try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page'); } catch { await sleep(250); }
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let n = 0; const pending = new Map();
ws.addEventListener('message', ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') console.log('[exception]', m.params.exceptionDetails.exception?.description?.slice(0, 300));
});
const send = (method, params = {}) => new Promise(r => { const k = ++n; pending.set(k, r); ws.send(JSON.stringify({ id: k, method, params })); });
const evaluate = async expression => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
await send('Runtime.enable'); await send('Page.enable');
await send('Page.navigate', { url: `http://localhost:3000/_debug/track-view.html?id=${id}&v=${Date.now()}` });
for (let i = 0; i < 240 && !(await evaluate('window.__ready === true')); i++) await sleep(500);
fs.mkdirSync(outDir, { recursive: true });
// Ubin yang sudah ada dilewati (bisa dilanjutkan); ubin yang macet (konteks GPU hilang) -> keluar kode 2, ulangi.
const timeout = ms => new Promise((_, fail) => setTimeout(() => fail(new Error('timeout')), ms));
for (const [k, t] of tiles.entries()) {
  if (fs.existsSync(`${outDir}/${k}.png`)) continue;
  let url;
  try { url = await Promise.race([evaluate(`tile(${t.x0}, ${t.z0}, ${t.x1}, ${t.z1}, ${t.w}, ${t.h}, ${t.clip})`), timeout(30000)]); } catch { url = null; }
  if (!url) { console.log('macet di ubin', k); process.exit(2); }
  fs.writeFileSync(`${outDir}/${k}.png`, Buffer.from(url.split(',')[1], 'base64'));
}
console.log('ubin', tiles.length);
ws.close(); process.exit(0);
