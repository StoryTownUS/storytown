#!/usr/bin/env node
/* Canvas crash repro (2026-11-13, "Maximum update depth exceeded" on /muybridge). Builds a test film on <url>, opens the
   canvas in a NEW tab of the CDP test browser, then: Fit, cross the light-card zoom (0.4) both ways many times, Arrange,
   hover + click cards, pan. Prints every console error / uncaught exception; exit 1 if any (ResizeObserver notices excepted).
   Usage: node scripts/repro-canvas-loop.mjs [--url http://localhost:3100] [--cdp 9400] [--size 78|1000] [--build 0|1] */
import WebSocket from 'ws';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg('url', 'http://localhost:3100');
const CDP = arg('cdp', '9400');
const SIZE = arg('size', '78');
const BUILD = arg('build', '1') === '1';

const tab = await (await fetch(`http://localhost:${CDP}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 1 << 30 });
let id = 0; const pend = new Map(); const errors = []; let loaded = null;
const log = (...a) => console.error(new Date().toTimeString().slice(0, 8), ...a);
ws.on('message', m => {
    const d = JSON.parse(m);
    if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); }
    if (d.method === 'Page.loadEventFired') loaded?.();
    if (d.method === 'Runtime.exceptionThrown') {
        const x = d.params.exceptionDetails; errors.push(`UNCAUGHT ${x.exception?.description?.split('\n').slice(0, Number(process.env.STACK ?? 6)).join(' | ') ?? x.text}`);
        log(errors.at(-1));
    }
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') {
        const t = d.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, Number(process.env.MSG ?? 400));
        if (!/ResizeObserver loop/.test(t)) { errors.push(`console.error ${t}`); log(errors.at(-1)); }
    }
});
await new Promise(r => ws.on('open', r));
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'eval failed');
    return r.result?.result?.value;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const nav = async url => { const p = new Promise(r => { loaded = r; }); await send('Page.navigate', { url }); await p; };
const done = async code => { ws.close(); await fetch(`http://localhost:${CDP}/json/close/${tab.id}`).catch(() => {}); process.exit(code); };

const openCanvas = async () => {
    await evalJs(`new Promise(res => { const t0 = Date.now(); const tick = () => {
        const b = [...document.querySelectorAll('button')].find(x => /canvas/i.test((x.title || '') + (x.getAttribute('aria-label') || '')) && x.offsetParent);
        if (b || Date.now() - t0 > 60000) res(1); else setTimeout(tick, 200); }; tick(); })`);
    for (const type of ['rawKeyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
    await evalJs(`new Promise(res => { const t0 = Date.now(); const tick = () => document.querySelector('.react-flow__node') || Date.now() - t0 > 120000 ? res(1) : setTimeout(tick, 200); tick(); })`);
};
try {
    await send('Page.enable'); await send('Runtime.enable'); await send('Page.bringToFront');
    if (BUILD) {
        await nav(`${BASE}/dev/speed-test?size=${SIZE}`);
        log('building film', SIZE);
        await new Promise(r => { loaded = r; });           // the builder navigates to /muybridge when done
    } else await nav(`${BASE}/muybridge`);
    for (let k = 1; k < Number(arg('opens', '1')); k++) {      // --opens N: open the canvas N times (the crash came at open)
        await openCanvas(); await sleep(6000); log(`open ${k}: ${errors.length} error(s)`); await nav(`${BASE}/muybridge`);
    }
    if (arg('only-open', '0') === '1') { console.log(JSON.stringify({ size: SIZE, errors }, null, 1)); await done(errors.length ? 1 : 0); }
    log('on', await evalJs('location.pathname'));
    await openCanvas();
    log('canvas up');
    const zoom = `Number((document.querySelector('.react-flow__viewport')?.style.transform.match(/scale\\(([\\d.]+)\\)/) || [])[1] || 0)`;
    const menu = c => evalJs(`window.dispatchEvent(new CustomEvent('muybridge:menu', { detail: '${c}' }))`);
    const wheelTo = target => evalJs(`(async () => { const pane = document.querySelector('.react-flow__pane'); const r = pane.getBoundingClientRect();
        const z = () => ${zoom};
        for (let i = 0; i < 120 && Math.abs(z() - ${target}) > 0.03; i++) { pane.dispatchEvent(new WheelEvent('wheel', { deltaY: z() < ${target} ? -40 : 40, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, ctrlKey: true, bubbles: true })); await new Promise(r => setTimeout(r, 16)); }
        return z(); })()`);
    const mouse = async (type, x, y) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
    const hoverCards = async n => {
        const pts = await evalJs(`[...document.querySelectorAll('.react-flow__node')].slice(0, ${n}).map(e => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }).filter(([x, y]) => x > 0 && y > 0 && x < innerWidth && y < innerHeight)`);
        for (const [x, y] of pts) { await mouse('mouseMoved', x, y); await sleep(40); }
        if (pts[0]) { await mouse('mousePressed', ...pts[0]); await mouse('mouseReleased', ...pts[0]); }
        return pts.length;
    };
    menu('fit'); await sleep(2500); log('fit zoom', await evalJs(zoom));
    for (let i = 0; i < 6; i++) {
        log('in →', await wheelTo(0.6)); await sleep(600); log('hovered', await hoverCards(8));
        log('out →', await wheelTo(0.25)); await sleep(600); await hoverCards(8);
        // hover right AT the threshold — the light/full boundary
        log('edge →', await wheelTo(0.41)); await sleep(300); log('edge →', await wheelTo(0.39)); await sleep(300);
    }
    menu('arrange'); await sleep(4000); log('arranged, zoom', await evalJs(zoom));
    menu('fit'); await sleep(2500);
    await wheelTo(0.7); await sleep(800); menu('arrange'); await sleep(4000); log('arranged zoomed-in, zoom', await evalJs(zoom));
    // pan
    const c = await evalJs(`(() => { const r = document.querySelector('.react-flow__pane').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: c[0], y: c[1], button: 'left', clickCount: 1 });
    for (let i = 0; i < 30; i++) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c[0] - i * 15, y: c[1] - i * 8, button: 'left', buttons: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c[0] - 450, y: c[1] - 240, button: 'left', clickCount: 1 });
    menu('fit'); await sleep(2500); await wheelTo(1); await sleep(1500);
    log(`done — ${errors.length} error(s)`);
    console.log(JSON.stringify({ size: SIZE, errors }, null, 1));
    await done(errors.length ? 1 : 0);
} catch (e) {
    console.error('repro failed:', e instanceof Error ? e.message : e);
    console.log(JSON.stringify({ size: SIZE, errors }, null, 1));
    await done(2);
}
