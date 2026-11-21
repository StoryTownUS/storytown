/* @vitest-environment jsdom */
/* LOCK — BELL = ONE COLOUR SIGNAL + GPU CLOCK MENU + AD SPEAKS ON GPU END (owner, 2026-11-14). LOCKS.md rows 2026-11-14.
   1. The bell ICON is the signal: green/blue flash ~2 s → nothing; amber stays (no number); red stays + counts unread
      errors; red beats amber; opening the Bell (marks read) clears the stay-colours.
   2. Routine save/open notices never reach the Bell ("Timeline saved/opened", "Project saved", "Opened <project>").
   3. The GPU clock sits LEFT of the fixed icon row, is the shared drop-down menu, hover/click/right-click opens it, Stop
      (bottom) asks with askConfirm (never window.confirm). QUIET at rest: "● GPU h:mm", no outline/fill, details in the
      menu; the dot breathes while working (blue/green), steady amber/red = look at me, reduced motion = steady.
   4. A GPU end = ONE plain line ("Cloud GPU setup failed: <step> — it's stopped (checked: gone), billed ≈ $X.") with the
      raw log in a collapsed Details; a failed setup is an ERROR.
   5. The AD's chat gets the same line (an app line, no AI call) and its cloudGpuStatus repeats it. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { useErrorLogStore, bellLook, BELL_FLASH_MS } from '@/stores/error-log-store';
import ErrorLogPanel, { ErrorLogTrigger } from '@/components/ErrorLogPanel';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import {
  announceGpuEnd, cloudGpuLines, gpuEndKind, gpuEndLine, useCloudGpuStore, type Rental,
} from '@/lib/cloud-gpu/cloud-gpu';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
const mounted: ReturnType<typeof createRoot>[] = [];
afterEach(() => { act(() => { for (const r of mounted.splice(0)) r.unmount(); }); });
function render(el: React.ReactElement) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(el));
  mounted.push(root);
  return { container, rerender: (next: React.ReactElement) => act(() => root.render(next)) };
}

const log = useErrorLogStore.getState().log;
const look = (now = Date.now()) => { const s = useErrorLogStore.getState(); return bellLook(s.entries, s.flash, now); };
const reset = () => useErrorLogStore.setState({ entries: [], unreadCount: 0, isOpen: false, flash: null });

describe('1. bell state machine', () => {
  beforeEach(reset);
  it('green / blue flash ~2 s, then nothing — no count', () => {
    log('Done', undefined, undefined, 'success');
    const at = useErrorLogStore.getState().flash!.at;
    expect(look(at)).toMatchObject({ tone: 'success', errors: 0 });
    expect(look(at + BELL_FLASH_MS + 1)).toMatchObject({ tone: null, errors: 0, label: 'Notifications' });
    log('FYI', undefined, undefined, 'info');
    expect(look().tone).toBe('info');
  });
  it('amber STAYS (no number) until opened', () => {
    log('A GPU is running', undefined, undefined, 'warning');
    expect(look(Date.now() + 3_600_000)).toEqual({ tone: 'warning', errors: 0, label: 'Notifications — a warning' });
  });
  it('red STAYS and counts unread errors; red beats amber and a flash', () => {
    log('w', undefined, undefined, 'warning');
    log('e1', undefined, undefined, 'error');
    log('e2', undefined, undefined, 'error');
    log('ok', undefined, undefined, 'success');
    expect(look(Date.now() + 3_600_000)).toEqual({ tone: 'error', errors: 2, label: 'Notifications — 2 errors' });
  });
  it('opening the Bell clears the stay-colours; everything is still listed', () => {
    log('w', undefined, undefined, 'warning');
    log('e', undefined, undefined, 'error');
    useErrorLogStore.getState().setOpen(true);
    expect(look(Date.now() + 10_000).tone).toBeNull();
    expect(useErrorLogStore.getState().entries).toHaveLength(2);
  });
  it('the same error again after reading re-lights red', () => {
    log('e', undefined, undefined, 'error');
    useErrorLogStore.getState().markAllRead();
    log('e', undefined, undefined, 'error');
    expect(look()).toMatchObject({ tone: 'error', errors: 1 });
  });
  it('the icon wears it: class + aria-label + the red number only for errors', () => {
    log('e', undefined, undefined, 'error');
    const { container, rerender } = render(<ErrorLogTrigger />);
    const btn = container.querySelector('#error-log-trigger')!;
    expect(btn.className).toContain('tone-error');
    expect(btn.getAttribute('aria-label')).toBe('Notifications — 1 error');
    expect(container.querySelector('.error-log-badge')?.textContent).toBe('1');
    act(() => { useErrorLogStore.getState().markAllRead(); log('w', undefined, undefined, 'warning'); });
    rerender(<ErrorLogTrigger />);
    expect(btn.className).toContain('tone-warning');
    expect(container.querySelector('.error-log-badge')).toBeNull();
  });
  it('the colours are the status tokens', () => {
    const css = readFileSync('src/styles/error-log.css', 'utf8');
    for (const t of ['--st-ok', '--st-info', '--st-warn', '--st-err']) expect(css).toContain(`var(${t})`);
    expect(readFileSync('src/styles/st-design.css', 'utf8')).toMatch(/--st-err:\s+#dc2626/);
  });
});

describe('2. routine save / open notices never reach the Bell', () => {
  const SILENCED = [/bell\(\s*'Timeline saved'/, /Timeline opened \(/, /bell\(\s*'Project saved'/, /bell\(\s*`Opened \$\{project/];
  const files = (d: string): string[] => readdirSync(d).flatMap((n) => {
    const p = join(d, n);
    return n === '__tests__' || n === 'vendor' ? [] : statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) ? [p] : [];
  });
  it('no source rings them', () => {
    const hits = files('src').flatMap((f) => SILENCED.filter((re) => re.test(readFileSync(f, 'utf8'))).map((re) => `${f} ${re}`));
    expect(hits).toEqual([]);
  });
  it('"Not saved" stays loud: a failed timeline save still rings red', () => {
    expect(readFileSync('src/components/vpb/ltx/ltx-persist.ts', 'utf8')).toMatch(/bell\('Your timeline could not be saved.{0,80}'error'/);
  });
});

const rental = (p: Partial<Rental> = {}): Rental => ({
  podId: 'pod123', url: 'https://pod123-8888.proxy.runpod.net', token: 'T', gpu: 'NVIDIA A100-SXM4-80GB', costPerHr: 2.4,
  maxHours: 5, profile: 'render', rentedAt: new Date(Date.now() - 30 * 60_000).toISOString(), phase: 'ready', detail: 'ready',
  minutesLeft: 200, busyWith: [], idleSince: Date.now(), idleWarned: false, lastChecked: Date.now(), ...p,
});

describe('3. GPU clock: left of the fixed row, the shared menu, right-click', () => {
  it('sits before FilmTopMenu and the fixed row (AD · Bin · Bell · Settings)', () => {
    const h = readFileSync('src/components/AppHeader.tsx', 'utf8');
    const at = (s: string) => h.indexOf(s);
    expect(at('<CloudGpuClock />')).toBeGreaterThan(0);
    expect(at('<CloudGpuClock />')).toBeLessThan(at('<FilmTopMenu />'));
    expect(at('<CloudGpuClock />')).toBeLessThan(at('<AssistantDirectorBar />'));
    expect(h.match(/<CloudGpuClock \/>/g)).toHaveLength(1);
  });
  it('uses the shared drop-down + askConfirm; no hand-styled panel, no window.confirm', () => {
    const c = readFileSync('src/components/CloudGpuClock.tsx', 'utf8');
    expect(c).toMatch(/from '@\/components\/ui\/dropdown-menu'/);
    expect(c).toMatch(/askConfirm\(/);
    expect(c).not.toMatch(/window\.confirm|role="dialog"|#0f131c|borderRadius: 6/);
    // item 14 (owner 2026-11-15): Stop is a real button (ui/button), a red-outline danger one set apart from the rest
    expect(c).toMatch(/<Button size="sm" variant="destructive-foreground".{0,120}>Stop the GPU</);
    expect(readFileSync('src/components/cloud-gpu-clock.css', 'utf8')).toMatch(/\.cloud-gpu-menu__stop \{[^}]*margin-left: auto;[^}]*--st-err/); // Stop is red, apart
  });
  it('right-click opens the menu with the status rows and the actions', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {}))); // the watcher's status call never answers here
    useCloudGpuStore.setState({ rental: rental({ freeGb: 348 }) });
    const { default: CloudGpuClock } = await import('@/components/CloudGpuClock');
    const { container } = render(<CloudGpuClock />);
    const btn = container.querySelector('[data-testid="cloud-gpu-clock"]')!;
    act(() => { btn.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
    const menu = await vi.waitFor(() => { const m = document.querySelector('[role="menu"]'); if (!m) throw new Error('no menu'); return m; });
    expect(menu.className).toContain('st-ctx');
    for (const t of ['Stop the GPU', 'Add 2 hours', 'Settings', '348 GB free']) expect(menu.textContent).toContain(t);
    expect(menu.textContent).not.toMatch(/pod123/); // the pod id is a code name: hover only (item 14)
    expect(menu.textContent).toMatch(/stops itself in 3 h 20 min/);
    expect(menu.textContent).not.toContain('Keep it'); // only on the idle warning
    vi.unstubAllGlobals();
    useCloudGpuStore.setState({ rental: null });
  });

  it('QUIET at rest: "● GPU h:mm" only — no outline/fill style, no long text, no ▾ (owner 2026-11-14)', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    useCloudGpuStore.setState({ rental: rental({ phase: 'booting', detail: 'installing', freeGb: 375, rentedAt: new Date(Date.now() - 3 * 60_000 - 5000).toISOString() }) });
    const { default: CloudGpuClock } = await import('@/components/CloudGpuClock');
    const { container } = render(<CloudGpuClock />);
    const btn = container.querySelector('[data-testid="cloud-gpu-clock"]') as HTMLElement;
    expect(btn.textContent).toBe('GPU 0:03');
    expect(btn.className).not.toMatch(/st-btn/); // the outlined, filled button look
    expect(btn.className).toContain('app-header-icon-btn'); // same quiet look as the other top-bar items
    expect(btn.getAttribute('style') ?? '').not.toMatch(/border|outline|background/);
    const css = readFileSync('src/components/cloud-gpu-clock.css', 'utf8');
    expect(css).not.toMatch(/\.cloud-gpu-clock \{[^}]*(border|outline|background)/);
    expect(css).not.toMatch(/\.app-header-icon-btn\.cloud-gpu-clock \{[^}]*(border|outline|background)/);
    vi.unstubAllGlobals();
    useCloudGpuStore.setState({ rental: null });
  });
  it('hover (~250 ms) opens the detail lines with Stop the GPU at the bottom', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    useCloudGpuStore.setState({ rental: rental({ phase: 'booting', detail: 'installing', freeGb: 375, minutesLeft: 90 }) });
    const { default: CloudGpuClock } = await import('@/components/CloudGpuClock');
    const { container } = render(<CloudGpuClock />);
    const btn = container.querySelector('[data-testid="cloud-gpu-clock"]')!;
    act(() => { btn.dispatchEvent(new MouseEvent('pointerover', { bubbles: true })); });
    expect(document.querySelector('[role="menu"]')).toBeNull(); // not instantly
    const menu = await vi.waitFor(() => { const m = document.querySelector('[role="menu"]'); if (!m) throw new Error('no menu'); return m; });
    for (const t of ['Setting up', '375 GB free', 'Billing since', 'stops itself in 1 h 30 min']) expect(menu.textContent).toContain(t);
    expect(menu.textContent).not.toMatch(/pod123/);
    const buttons = [...menu.querySelectorAll('[data-section="actions"] button')];
    expect(buttons.at(-1)!.textContent).toBe('Stop the GPU'); // at the bottom, last
    vi.unstubAllGlobals();
    useCloudGpuStore.setState({ rental: null });
  });
  it('the dot: breathing blue setting up / green ready; steady amber idle-warn / red failed; reduced motion = steady', async () => {
    const { clockDot } = await import('@/components/CloudGpuClock');
    expect(clockDot({ phase: 'booting' }, 'none')).toBe('setup');
    expect(clockDot({ phase: 'ready' }, 'none')).toBe('ready');
    expect(clockDot({ phase: 'ready' }, 'warn')).toBe('warn');
    expect(clockDot({ phase: 'failed' }, 'none')).toBe('failed');
    const css = readFileSync('src/components/cloud-gpu-clock.css', 'utf8');
    const rule = (k: string) => css.match(new RegExp(`\\.cloud-gpu-clock__dot--${k}\\s*\\{([^}]*)\\}`))![1];
    expect(rule('setup')).toMatch(/--st-info.*animation: cloud-gpu-breathe 2\.4s/);
    expect(rule('ready')).toMatch(/--st-ok.*animation: cloud-gpu-breathe 2\.4s/);
    expect(rule('warn')).toMatch(/--st-warn/); expect(rule('warn')).not.toMatch(/animation/);
    expect(rule('failed')).toMatch(/--st-err/); expect(rule('failed')).not.toMatch(/animation/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ \.cloud-gpu-clock__dot \{ animation: none/);
    useCloudGpuStore.setState({ rental: rental() });
    const { default: CloudGpuClock } = await import('@/components/CloudGpuClock');
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    const { container } = render(<CloudGpuClock />);
    expect(container.querySelector('.cloud-gpu-clock__dot--ready')).not.toBeNull();
    vi.unstubAllGlobals();
    useCloudGpuStore.setState({ rental: null });
  });
});

describe('4 + 5. a GPU end: one plain line, details collapsed, red; the AD gets it', () => {
  beforeEach(() => {
    reset();
    useCloudGpuStore.setState({ rental: null, lastError: null });
    useADConversationStore.setState({ activeProjectId: 'p1', jobProjectId: null, turns: [], byProject: {} });
  });
  const failed = rental({ phase: 'failed', failStep: 'package', failLog: 'line 1\nline 2\nTraceback: boom', detail: 'setup failed (failed:package): boom' });
  it('the failure line is plain, with the step in words and ≈ cost', () => {
    expect(gpuEndLine('setup-failed', failed)).toMatch(/^Cloud GPU setup failed: downloading the models — it's stopped \(checked: gone\), billed ≈ \$1\.20\.$/);
    expect(gpuEndKind('setup-failed')).toBe('error');
    expect(gpuEndKind('idle')).toBe('warning');
    expect(gpuEndKind('idle', 'RunPod still lists it')).toBe('error');
    expect(gpuEndLine('idle', failed, 'RunPod still lists it')).toMatch(/stopping it FAILED: RunPod still lists it\. It may still be billing/);
  });
  it('Bell: ONE red line, the raw log behind a collapsed "Details"', () => {
    announceGpuEnd('setup-failed', failed);
    const e = useErrorLogStore.getState().entries;
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ kind: 'error', detail: failed.failLog });
    useErrorLogStore.setState({ isOpen: true });
    const { container } = render(<ErrorLogPanel />);
    const d = container.querySelector('details.error-log-entry-detail') as HTMLDetailsElement;
    expect(d).not.toBeNull();
    expect(d.open).toBe(false);
    expect(d.querySelector('summary')?.textContent).toBe('Details');
  });
  it('the AD chat gets the same line (app line), and cloudGpuStatus repeats it', async () => {
    const line = announceGpuEnd('setup-failed', failed);
    await vi.waitFor(() => expect(useADConversationStore.getState().turns.some((t) => t.appLine && t.step === line)).toBe(true));
    expect(cloudGpuLines(null).join('\n')).toContain(line);
  });
});
