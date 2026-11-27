#!/usr/bin/env node
/* Film-open CPU profile (open-speed 2026-11-13). Opens <url>/muybridge in a NEW tab of the CDP test browser with the
   V8 sampling profiler on, waits until the timeline's clips are drawn and 1 s of frames are all < 50 ms (reported at that second's start),
   then prints the top functions by SELF time and by url (file). Build a film first: <url>/dev/speed-test?size=1000.
   --trace 1: a devtools timeline trace instead — main-thread time by event type (Layout, RecalcStyle, Paint, ParseHTML,
   FunctionCall, GC…) and the 15 longest Layout/RecalcStyle events with their element counts.
   Usage: node scripts/profile-open.mjs [--url http://localhost:3100] [--cdp 9400] [--top 40] [--canvas 1] [--out /tmp/open.cpuprofile] [--trace 1] */
import WebSocket from 'ws';
import { writeFileSync } from 'node:fs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg('url', 'http://localhost:3100');
const CDP = arg('cdp', '9400');
const TOP = Number(arg('top', '40'));
const CANVAS = arg('canvas', '0') === '1';

const tab = await (await fetch(`http://localhost:${CDP}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 1 << 30 });
let id = 0; const pend = new Map();
const traceEvents = []; let traceDone = null;
ws.on('message', m => { const d = JSON.parse(m); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); }
    if (d.method === 'Tracing.dataCollected') traceEvents.push(...d.params.value);
    if (d.method === 'Tracing.tracingComplete') traceDone?.(); });
const TRACE = arg('trace', '0') === '1';
await new Promise(r => ws.on('open', r));
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evalJs = async expression => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
/** Interactive = `sel` drawn AND 1 s of frames all < 50 ms; the answer is when that quiet second STARTED. */
const quiet = sel => `new Promise(res => { let since = null, last = performance.now(); const t0 = Date.now();
    const f = t => { const gap = t - last; last = t; const good = document.querySelector('${sel}') && gap < 50;
        if (!good) since = null; else if (since === null) since = t;
        if ((since !== null && t - since >= 1000) || Date.now() - t0 > 240000) res(Math.round(since ?? performance.now())); else requestAnimationFrame(f); }; requestAnimationFrame(f); })`;
try {
    await send('Page.enable'); await send('Runtime.enable'); await send('Page.bringToFront');
    if (TRACE) await send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline,v8', transferMode: 'ReportEvents' });
    else { await send('Profiler.enable'); await send('Profiler.setSamplingInterval', { interval: 500 }); await send('Profiler.start'); }
    await send('Page.navigate', { url: `${BASE}/muybridge` });
    await new Promise(r => setTimeout(r, 500));
    const filmMs = await evalJs(quiet('[data-clip-id]'));
    let canvasMs = null;
    if (CANVAS) {
        await evalJs(`new Promise(res => { const t0 = Date.now(); const tick = () => { const b = [...document.querySelectorAll('button')].find(x => /canvas/i.test((x.title || '') + (x.getAttribute('aria-label') || '')) && x.offsetParent); if (b || Date.now() - t0 > 30000) res(1); else setTimeout(tick, 100); }; tick(); })`);
        for (const type of ['rawKeyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
        canvasMs = await evalJs(quiet('.react-flow__node'));
    }
    if (TRACE) {
        const done = new Promise(r => { traceDone = r; }); await send('Tracing.end'); await done;
        const main = traceEvents.find(e => e.name === 'thread_name' && e.args?.name === 'CrRendererMain' && traceEvents.some(x => x.pid === e.pid && x.name === 'ParseHTML'));
        const evs = traceEvents.filter(e => e.ph === 'X' && main && e.pid === main.pid && e.tid === main.tid && e.dur);
        // self time per event name (children subtracted) on the main thread
        evs.sort((a, b) => a.ts - b.ts || b.dur - a.dur);
        const self = new Map(); const stack = [];
        for (const e of evs) {
            while (stack.length && stack.at(-1).ts + stack.at(-1).dur <= e.ts) stack.pop();
            if (stack.length) { const p = stack.at(-1); self.set(p.name, (self.get(p.name) ?? 0) - e.dur); }
            self.set(e.name, (self.get(e.name) ?? 0) + e.dur); stack.push(e);
        }
        const top = [...self].sort((a, b) => b[1] - a[1]).slice(0, TOP).map(([k, us]) => `${String(Math.round(us / 1000)).padStart(7)} ms  ${k}`).join('\n');
        const long = evs.filter(e => e.name === 'Layout' || e.name === 'UpdateLayoutTree').sort((a, b) => b.dur - a.dur).slice(0, 15)
            .map(e => `${String(Math.round(e.dur / 1000)).padStart(6)} ms ${e.name} @${Math.round((e.ts - evs[0].ts) / 1000)} ms ${JSON.stringify(e.args?.beginData ?? e.args?.elementCount ?? '').slice(0, 120)}`).join('\n');
        console.log(`film open→interactive ${filmMs} ms${CANVAS ? ` · canvas ${canvasMs} ms` : ''}\n--- main thread self time by event ---\n${top}\n--- longest style/layout ---\n${long}`);
        process.exitCode = 0;
    } else {
    const { result: { profile } } = await send('Profiler.stop');
    if (arg('out')) writeFileSync(arg('out'), JSON.stringify(profile));
    const dt = new Map(); // node id → self µs
    for (let i = 0; i < profile.samples.length; i++) dt.set(profile.samples[i], (dt.get(profile.samples[i]) ?? 0) + (profile.timeDeltas[i] ?? 0));
    const byFn = new Map(), byUrl = new Map(); let total = 0;
    for (const n of profile.nodes) {
        const us = dt.get(n.id) ?? 0; if (!us) continue; total += us;
        const f = n.callFrame; const file = (f.url || '(native)').replace(/^.*\/_next\//, '').replace(/\?.*$/, '');
        const k = `${f.functionName || '(anon)'}  ${file}:${f.lineNumber + 1}`;
        byFn.set(k, (byFn.get(k) ?? 0) + us); byUrl.set(file, (byUrl.get(file) ?? 0) + us);
    }
    const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, us]) => `${String(Math.round(us / 1000)).padStart(7)} ms  ${k}`).join('\n');
    console.log(`film open→interactive ${filmMs} ms${CANVAS ? ` · canvas ${canvasMs} ms` : ''} · sampled ${Math.round(total / 1000)} ms\n--- by function (self) ---\n${top(byFn, TOP)}\n--- by file ---\n${top(byUrl, 20)}`);
    }
} finally { ws.close(); await fetch(`http://localhost:${CDP}/json/close/${tab.id}`).catch(() => {}); }
