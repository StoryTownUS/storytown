#!/usr/bin/env node
// X-Ray job 6 check: the /dev/xray page shows one box per system in xray/systems.json, every box carries
// data-status (its colour), and clicking a box opens a panel listing that system's paths. Saves screenshots.
//   (app running: npm run dev)   node xray/tools/page-check.mjs [--app http://localhost:3000] [--out xray/screenshots] [--headless]
// Node >= 22 only (built-in fetch + WebSocket); launches its own Chrome with a temporary profile.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const APP = arg('--app', 'http://localhost:3000').replace(/\/$/, '');
const OUT = resolve(ROOT, arg('--out', 'xray/screenshots'));
const HEADLESS = process.argv.includes('--headless');
const PORT = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CHROMES = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];

const systems = JSON.parse(readFileSync(join(ROOT, 'xray/systems.json'), 'utf8')).systems;
const chrome = CHROMES.find((p) => existsSync(p));
if (!chrome) { console.error('Chrome not found'); process.exit(2); }
const proc = spawn(chrome, [
  ...(HEADLESS ? ['--headless=new', '--no-sandbox', '--disable-gpu'] : []),
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${join(tmpdir(), 'storytown-xray-pagecheck')}`,
  '--no-first-run', '--window-size=1600,1000', 'about:blank',
], { stdio: 'ignore' });

let ws, id = 0; const pending = new Map();
const send = (method, params = {}) => new Promise((res, rej) => {
  pending.set(++id, { res, rej });
  ws.send(JSON.stringify({ id, method, params }));
});
async function evaluate(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
}
async function shot(name) {
  mkdirSync(OUT, { recursive: true });
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(OUT, name), Buffer.from(data, 'base64'));
  return join(OUT, name);
}
async function waitFor(expr, ms = 90000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await evaluate(expr).catch(() => false)) return true; await sleep(500); }
  return false;
}

const fails = [];
try {
  let page;
  for (let i = 0; i < 40 && !page; i++) { try { page = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === 'page'); } catch { await sleep(300); } }
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${APP}/dev/xray${process.argv.includes('--embedded') ? '?embedded=1' : ''}` });
  if (!(await waitFor(`document.querySelectorAll('[data-xray-system]').length > 0`))) throw new Error('the map never appeared (is the app running in development?)');
  await sleep(1500);

  const boxes = await evaluate(`[...document.querySelectorAll('[data-xray-system]')].map(b => ({ id: b.dataset.xraySystem, status: b.dataset.status }))`);
  if (boxes.length !== systems.length) fails.push(`${boxes.length} boxes for ${systems.length} systems`);
  const byId = new Map(boxes.map((b) => [b.id, b.status]));
  for (const s of systems) {
    if (!byId.has(s.id)) fails.push(`no box for ${s.id}`);
    else if (byId.get(s.id) !== s.status) fails.push(`${s.id}: box says ${byId.get(s.id)}, systems.json says ${s.status}`);
  }
  if (boxes.some((b) => !['green', 'yellow', 'gray', 'blue', 'purple'].includes(b.status))) fails.push('a box has no valid data-status');
  const map = await shot('xray-map.png');

  // Click the biggest app system and check its panel lists its paths.
  const target = [...systems].filter((s) => s.kind === 'app').sort((a, b) => b.evidence.lines - a.evidence.lines)[0];
  await evaluate(`document.querySelector('[data-xray-system="${target.id}"]').click()`);
  if (!(await waitFor(`!!document.querySelector('[data-xray-panel="${target.id}"]')`, 10000))) fails.push(`clicking ${target.id} opened no panel`);
  else {
    const listed = await evaluate(`[...document.querySelectorAll('[data-xray-panel="${target.id}"] [data-xray-paths] li')].map(li => li.textContent)`);
    const missing = target.paths.filter((p) => !listed.includes(p));
    if (missing.length) fails.push(`panel for ${target.id} is missing paths: ${missing.slice(0, 3).join(', ')}`);
  }
  await sleep(600); // let the panel finish sliding in
  const panel = await shot(`xray-panel-${target.id}.png`);

  if (fails.length) { for (const f of fails) console.error(`FAIL: ${f}`); process.exitCode = 1; }
  else console.log(`OK: ${boxes.length} boxes = ${systems.length} systems, each with data-status matching systems.json; clicking "${target.name}" opened a panel listing its ${target.paths.length} paths.`);
  console.log(`screenshots: ${map}\n             ${panel}`);
} catch (e) {
  console.error(`page-check: ${e.message}`); process.exitCode = 1;
} finally {
  try { ws?.close(); } catch { /* closed */ }
  proc.kill();
}
