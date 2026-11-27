// UI-format (subgraphs) → API format with ComfyUI's OWN frontend: load the official graph in the pod's ComfyUI page,
// then app.graphToPrompt() — the exact conversion "Export (API)" does. Token read from env, never printed.
// usage: STORYTOWN_GPU_URL=… STORYTOWN_GPU_TOKEN=… PLAYWRIGHT_CORE=/path/playwright-core/index.mjs node convert.mjs <ui.json> <api.json>
import { readFileSync, writeFileSync } from 'node:fs';
const { chromium } = await import(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
const [, , src, dst] = process.argv;
const b = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/sbin/chromium', headless: true });
const ctx = await b.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${process.env.STORYTOWN_GPU_TOKEN}` } });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.error('pageerror', String(e).slice(0, 200)));
await page.goto(process.env.STORYTOWN_GPU_URL + '/', { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => window.app && window.app.graph, null, { timeout: 120000 });
await page.waitForTimeout(3000);
const out = await page.evaluate(async (wf) => {
  await window.app.loadGraphData(wf, true, true);
  await new Promise((r) => setTimeout(r, 1500));
  const p = await window.app.graphToPrompt();
  return p.output;
}, JSON.parse(readFileSync(src, 'utf8')));
writeFileSync(dst, JSON.stringify(out, null, 1));
console.log('nodes', Object.keys(out).length);
await b.close();
