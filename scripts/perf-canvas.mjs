#!/usr/bin/env node
/* Canvas speed benchmark (Muybridge SPEED, 2026-11-13) — repeatable numbers for docs/perf/canvas-speed.md.

   Opens <url>/muybridge in a NEW tab of the CDP test browser (the active project is whatever that origin last
   opened — build one first with <url>/dev/speed-test?size=1000 or ?size=78), switches to the canvas and prints:
     open-to-interactive ms (navigation start → canvas cards drawn and the main thread free: 1 s of frames < 50 ms,
     reported at the start of that second; 2026-11-13 open-speed — was 3 frames, which fired between long tasks),
     fps + p95 + worst frame while zooming (Axon's perf.js wheel pattern) at FIT-ALL and at 100 %,
     DOM elements, <video>, <img>, rendered cards, JS heap.
   Usage: node scripts/perf-canvas.mjs [--url http://localhost:3100] [--cdp 9400] [--runs 2] [--step-timeout 180000] [--settle 2500]
   A step the page doesn't answer within --step-timeout is reported as "timeout" (a frozen page is a result).
   Free test browser etiquette: write "in use: speed" to ~/StoryTown/boards/test-browser.txt first, FREE after. */
import WebSocket from 'ws';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg('url', 'http://localhost:3100');
const CDP = arg('cdp', '9400');
const RUNS = Number(arg('runs', '2'));
const SETTLE = Number(arg('settle', '2500'));   // ms after Fit / 100 % before probing (posters still decoding before that)

const tab = await (await fetch(`http://localhost:${CDP}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl, { perMessageDeflate: false });
let id = 0; const pend = new Map(); const waiters = [];
ws.on('message', m => {
    const d = JSON.parse(m);
    if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); }
    if (d.method) for (const w of waiters.splice(0)) (w.m === d.method ? w.r : (x => waiters.push(w)))(d);
});
await new Promise(r => ws.on('open', r));
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const STEP_MS = Number(arg('step-timeout', '180000'));
const log = (...a) => console.error(new Date().toTimeString().slice(0, 8), ...a);
/** One page step; a page frozen past STEP_MS is a RESULT ("timeout"), never a hang of the whole benchmark. */
const evalJs = async (expression) => {
    const r = await Promise.race([send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }),
        new Promise(res => setTimeout(() => res({ result: { result: { value: 'timeout' } } }), STEP_MS))]);
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'eval failed');
    return r.result?.result?.value;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const done = async (code = 0) => { ws.close(); await fetch(`http://localhost:${CDP}/json/close/${tab.id}`).catch(() => {}); process.exit(code); };

try {
    await send('Page.enable'); await send('Runtime.enable'); await send('Page.bringToFront');
    await send('Page.navigate', { url: `${BASE}/muybridge` });
    await new Promise(r => waiters.push({ m: 'Page.loadEventFired', r }));
    // FILM open → interactive (open-speed 2026-11-13): navigation → the timeline's clips drawn and the main thread free
    // (1 s of frames < 50 ms) — what the director sees first (Muybridge arrives on Preview + timeline).
    // Interactive = clips drawn AND 1 s of frames all < 50 ms; reported at the START of that quiet second.
    const film = await evalJs(`new Promise(res => { let since = null, last = performance.now(); const t0 = Date.now();
        const f = t => { const gap = t - last; last = t;
            const clips = document.querySelectorAll('[data-clip-id]').length;
            if (!(clips > 0 && gap < 50)) since = null; else if (since === null) since = t;
            if ((since !== null && t - since >= 1000) || Date.now() - t0 > 240000) res({ ms: Math.round(since ?? performance.now()), clipEls: clips,
                thumbs: document.querySelectorAll('[data-clip-id] img, [data-clip-id] canvas').length, dom: document.querySelectorAll('*').length });
            else requestAnimationFrame(f); };
        requestAnimationFrame(f); })`);
    log('film open-to-interactive', JSON.stringify(film));
    // Show the canvas (Muybridge arrives on Preview): the real Tab key, as the director presses it.
    const project = await evalJs(`new Promise(res => { const t0 = Date.now(); const tick = () => {
        const b = [...document.querySelectorAll('button')].find(x => /canvas/i.test((x.title || '') + (x.getAttribute('aria-label') || '')) && x.offsetParent);
        if (b || Date.now() - t0 > 30000) res(document.title); else setTimeout(tick, 100); }; tick(); })`);
    const tabAt = await evalJs('Math.round(performance.now())');
    for (const type of ['rawKeyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
    const openMs = await evalJs(`new Promise(res => { let since = null, last = performance.now(); const t0 = Date.now();
        const f = t => { const gap = t - last; last = t;
            const cards = document.querySelectorAll('.react-flow__node').length;
            if (!(cards > 0 && gap < 50)) since = null; else if (since === null) since = t;
            if ((since !== null && t - since >= 1000) || Date.now() - t0 > 240000) res(Math.round(since ?? performance.now())); else requestAnimationFrame(f); };
        requestAnimationFrame(f); })`);

    const counts = `(async () => { const q = s => document.querySelectorAll(s).length;
        return { dom: q('*'), cards: q('.react-flow__node'), light: q('[data-lite]'), cables: q('.react-flow__edge'), videos: q('video'), imgs: q('img'),
            zoom: Number((document.querySelector('.react-flow__viewport')?.style.transform.match(/scale\\(([\\d.]+)\\)/) || [])[1] || 0).toFixed(3) }; })()`;
    // Axon's probe (~/.hermes/.../perf.js): 60 ctrl-wheel ticks, 10 in / 10 out, frame gaps from rAF.
    const probe = `(async () => { const frames = []; let last = performance.now(), run = true;
        const loop = t => { frames.push(t - last); last = t; if (run) requestAnimationFrame(loop); }; requestAnimationFrame(loop);
        const pane = document.querySelector('.react-flow__pane'); const r = pane.getBoundingClientRect();
        for (let i = 0; i < 60; i++) { pane.dispatchEvent(new WheelEvent('wheel', { deltaY: i % 20 < 10 ? -60 : 60, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, ctrlKey: true, bubbles: true })); await new Promise(r => setTimeout(r, 16)); }
        await new Promise(r => setTimeout(r, 300)); run = false;
        const f = frames.slice(2).sort((a, b) => a - b); const avg = f.reduce((a, b) => a + b, 0) / f.length;
        return { fps: Math.round(1000 / avg), p95: Math.round(f[Math.floor(f.length * 0.95)]), worst: Math.round(f[f.length - 1]), slow: f.filter(x => x > 50).length, frames: f.length }; })()`;
    const heapMB = async () => { const h = await send('Runtime.getHeapUsage'); return Math.round((h.result?.usedSize ?? 0) / 1e6); };
    const fit = async () => { await evalJs(`window.dispatchEvent(new CustomEvent('muybridge:menu', { detail: 'fit' }))`); await sleep(SETTLE); };
    const to100 = async () => {
        await evalJs(`(async () => { const pane = document.querySelector('.react-flow__pane'); const r = pane.getBoundingClientRect();
            const z = () => Number((document.querySelector('.react-flow__viewport').style.transform.match(/scale\\(([\\d.]+)\\)/) || [])[1] || 1);
            for (let i = 0; i < 200 && Math.abs(z() - 1) > 0.04; i++) { pane.dispatchEvent(new WheelEvent('wheel', { deltaY: z() < 1 ? -20 : 20, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, ctrlKey: true, bubbles: true })); await new Promise(r => setTimeout(r, 30)); } })()`);
        await sleep(SETTLE);
    };

    log('open-to-interactive', openMs, '· Tab → canvas interactive', openMs - tabAt);
    // How busy is the main thread at rest (canvas shown, nobody touching it)? 10 s of long tasks.
    const busy = `new Promise(res => { let t = 0; const o = new PerformanceObserver(l => { for (const e of l.getEntries()) t += e.duration; });
        o.observe({ type: 'longtask' }); setTimeout(() => { o.disconnect(); res(Math.round(t / 100)); }, 10000); })`;
    const out = { url: BASE, project, film, openToInteractiveMs: openMs, tabToCanvasMs: openMs - tabAt, restBusyPct: await evalJs(busy), fitAll: [], at100: [] };
    log('rest busy %', out.restBusyPct);
    for (let run = 0; run < RUNS; run++) {
        await fit();
        const c = await evalJs(counts); const z = await evalJs(probe);
        out.fitAll.push({ ...(typeof c === 'object' ? c : { counts: c }), heapMB: await heapMB(), ...(typeof z === 'object' ? z : { zoom_probe: z }) });
        log('fit-all', JSON.stringify(out.fitAll.at(-1)));
        await to100();
        const c1 = await evalJs(counts); const z1 = await evalJs(probe);
        out.at100.push({ ...(typeof c1 === 'object' ? c1 : { counts: c1 }), heapMB: await heapMB(), ...(typeof z1 === 'object' ? z1 : { zoom_probe: z1 }) });
        log('100%', JSON.stringify(out.at100.at(-1)));
    }
    // TIMELINE scroll + zoom on the film (open-speed 2026-11-13; runs LAST so it never delays the canvas open): 60 scroll steps of 150 px, then 20 ctrl-wheel zoom
    // ticks in + 20 out over the clips; fps / p95 / worst frame from rAF gaps. The scroll box = the clips' own scroller.
    const timeline = await evalJs(`(async () => { const clip = document.querySelector('[data-clip-id]'); if (!clip) return 'no clips';
        let box = clip.parentElement; while (box && !(box.scrollWidth > box.clientWidth && getComputedStyle(box).overflowX !== 'visible')) box = box.parentElement;
        if (!box) return 'no scroller';
        const run = async (step) => { const frames = []; let last = performance.now(), on = true;
            const loop = t => { frames.push(t - last); last = t; if (on) requestAnimationFrame(loop); }; requestAnimationFrame(loop);
            await step(); await new Promise(r => setTimeout(r, 300)); on = false;
            const f = frames.slice(2).sort((a, b) => a - b); const avg = f.reduce((a, b) => a + b, 0) / f.length;
            return { fps: Math.round(1000 / avg), p95: Math.round(f[Math.floor(f.length * 0.95)]), worst: Math.round(f[f.length - 1]), frames: f.length }; };
        const scroll = await run(async () => { for (let i = 0; i < 60; i++) { box.scrollLeft += 150; await new Promise(r => setTimeout(r, 16)); } });
        const r = box.getBoundingClientRect();
        const zoom = await run(async () => { for (let i = 0; i < 40; i++) { box.dispatchEvent(new WheelEvent('wheel', { deltaY: i < 20 ? -60 : 60, clientX: r.x + r.width / 2, clientY: r.y + 20, ctrlKey: true, bubbles: true, cancelable: true })); await new Promise(r => setTimeout(r, 16)); } });
        return { scroll, zoom, clipEls: document.querySelectorAll('[data-clip-id]').length, totalClipsWidth: box.scrollWidth }; })()`);
    log('timeline', JSON.stringify(timeline));
    out.timeline = timeline;
    console.log(JSON.stringify(out, null, 1));
    await done(0);
} catch (e) {
    console.error('perf-canvas failed:', e instanceof Error ? e.message : e);
    await done(1);
}
