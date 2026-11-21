/* @vitest-environment jsdom */
/* LOCK — GPU CLOCK MENU DESIGN (owner 2026-11-15, item 14, screenshot: "every line looks the same"). LOCKS.md row
   "GPU CLOCK MENU = THREE KINDS". Three clearly different kinds, in this order:
   A. THE GPU — one title line "A100 SXM · RunPod" + a status pill (Ready / Setting up / Problem), soft facts, "Billing
      since 12:34" (the long words on hover); NO pod id or code names on screen (hover only).
   B. "On your GPU" — rows with a dot, the plain shot + tool, the time on the right; a job from outside this tab says
      "Now · a job started elsewhere (not from this window)"; "Show all" a small text link.
   C. ACTIONS — real buttons (ui/button): Add 2 hours · Settings · Stop the GPU (red-outline, set apart, last). */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { useCloudGpuStore, type Rental } from '@/lib/cloud-gpu/cloud-gpu';
import { FOREIGN_WHAT, buildGpuLine } from '@/lib/job-status/gpu-line';

vi.mock('@/lib/job-status/gpu-line', async (orig) => {
  const m = await orig<typeof import('@/lib/job-status/gpu-line')>();
  return { ...m, readGpuLine: async () => ({ line: m.buildGpuLine({ jobs: [], queue: { running: ['p-x'], pending: [] }, done: [], now: Date.now() }), words: [] }) };
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(() => { act(() => { for (const r of roots.splice(0)) r.unmount(); }); useCloudGpuStore.setState({ rental: null }); });

const rental = (p: Partial<Rental> = {}): Rental => ({
  podId: 'xk29qv7podid', url: 'https://xk29qv7podid-8888.proxy.runpod.net', token: 'T', gpu: 'NVIDIA A100-SXM4-80GB', gpuName: 'A100 SXM', costPerHr: 2.4,
  maxHours: 5, profile: 'render', rentedAt: new Date(Date.now() - 55 * 60_000).toISOString(), phase: 'ready', detail: 'ready · ComfyUI: nothing running',
  minutesLeft: 125, busyWith: [], idleSince: Date.now(), idleWarned: false, lastChecked: Date.now(), freeGb: 375, ...p,
});

async function openMenu(r: Rental) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (() => new Promise(() => {})) as unknown as typeof fetch; // the watcher's status call never answers here
  useCloudGpuStore.setState({ rental: r });
  const { default: CloudGpuClock } = await import('@/components/CloudGpuClock');
  const c = document.createElement('div'); document.body.appendChild(c);
  const root = createRoot(c); roots.push(root);
  act(() => root.render(<CloudGpuClock />));
  act(() => { c.querySelector('[data-testid="cloud-gpu-clock"]')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
  const menu = await vi.waitFor(() => { const m = document.querySelector('[role="menu"]'); if (!m?.textContent?.includes('Now ·')) throw new Error('no menu yet'); return m; });
  globalThis.fetch = realFetch;
  return menu;
}

describe('item 14 · the GPU clock menu: three kinds, in order', () => {
  it('A (the GPU) · B (On your GPU) · C (actions) — in this order', async () => {
    const menu = await openMenu(rental());
    expect([...menu.querySelectorAll('[data-section]')].map((e) => e.getAttribute('data-section'))).toEqual(['gpu', 'jobs', 'actions']);
  });
  it('A: one title "A100 SXM · RunPod" + a pill; soft facts; billing short; NO pod id on screen (hover only)', async () => {
    const menu = await openMenu(rental());
    const gpu = menu.querySelector('[data-section="gpu"]')!;
    expect(gpu.querySelector('.cloud-gpu-menu__title > span')!.textContent).toBe('A100 SXM · RunPod');
    expect(gpu.querySelector('[data-testid="gpu-pill"]')!.textContent).toBe('Ready');
    expect(gpu.textContent).toContain('Running 55 min · stops itself in 2 h 5 min');
    expect(gpu.textContent).toContain('375 GB free');
    expect(gpu.textContent).toMatch(/Billing since \d\d:\d\d/);
    expect(gpu.querySelector('[title*="setup time is billed too"]')).not.toBeNull(); // the long words on hover
    expect(menu.textContent).not.toContain('xk29qv7podid'); // the pod id is a code name
    expect(gpu.querySelector('[title*="xk29qv7podid"]')).not.toBeNull(); // …but on hover
  });
  it('the pill: amber "Setting up" while booting, red "Problem" on a failure', async () => {
    expect((await openMenu(rental({ phase: 'booting', detail: 'setting up — downloading the models' }))).querySelector('[data-testid="gpu-pill"]')!.className).toMatch(/--warn/);
    act(() => { for (const r of roots.splice(0)) r.unmount(); });
    const m = await openMenu(rental({ phase: 'failed', failStep: 'package', detail: 'setup failed (failed:package): …' }));
    expect(m.querySelector('[data-testid="gpu-pill"]')!.textContent).toBe('Problem');
    expect(m.textContent).toContain('Setup failed: downloading the models');
  });
  it('B: a job from outside this tab = "Now · a job started elsewhere (not from this window)"; rows have a dot + right time', async () => {
    const menu = await openMenu(rental());
    const jobs = menu.querySelector('[data-section="jobs"]')!;
    expect(jobs.textContent).toContain(`Now · ${FOREIGN_WHAT}`);
    expect(FOREIGN_WHAT).toBe('a job started elsewhere (not from this window)');
    expect(jobs.querySelector('.cloud-gpu-menu__dot')).not.toBeNull();
    expect(buildGpuLine({ jobs: [], queue: { running: ['p'], pending: [] }, done: [], now: 0 }).now?.what).toBe(FOREIGN_WHAT);
    const src = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? src(p) : /\.tsx?$/.test(f) ? [p] : []; });
    for (const f of src('src/lib').concat(src('src/components'))) expect(readFileSync(f, 'utf8'), f).not.toContain('a job this app tab did not send');
  });
  it('C: the actions are real buttons (ui/button); Stop the GPU last, red-outline, set apart', async () => {
    const menu = await openMenu(rental());
    const b = [...menu.querySelectorAll('[data-section="actions"] button')];
    expect(b.map((x) => x.textContent)).toEqual(['Add 2 hours', 'Settings', 'Stop the GPU']);
    expect(b.at(-1)!.className).toMatch(/cloud-gpu-menu__stop/);
    expect(menu.querySelectorAll('[role="menuitem"]')).toHaveLength(0); // no action dressed as a grey row any more
    const c = readFileSync('src/components/CloudGpuClock.tsx', 'utf8');
    expect(c).toMatch(/from '@\/components\/ui\/button'/);
    expect(c).toMatch(/<Button size="text" variant="link" className="cloud-gpu-menu__link"/); // "Show all" = a small text link
  });
  it('tight: rows ≤ 16 px lines, no prices in the menu', () => {
    const css = readFileSync('src/components/cloud-gpu-clock.css', 'utf8');
    expect(css).toMatch(/\.cloud-gpu-menu__job \{[^}]*line-height: 16px/);
    expect(css).toMatch(/\.cloud-gpu-menu__fact \{[^}]*line-height: 15px/);
    const c = readFileSync('src/components/CloudGpuClock.tsx', 'utf8');
    expect(c.slice(c.indexOf('const facts'))).not.toMatch(/\$\{?\(?rental\.costPerHr|\/h\b|\$\d/);
  });
});
