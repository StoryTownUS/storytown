#!/usr/bin/env node
// X-Ray job 2: "what actually ran" recorder.
//
// Records which StoryTown source files (and lines) execute while you use the app, in BOTH places code runs:
//   - the browser  (Chrome, over the DevTools protocol, port 9222)
//   - the server   (the `next dev` Node process, started with --inspect, port 9229)
// It uses V8's own precise coverage (Profiler.startPreciseCoverage / takePreciseCoverage) and maps the
// bundled code back to `src/` files through the dev server's source maps. No packages are installed:
// it needs only Node >= 22 (built-in fetch + WebSocket).
//
// Usage (app running with `npm run dev -- --inspect`):
//   node xray/tools/coverage.mjs --name owner-1                  # launches its own Chrome, records until Enter
//   node xray/tools/coverage.mjs --name smoke --duration 30      # stops by itself after 30 s
//   node xray/tools/coverage.mjs --attach                        # use a Chrome you started with --remote-debugging-port=9222
//   node xray/tools/coverage.mjs --no-server                     # browser only
// Options: --app <url> (default http://localhost:3000)  --open <paths> (page(s) to open, comma-separated, default /)
//          --browser-port 9222  --server-port 9229  --chrome <path>  --profile <dir>  --headless
//
// Writes xray/coverage/<timestamp>-<name>/files.json (committed: per-file hit/total lines) and
// .../html/ (readable report, git-ignored). Records only file paths and line numbers: never page
// content, requests, prompts or keys.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// ---------- options ----------
function parseArgs(argv) {
  const o = {
    name: 'session', app: 'http://localhost:3000', open: '/', browserPort: 9222, serverPort: 9229,
    attach: false, server: true, duration: 0, chrome: '', profile: '', headless: false, out: '',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], next = () => argv[++i];
    if (a === '--name') o.name = next();
    else if (a === '--app') o.app = next().replace(/\/$/, '');
    else if (a === '--open') o.open = next();
    else if (a === '--browser-port') o.browserPort = Number(next());
    else if (a === '--server-port') o.serverPort = Number(next());
    else if (a === '--attach') o.attach = true;
    else if (a === '--no-server') o.server = false;
    else if (a === '--duration') o.duration = Number(next());
    else if (a === '--chrome') o.chrome = next();
    else if (a === '--profile') o.profile = next();
    else if (a === '--headless') o.headless = true;
    else if (a === '--out') o.out = next();
    else if (a === '--help' || a === '-h') { console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\nimport ')[0]); process.exit(0); }
    else throw new Error(`unknown option ${a}`);
  }
  o.name = o.name.replace(/[^\w.-]+/g, '-');
  return o;
}

// ---------- tiny CDP client (flattened sessions) ----------
class CDP {
  constructor(wsUrl, label) { this.wsUrl = wsUrl; this.label = label; this.id = 0; this.pending = new Map(); this.handlers = []; }
  async open() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = () => rej(new Error(`${this.label}: cannot connect to ${this.wsUrl}`)); });
    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8'));
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej, method } = this.pending.get(msg.id); this.pending.delete(msg.id);
        msg.error ? rej(new Error(`${this.label} ${method}: ${msg.error.message}`)) : res(msg.result);
      } else if (msg.method) for (const h of this.handlers) h(msg);
    };
    this.ws.onclose = () => { for (const { rej, method } of this.pending.values()) rej(new Error(`${this.label} ${method}: connection closed`)); this.pending.clear(); this.closed = true; };
    return this;
  }
  send(method, params = {}, sessionId) {
    if (this.closed) return Promise.reject(new Error(`${this.label}: connection closed`));
    const id = ++this.id;
    return new Promise((res, rej) => { this.pending.set(id, { res, rej, method }); this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
  }
  on(h) { this.handlers.push(h); }
  close() { try { this.ws.close(); } catch { /* already closed */ } }
}

async function getJSON(url, tries = 1) {
  for (let i = 0; ; i++) {
    try { const r = await fetch(url); if (!r.ok) throw new Error(`HTTP ${r.status}`); return await r.json(); }
    catch (e) { if (i + 1 >= tries) throw new Error(`${url}: ${e.message}`); await sleep(500); }
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- source maps ----------
const B64 = Object.fromEntries([...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].map((c, i) => [c, i]));
function decodeMappings(mappings) {
  // -> array per generated line of [genCol, sourceIdx, origLine] (origLine 0-based)
  const lines = []; let src = 0, oLine = 0, oCol = 0, name = 0;
  for (const lineStr of mappings.split(';')) {
    const segs = []; let gCol = 0;
    if (lineStr) for (const seg of lineStr.split(',')) {
      if (!seg) continue;
      const v = []; let shift = 0, val = 0;
      for (const ch of seg) {
        const d = B64[ch]; if (d === undefined) break;
        val += (d & 31) << shift;
        if (d & 32) shift += 5; else { v.push(val & 1 ? -(val >>> 1) : val >>> 1); val = 0; shift = 0; }
      }
      gCol += v[0];
      if (v.length >= 4) { src += v[1]; oLine += v[2]; oCol += v[3]; if (v.length >= 5) name += v[4]; segs.push([gCol, src, oLine]); }
    }
    lines.push(segs);
  }
  return lines;
}
// Flatten a (possibly sectioned) map into a list of [genLine, genCol, sourcePath, origLine].
function flattenMap(map, lineOff = 0, colOff = 0, out = []) {
  if (map.sections) {
    for (const s of map.sections) if (s.map) flattenMap(s.map, lineOff + s.offset.line, (s.offset.line === 0 ? colOff : 0) + s.offset.column, out);
    return out;
  }
  if (!map.mappings) return out;
  const sources = (map.sources || []).map((s) => (map.sourceRoot ? map.sourceRoot.replace(/\/?$/, '/') : '') + s);
  decodeMappings(map.mappings).forEach((segs, li) => {
    for (const [gCol, si, oLine] of segs) out.push([lineOff + li, (li === 0 ? colOff : 0) + gCol, sources[si], oLine]);
  });
  return out;
}

// Map a source-map source name to a repo path like "src/app/layout.tsx", or null if it is not our code.
function toRepoPath(source) {
  if (!source) return null;
  let s = source;
  try { s = decodeURIComponent(s); } catch { /* keep raw */ }
  s = s.replace(/\?.*$/, '').replace(/\\/g, '/');
  if (s.includes('/node_modules/') || s.includes('[externals]')) return null;
  const rootFwd = ROOT.split(sep).join('/');
  const i = s.indexOf(rootFwd + '/');
  if (i >= 0) s = s.slice(i + rootFwd.length + 1);
  else {
    const p = s.indexOf('[project]/');
    if (p >= 0) s = s.slice(p + '[project]/'.length);
    else s = s.replace(/^[a-z-]+:\/\/\/?(_N_E\/)?/i, '').replace(/^\.\//, '');
  }
  s = s.replace(/^\/+/, '');
  // Real source files only. The bundler also emits synthetic modules named after a file, e.g.
  // "src/app/page.tsx/__nextjs-internal-proxy.mjs { … }" or "src/app/icon.png.mjs (structured image object)".
  if (!/^src\/[^\s{}()]*\.(tsx?|jsx?|mjs|cjs)$/.test(s) || /\.(tsx?|jsx?|mjs|cjs)\//.test(s) || /\.(png|ico|jpe?g|svg|webp|gif)\.mjs$/.test(s)) return null;
  return s;
}

async function loadSourceMap(scriptUrl, sourceMapURL) {
  if (!sourceMapURL) return null;
  try {
    if (sourceMapURL.startsWith('data:')) {
      const comma = sourceMapURL.indexOf(',');
      const meta = sourceMapURL.slice(5, comma), data = sourceMapURL.slice(comma + 1);
      return JSON.parse(meta.includes('base64') ? Buffer.from(data, 'base64').toString('utf8') : decodeURIComponent(data));
    }
    const abs = new URL(sourceMapURL, scriptUrl || undefined).href;
    if (abs.startsWith('file:')) return JSON.parse(readFileSync(fileURLToPath(abs), 'utf8'));
    const r = await fetch(abs); if (!r.ok) return null; return await r.json();
  } catch { return null; }
}

// ---------- coverage accumulation ----------
// Per script: its source text (for line offsets), a covered-bitmap (OR across every take), and its map.
class Side {
  constructor(label) { this.label = label; this.scripts = new Map(); /* key -> {url, source, lineStarts, covered, mapUrl, sessionId, scriptId} */ }
  key(sessionId, scriptId) { return `${sessionId || '-'}:${scriptId}`; }
}

function lineStartsOf(text) { const a = [0]; for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) a.push(i + 1); return a; }

// Paint V8 block coverage into a bitmap: later (inner) ranges override outer ones within a function.
function paint(script, functions) {
  const n = script.source.length;
  const cur = new Uint8Array(n);
  const fns = [...functions].sort((a, b) => a.ranges[0].startOffset - b.ranges[0].startOffset || (b.ranges[0].endOffset - b.ranges[0].startOffset) - (a.ranges[0].endOffset - a.ranges[0].startOffset));
  for (const fn of fns) for (const r of fn.ranges) cur.fill(r.count > 0 ? 1 : 0, Math.max(0, r.startOffset), Math.min(n, r.endOffset));
  if (!script.covered) script.covered = cur; else for (let i = 0; i < n; i++) script.covered[i] |= cur[i];
}

// ---------- browser side ----------
async function startBrowser(o, side) {
  let chromeProc = null;
  if (!o.attach) {
    const chrome = o.chrome || findChrome();
    if (!chrome) throw new Error('Chrome not found. Pass --chrome <path>, or start Chrome yourself with --remote-debugging-port=9222 and use --attach.');
    const profile = o.profile || join(tmpdir(), 'storytown-xray-chrome');
    mkdirSync(profile, { recursive: true });
    const args = [`--remote-debugging-port=${o.browserPort}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', 'about:blank'];
    if (o.headless) args.unshift('--headless=new', '--no-sandbox', '--disable-gpu');
    chromeProc = spawn(chrome, args, { stdio: 'ignore', detached: false });
  }
  const ver = await getJSON(`http://127.0.0.1:${o.browserPort}/json/version`, o.attach ? 1 : 40);
  const cdp = await new CDP(ver.webSocketDebuggerUrl, 'browser').open();
  const sessions = new Set();
  const pending = [];

  cdp.on(async (msg) => {
    const { method, params, sessionId } = msg;
    if (method === 'Target.attachedToTarget') {
      const sid = params.sessionId, t = params.targetInfo;
      if (!['page', 'worker', 'service_worker', 'shared_worker', 'iframe'].includes(t.type)) { cdp.send('Runtime.runIfWaitingForDebugger', {}, sid).catch(() => {}); return; }
      sessions.add(sid);
      const p = (async () => {
        await cdp.send('Profiler.enable', {}, sid);
        await cdp.send('Profiler.startPreciseCoverage', { callCount: true, detailed: true }, sid);
        await cdp.send('Debugger.enable', { maxScriptsCacheSize: 1e9 }, sid);
        if (t.type === 'page' || t.type === 'iframe') await cdp.send('Page.enable', {}, sid).catch(() => {});
        await cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, sid).catch(() => {});
        await cdp.send('Runtime.runIfWaitingForDebugger', {}, sid).catch(() => {});
      })().catch((e) => console.warn(`  (skipped a ${t.type}: ${e.message})`));
      pending.push(p);
    } else if (method === 'Target.detachedFromTarget') {
      sessions.delete(params.sessionId);
    } else if (method === 'Debugger.scriptParsed' && sessionId) {
      const url = params.url || '';
      if (!url.startsWith(o.app) || !params.sourceMapURL) return;
      side.scripts.set(side.key(sessionId, params.scriptId), { url, sourceMapURL: params.sourceMapURL, sessionId, scriptId: params.scriptId });
    } else if (method === 'Page.frameRequestedNavigation' || method === 'Page.frameStartedNavigating') {
      // A full page load throws away the old page's coverage: grab it first.
      if (sessionId) await takeBrowser(cdp, side, [sessionId]).catch(() => {});
    }
  });

  await cdp.send('Target.setDiscoverTargets', { discover: true });
  await cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
  // Attach to the pages that already exist.
  const { targetInfos } = await cdp.send('Target.getTargets');
  for (const t of targetInfos) if (t.type === 'page' && !t.attached) await cdp.send('Target.attachToTarget', { targetId: t.targetId, flatten: true }).catch(() => {});
  await sleep(300); await Promise.all(pending);
  for (const sid of sessions) await cdp.send('Page.enable', {}, sid).catch(() => {});

  return {
    cdp, chromeProc, sessions,
    async open(url) {
      const { targetInfos: ts } = await cdp.send('Target.getTargets');
      const page = ts.find((t) => t.type === 'page');
      if (page) await cdp.send('Target.activateTarget', { targetId: page.targetId }).catch(() => {});
      const sid = [...sessions][0];
      if (sid) await cdp.send('Page.navigate', { url }, sid); else await cdp.send('Target.createTarget', { url });
    },
  };
}

async function takeBrowser(cdp, side, sessionIds) {
  for (const sid of sessionIds) {
    let res; try { res = await cdp.send('Profiler.takePreciseCoverage', {}, sid); } catch { continue; }
    for (const s of res.result) {
      const sc = side.scripts.get(side.key(sid, s.scriptId)); if (!sc) continue;
      if (!sc.source) {
        try { sc.source = (await cdp.send('Debugger.getScriptSource', { scriptId: s.scriptId }, sid)).scriptSource; }
        catch { side.scripts.delete(side.key(sid, s.scriptId)); continue; }
      }
      paint(sc, s.functions);
    }
  }
}

function findChrome() {
  const c = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ];
  return c.find((p) => existsSync(p)) || '';
}

// ---------- server side (next dev --inspect) ----------
async function startServer(o, side) {
  let list;
  try { list = await getJSON(`http://127.0.0.1:${o.serverPort}/json/list`); }
  catch { throw new Error(`No Node inspector on port ${o.serverPort}. Start the app with:  npm run dev -- --inspect   (or pass --no-server)`); }
  const targets = list.filter((t) => t.type === 'node');
  if (!targets.length) throw new Error(`Node inspector on ${o.serverPort} lists no node targets`);
  const conns = [];
  for (const t of targets) {
    const cdp = await new CDP(t.webSocketDebuggerUrl, 'server').open();
    cdp.on((msg) => {
      if (msg.method !== 'Debugger.scriptParsed') return;
      const p = msg.params;
      // Only real compiled files. React also evals fake copies ("about://React/Server/file://…?N") to
      // rebuild stack traces; they share the real source map and would paint lines that never ran.
      if (!p.sourceMapURL || !p.url.startsWith('file:') || p.url.includes('/node_modules/') || !p.url.includes('/.next/')) return;
      side.scripts.set(side.key(t.id, p.scriptId), { url: p.url, sourceMapURL: p.sourceMapURL, sessionId: t.id, scriptId: p.scriptId, cdp });
    });
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
    await cdp.send('Profiler.takePreciseCoverage'); // reset: only count what runs from now on
    await cdp.send('Debugger.enable', { maxScriptsCacheSize: 1e9 });
    conns.push({ cdp, id: t.id });
  }
  return conns;
}

async function takeServer(conns, side) {
  for (const { cdp, id } of conns) {
    let res; try { res = await cdp.send('Profiler.takePreciseCoverage'); } catch { continue; }
    for (const s of res.result) {
      const sc = side.scripts.get(side.key(id, s.scriptId)); if (!sc) continue;
      if (!s.functions.some((f) => f.ranges.some((r) => r.count > 0)) && !sc.covered) continue; // never ran: skip the source fetch
      if (!sc.source) {
        try { sc.source = (await cdp.send('Debugger.getScriptSource', { scriptId: s.scriptId })).scriptSource; }
        catch { side.scripts.delete(side.key(id, s.scriptId)); continue; }
      }
      paint(sc, s.functions);
    }
  }
}

async function stopServer(conns) {
  for (const { cdp } of conns) {
    await cdp.send('Profiler.stopPreciseCoverage').catch(() => {});
    await cdp.send('Debugger.disable').catch(() => {});
    await cdp.send('Profiler.disable').catch(() => {});
    cdp.close();
  }
}

// ---------- map coverage to src files ----------
// files: path -> { lines: Map<origLine, hit(bool)>, sides:Set }
async function mapToSources(side, files) {
  const mapCache = new Map();
  for (const sc of side.scripts.values()) {
    if (!sc.covered || !sc.source) continue;
    const mapKey = new URL(sc.sourceMapURL, sc.url.startsWith('file:') || sc.url.startsWith('http') ? sc.url : undefined).href;
    let flat = mapCache.get(mapKey);
    if (flat === undefined) {
      const map = await loadSourceMap(sc.url, sc.sourceMapURL);
      flat = map ? flattenMap(map).map(([gl, gc, src, ol]) => [gl, gc, toRepoPath(src), ol]).filter((m) => m[2]) : null;
      mapCache.set(mapKey, flat);
    }
    if (!flat) continue;
    sc.lineStarts ??= lineStartsOf(sc.source);
    for (const [gl, gc, path, ol] of flat) {
      const off = (sc.lineStarts[gl] ?? Infinity) + gc;
      if (off >= sc.covered.length) continue;
      let f = files.get(path); if (!f) files.set(path, (f = { lines: new Map(), sides: new Set() }));
      const hit = sc.covered[off] === 1;
      if (hit) f.sides.add(side.label);
      if (hit || !f.lines.has(ol)) f.lines.set(ol, (f.lines.get(ol) || false) || hit);
    }
  }
}

function toRanges(nums) {
  const s = [...nums].sort((a, b) => a - b), out = [];
  for (const n of s) { const last = out[out.length - 1]; if (last && n === last[1] + 1) last[1] = n; else out.push([n, n]); }
  return out.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`));
}

function listSrcFiles(dir = join(ROOT, 'src'), out = []) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e), st = statSync(p);
    if (st.isDirectory()) listSrcFiles(p, out);
    else if (/\.(tsx?|jsx?|mjs|cjs)$/.test(e) && !e.endsWith('.d.ts')) out.push(relative(ROOT, p).split(sep).join('/'));
  }
  return out;
}

// ---------- report ----------
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }

function writeHtml(dir, report, files) {
  const html = join(dir, 'html'), fdir = join(html, 'files');
  mkdirSync(fdir, { recursive: true });
  const css = `body{font:14px/1.45 -apple-system,system-ui,sans-serif;margin:24px;color:#1d1d1f;background:#fff}
h1{font-size:20px;margin:0 0 4px}.muted{color:#6e6e73}table{border-collapse:collapse;width:100%;margin-top:16px}
th,td{text-align:left;padding:4px 8px;border-bottom:1px solid #eee;vertical-align:middle}th{position:sticky;top:0;background:#fafafa;cursor:pointer}
td.n{text-align:right;font-variant-numeric:tabular-nums}.bar{width:120px;height:8px;background:#eee;border-radius:4px;overflow:hidden}
.bar i{display:block;height:100%;background:#2e9e4f}a{color:#0a58ca;text-decoration:none}a:hover{text-decoration:underline}
.tag{font-size:11px;padding:1px 6px;border-radius:8px;background:#eef;margin-right:4px}.cards{display:flex;gap:12px;flex-wrap:wrap;margin:16px 0}
.card{border:1px solid #e5e5ea;border-radius:10px;padding:10px 14px}.card b{font-size:20px;display:block}
pre{font:12px/1.5 ui-monospace,Menlo,monospace;margin:0}.l{display:block;padding:0 8px;white-space:pre}.h{background:#e6f6ea}.m{background:#fdecea}
.ln{display:inline-block;width:48px;color:#999;text-align:right;margin-right:12px;user-select:none}input{padding:6px 8px;width:320px;margin-top:12px}`;
  const loaded = report.files.filter((f) => f.loaded);
  const rows = loaded.map((f) => `<tr data-p="${esc(f.path)}"><td><a href="files/${encodeURIComponent(f.path)}.html">${esc(f.path)}</a></td><td>${f.sides.map((s) => `<span class="tag">${s}</span>`).join('')}</td>
<td class="n">${f.hit}</td><td class="n">${f.total}</td><td class="n">${f.pct}%</td><td><div class="bar"><i style="width:${f.pct}%"></i></div></td></tr>`).join('\n');
  const s = report.summary;
  writeFileSync(join(html, 'index.html'), `<!doctype html><meta charset="utf-8"><title>X-Ray coverage: ${esc(report.session)}</title><style>${css}</style>
<h1>What ran: ${esc(report.session)}</h1><div class="muted">${esc(report.startedAt)} → ${esc(report.endedAt)} · app ${esc(report.app)} · recorded: ${report.sidesRecorded.join(' + ')}</div>
<div class="cards"><div class="card"><b>${s.filesHit}</b>src files ran</div><div class="card"><b>${s.filesLoaded}</b>src files loaded</div>
<div class="card"><b>${s.srcFiles}</b>src files in the repo</div><div class="card"><b>${s.linesHit.toLocaleString()}</b>lines ran (of ${s.linesTotal.toLocaleString()} loaded)</div></div>
<p class="muted">"Loaded" = the file was part of code the app downloaded or compiled during the session. "Ran" = at least one of its lines executed.
Files not listed did not load at all in this session; that is evidence for this session only, not proof they are unused.</p>
<input id="q" placeholder="Filter files…" oninput="for(const r of document.querySelectorAll('tbody tr'))r.style.display=r.dataset.p.includes(this.value)?'':'none'">
<table><thead><tr><th>File</th><th>Where</th><th>Lines ran</th><th>Lines</th><th>%</th><th></th></tr></thead><tbody>${rows}</tbody></table>
<script>document.querySelectorAll('th').forEach((th,i)=>th.onclick=()=>{const tb=document.querySelector('tbody');const rs=[...tb.rows];const num=i>1;const d=th.dataset.d=th.dataset.d==='a'?'d':'a';
rs.sort((a,b)=>{const x=a.cells[i].innerText,y=b.cells[i].innerText;const c=num?parseFloat(x)-parseFloat(y):x.localeCompare(y);return d==='a'?c:-c});rs.forEach(r=>tb.appendChild(r))})</script>`);
  for (const f of loaded) {
    const info = files.get(f.path);
    let text = ''; try { text = readFileSync(join(ROOT, f.path), 'utf8'); } catch { continue; }
    const body = text.split('\n').map((ln, i) => {
      const st = info.lines.has(i) ? (info.lines.get(i) ? 'h' : 'm') : '';
      return `<span class="l ${st}"><span class="ln">${i + 1}</span>${esc(ln)}</span>`;
    }).join('');
    const p = join(fdir, `${encodeURIComponent(f.path)}.html`);
    writeFileSync(p, `<!doctype html><meta charset="utf-8"><title>${esc(f.path)}</title><style>${css}</style><a href="../index.html">← all files</a>
<h1>${esc(f.path)}</h1><div class="muted">${f.hit} of ${f.total} mapped lines ran (${f.pct}%) · ${f.sides.join(' + ')} · <span class="h">&nbsp;ran&nbsp;</span> <span class="m">&nbsp;did not run&nbsp;</span> · unmarked = no executable code mapped</div><pre>${body}</pre>`);
  }
}

// ---------- main ----------
async function main() {
  const o = parseArgs(process.argv.slice(2));
  const startedAt = new Date();
  const stamp = startedAt.toISOString().replace(/[:]/g, '').replace(/\..*/, '').replace('T', '-');
  const dir = o.out || join(ROOT, 'xray', 'coverage', `${stamp}-${o.name}`);

  const browserSide = new Side('browser'), serverSide = new Side('server');
  let server = null;
  if (o.server) { server = await startServer(o, serverSide); console.log(`● server: recording (${server.length} Node process${server.length > 1 ? 'es' : ''} on :${o.serverPort})`); }
  const browser = await startBrowser(o, browserSide);
  console.log(`● browser: recording (Chrome on :${o.browserPort}${o.attach ? ', attached' : ''})`);
  // --open "/,/develop" opens each page in turn, sharing the --duration between them.
  const pages = o.open.split(',').map((p) => p.trim()).filter(Boolean);
  if (!o.attach || o.open !== '/') await browser.open(o.app + pages[0]);

  const poll = setInterval(() => { takeBrowser(browser.cdp, browserSide, [...browser.sessions]).catch(() => {}); }, 3000);
  if (o.duration > 0) {
    console.log(`Recording for ${o.duration} s…`);
    const each = (o.duration * 1000) / pages.length;
    for (let i = 0; i < pages.length; i++) {
      if (i > 0) { console.log(`  opening ${pages[i]}`); await browser.open(o.app + pages[i]); }
      await sleep(each);
    }
  }
  else {
    console.log('Use the app now. Press Enter here to stop recording.');
    const rl = createInterface({ input: process.stdin });
    await new Promise((r) => rl.once('line', r)); rl.close();
  }
  clearInterval(poll);
  console.log('Stopping, collecting coverage…');
  await takeBrowser(browser.cdp, browserSide, [...browser.sessions]);
  if (server) { await takeServer(server, serverSide); await stopServer(server); }
  browser.cdp.close();
  if (browser.chromeProc) browser.chromeProc.kill();

  const files = new Map();
  await mapToSources(browserSide, files);
  await mapToSources(serverSide, files);

  const all = listSrcFiles();
  const entries = all.map((path) => {
    const f = files.get(path);
    if (!f) return { path, loaded: false, hit: 0, total: 0, pct: 0, sides: [] };
    const hitLines = [...f.lines].filter(([, h]) => h).map(([l]) => l + 1);
    const total = f.lines.size, hit = hitLines.length;
    return { path, loaded: true, hit, total, pct: total ? Math.round((hit / total) * 1000) / 10 : 0, sides: [...f.sides].sort(), hitLines: toRanges(hitLines) };
  });
  // Files that mapped but are not in src/ any more (renamed during the session) are still reported.
  for (const [path] of files) if (!all.includes(path)) entries.push({ path, loaded: true, missingOnDisk: true, hit: 0, total: 0, pct: 0, sides: [] });
  entries.sort((a, b) => a.path.localeCompare(b.path));

  const loaded = entries.filter((e) => e.loaded), ran = loaded.filter((e) => e.hit > 0);
  const report = {
    tool: 'xray/tools/coverage.mjs', session: o.name, app: o.app, startedAt: startedAt.toISOString(), endedAt: new Date().toISOString(),
    sidesRecorded: [o.server ? 'server' : null, 'browser'].filter(Boolean),
    summary: {
      srcFiles: all.length, filesLoaded: loaded.length, filesHit: ran.length,
      linesTotal: loaded.reduce((s, e) => s + e.total, 0), linesHit: loaded.reduce((s, e) => s + e.hit, 0),
      scriptsSeen: { browser: browserSide.scripts.size, server: serverSide.scripts.size },
    },
    note: 'hit/total = source lines with executable code mapped from the bundles; hitLines are 1-based. loaded:false = the file was not part of any code loaded during this session (evidence for this session only).',
    files: entries,
  };
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'files.json'), JSON.stringify(report, null, 1) + '\n');
  writeHtml(dir, report, files);
  const rel = relative(ROOT, dir);
  console.log(`\n${ran.length} src files ran (${loaded.length} loaded, ${all.length} in src/).`);
  console.log(`  ${rel}/files.json\n  ${rel}/html/index.html`);
  process.exit(0);
}

main().catch((e) => { console.error(`coverage: ${e.message}`); process.exit(1); });
