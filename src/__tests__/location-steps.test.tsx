// @vitest-environment jsdom
/* Job 2 (2026-11-09) — a LOCATION Bible card's steps on the Muybridge canvas: picture → "Build the world" (World Labs,
   price first) or "Use a ready room" → the REAL floor plan in a window → "Room w × d m" on the card. Plus the Job 1
   leftovers: an empty Bible entry never asks "Replace the words…?". NO paid calls: fetch throws on any call, and the
   build itself is the real buildLocationSet behind a spy (stopped before any route call). */
import './helpers/rf-jsdom-shim';
import React from 'react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() }));
vi.mock('@/hooks/use-app-toast', () => ({ appToast: toast }));
let keys: Record<string, string> = {};
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => keys }));
const build = vi.hoisted(() => ({ fn: null as null | ((a: { locationId: string; rebuild?: boolean }) => Promise<unknown>) }));
vi.mock('@/components/coverage/location-set-actions', async (orig) => {
    const real = await orig<typeof import('@/components/coverage/location-set-actions')>();
    return { ...real, buildLocationSet: vi.fn((a: { locationId: string; rebuild?: boolean }) => (build.fn ?? real.buildLocationSet)(a)) };
});
const fetchSpy = vi.fn(async () => { throw new Error('no network in this test'); });
vi.stubGlobal('fetch', fetchSpy);

import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, type BibleEntity } from '@/lib/schema';
import { buildLocationSet } from '@/components/coverage/location-set-actions';
import { locationPlanOf, locationPlanScene } from '@/components/vpb/location-steps';
import LocationSteps from '@/components/vpb/LocationSteps';
import { sceneHoldsUserWork } from '@/lib/materialize-scenes';
import { pickLocationRoom } from '@/lib/assistant-director/ad-bible-canvas-tools';
import { CONFIRMS } from '@/lib/assistant-director/ad-change-check';
import { addBibleCards } from '@/lib/assistant-director/ad-bible-tools';
import { WORLDLABS_USD_PER_WORLD } from '@/lib/studio-bridge/manifests/world-labs';

beforeAll(() => {
    const g = globalThis as unknown as { ResizeObserver?: unknown };
    if (!g.ResizeObserver) g.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
});

const LOC = 'loc-diner';
function seed(extra: Partial<BibleEntity> = {}) {
    const p = createProject('Film');
    p.bibleEntities = [{ id: LOC, type: 'location', name: 'The diner', description: '', imageUrl: 'https://example.com/diner.jpg', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0, ...extra } as BibleEntity];
    useScreenplayStore.setState({ document: { lines: [] } } as never);
    useProjectStore.setState({ project: p } as never);
}
const proj = () => useProjectStore.getState().project!;
const loc = () => proj().bibleEntities.find((e) => e.id === LOC)!;

let host: HTMLElement; let root: Root | null = null;
function mount() { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); act(() => { root!.render(<Steps />); }); }
function Steps() { const e = useProjectStore((s) => s.project?.bibleEntities.find((x) => x.id === LOC)); return e ? <LocationSteps e={e} /> : null; }
const button = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLButtonElement | undefined;
async function click(text: string) { const b = button(text); if (!b) throw new Error(`no "${text}" button: ${document.body.textContent}`); await act(async () => { b.click(); }); }
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); });
/** Wait (up to 5 s) until the page says `text` — the price reads the AD tool list through a dynamic import. */
async function until(text: string) {
    for (let i = 0; i < 100 && !document.body.textContent?.includes(text); i++) await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(document.body.textContent).toContain(text);
}

beforeEach(() => { keys = {}; build.fn = null; seed(); fetchSpy.mockClear(); vi.mocked(buildLocationSet).mockClear(); Object.values(toast).forEach((f) => f.mockReset()); });
afterEach(() => { act(() => { root?.unmount(); }); root = null; document.body.innerHTML = ''; });

describe('the location\'s floor plan = a scene\'s plan (the record Coverage reads)', () => {
    it('no scene at the place → none; make → ONE LOOSE scene named after it (hidden, Job 3), found again by the place', () => {
        expect(locationPlanOf(proj(), LOC)).toMatchObject({ sceneId: null, hasRoom: false });
        expect(locationPlanScene(LOC)).toBeNull();
        const a = locationPlanScene(LOC, { make: true })!;
        expect(a.made).toBe(true);
        const s = proj().scenes.find((x) => x.id === a.sceneId)!;
        expect(s).toMatchObject({ heading: 'The diner', loose: true });
        expect(s.storyboardOnly).toBeUndefined();
        expect(locationPlanScene(LOC, { make: true })).toEqual({ sceneId: a.sceneId, made: false });
        // never removed as a "script leftover" (it holds the plan, not shots)
        expect(sceneHoldsUserWork(proj(), a.sceneId)).toBe(true);
    });
});

describe('AD door: pickLocationRoom = the ready-room step (same pickRoom as the floor plan\'s Room list)', () => {
    it('lays the Diner room on the location\'s plan, read back by the change check; the card then says "Room w × d m"', async () => {
        const r = await pickLocationRoom.run({ location: 'The diner', room: 'Diner' });
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/Made a floor plan for "The diner"/);
        const sid = String((r.data as { sceneId: string }).sceneId);
        expect(proj().coverage?.[sid]?.floorPlan.roomId).toBe('diner');
        expect(await CONFIRMS.pickLocationRoom({}, r)).toMatchObject({ ok: true });
        const plan = locationPlanOf(proj(), LOC);
        expect(plan).toMatchObject({ sceneId: sid, hasRoom: true });
        mount();
        const line = document.querySelector('[data-step="room"]')!;
        expect(line.textContent).toMatch(/^Room \d+(\.\d)? × \d+(\.\d)? m/);
        expect(button('Change')).toBeTruthy();
        expect(button('Use a ready room')).toBeUndefined(); // done steps fold; the next step is gone
        expect(fetchSpy).not.toHaveBeenCalled();
    });
    it('an unknown room is refused in plain words and no scene is left behind', async () => {
        const r = await pickLocationRoom.run({ location: 'The diner', room: 'Spaceship' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/There is no ready room "Spaceship"/);
        expect(proj().scenes).toHaveLength(0);
    });
    it('"From the world" with no world → plain refusal, nothing kept', async () => {
        const r = await pickLocationRoom.run({ location: 'The diner', room: 'From the world' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/no measured 3D set/);
        expect(proj().scenes).toHaveLength(0);
    });
});

describe('Build the world: price first, the real buildLocationSet, honest states', () => {
    it('price = WORLDLABS_USD_PER_WORLD (the AD\'s own estimate), shown before anything is sent; no key → the plain words', async () => {
        mount();
        expect(button('Build the world')).toBeTruthy();
        expect(button('Use a ready room')).toBeTruthy();
        await click('Build the world');
        // NO-PRICES lock (2026-11-11): the ask names the job, no amount (the AD's estimate still prices it — below).
        await until('from its picture with World Labs. It takes about 5 minutes');
        expect(buildLocationSet).not.toHaveBeenCalled();
        await click('Build it');
        await until('Add your World Labs key');
        expect(buildLocationSet).toHaveBeenCalledWith({ locationId: LOC, rebuild: false });
        expect(document.querySelector('[role="alert"]')?.textContent).toBe('Add your World Labs key in Settings → Keys');
        expect(fetchSpy).not.toHaveBeenCalled();
    });
    it('a saved build that can be picked up again is priced FREE', async () => {
        const { estimateADJobAsync } = await import('@/lib/assistant-director/ad-budget');
        const { getADTool } = await import('@/lib/assistant-director/ad-tools');
        const tool = getADTool('buildLocationSet3D')!;
        expect((await estimateADJobAsync(tool, { location: LOC })).usd).toBe(WORLDLABS_USD_PER_WORLD);
        seed({ set3d: { status: 'failed', operationId: 'op-1', builtFrom: 'main', startedAt: 1, error: 'x' } });
        expect((await estimateADJobAsync(tool, { location: LOC })).usd).toBe(0);
        expect((await estimateADJobAsync(tool, { location: LOC, rebuild: true })).usd).toBe(WORLDLABS_USD_PER_WORLD);
    });
    it('building / ready / failed read from the SAVED set — never invented', () => {
        keys = {}; // resume on mount: no key → it fails loudly instead of pretending to build
        seed({ set3d: { status: 'building', builtFrom: 'main', startedAt: Date.now() - 3 * 60000 } });
        mount();
        expect(document.querySelector('[data-world="building"]')?.textContent).toBe('Building the world… about 5 minutes (started 3 min ago)');
        act(() => { root?.unmount(); }); root = null;
        seed({ set3d: { status: 'ready', builtFrom: 'main', startedAt: 1, worldUrl: 'https://marble.worldlabs.ai/world/w1' } });
        mount();
        expect(document.querySelector('[data-world="ready"]')?.textContent).toContain('World ✓ built');
        expect(button('Floor plan')).toBeTruthy();
        expect(button('Build the world')).toBeUndefined();
        act(() => { root?.unmount(); }); root = null;
        seed({ set3d: { status: 'failed', builtFrom: 'main', startedAt: 1, error: 'World Labs could not build this set.' } });
        mount();
        expect(document.querySelector('[data-world="failed"]')?.textContent).toBe('The world failed: World Labs could not build this set.');
        expect(button('Try the world again')).toBeTruthy();
        expect(fetchSpy).not.toHaveBeenCalled();
    });
});

describe('the floor plan window over the canvas', () => {
    it('"Use a ready room" opens the REAL FloorPlanPanel; keys stay inside; Esc closes the window only', async () => {
        mount();
        await click('Use a ready room');
        await settle();
        const win = document.querySelector('[data-location-plan-window]') as HTMLElement;
        expect(win).toBeTruthy();
        expect(win.parentElement).toBe(document.body); // a portal: outside React Flow, never zoomed with the canvas
        expect(win.textContent).toMatch(/Floor plan — The diner/);
        const sid = win.getAttribute('data-location-plan-window')!;
        expect(proj().coverage?.[sid]).toBeTruthy(); // the Coverage page's own open seeded the plan
        // the canvas's key listeners (window / document) never hear a key pressed in the window
        const heard = vi.fn();
        window.addEventListener('keydown', heard);
        document.addEventListener('keydown', heard);
        await act(async () => { win.querySelector('button')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true })); });
        expect(heard).not.toHaveBeenCalled();
        await act(async () => { win.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
        expect(heard).not.toHaveBeenCalled();
        expect(document.querySelector('[data-location-plan-window]')).toBeNull();
        expect(document.querySelector('[data-location-steps]')).toBeTruthy(); // the card is still there
        window.removeEventListener('keydown', heard);
        document.removeEventListener('keydown', heard);
    });

    it('the window is SOLID (never see-through): the canvas card surface --mb-card-bg, set for both themes', async () => {
        mount();
        await click('Use a ready room');
        await settle();
        const win = document.querySelector('[data-location-plan-window]') as HTMLElement;
        expect(win.classList.contains('loc-plan-window')).toBe(true);
        expect(win.className).not.toMatch(/\bbg-/); // Tailwind bg-card came out transparent here (live, dark theme)
        // jsdom loads no CSS → read the rules. The window is portalled to <body>, so the token must be set ON it.
        const fs = await import('node:fs');
        const nodes = fs.readFileSync('src/components/vpb/muybridge-nodes.css', 'utf8');
        const family = fs.readFileSync('src/components/vpb/muybridge-card-family.css', 'utf8');
        expect(nodes).toMatch(/\.loc-plan-window \{[^}]*background: var\(--mb-card-bg\)/);
        expect(family).toMatch(/\.muybridge-rf-canvas, \.loc-plan-window \{ --mb-card-bg: #[0-9a-f]{6}/);
        expect(family).toMatch(/:root\[data-theme="light"\] \.loc-plan-window \{ --mb-card-bg: #[0-9a-f]{6}/);
    });
});

describe('Job 1 leftover C — a brand-new entry never asks "Replace the words…?"', () => {
    it('empty words → no question; real words → the question', () => {
        seed();
        useProjectStore.getState().addBibleEntity('character', 'Lena', '', { source: 'user' });
        expect(addBibleCards.destroys!({ cards: { characters: [{ name: 'Lena', looks: 'tall', replace: true }] } })).toBeNull();
        const lena = proj().bibleEntities.find((e) => e.name === 'Lena')!;
        useProjectStore.getState().updateBibleEntity(lena.id, { physicalDescription: 'short, red hair' });
        expect(addBibleCards.destroys!({ cards: { characters: [{ name: 'Lena', looks: 'tall', replace: true }] } })).toMatch(/Replace the words on Lena/);
    });
});
