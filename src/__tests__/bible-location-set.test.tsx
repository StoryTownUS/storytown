/* t_b58d8805: "Build 3D set" on a Story Bible location — the pure photo pick (sides → azimuths, else the main
   picture), the ONE action behind both doors (Bible button + AD tool), the background job (operationId saved
   before any wait → a reload resumes the SAME job, no second generate), failed = loud, and every saved value is
   a MediaKey (never a blob: or signed https address). No paid calls: fetch (route + downloads) and the Bin are mocked. */

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

{
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
        get length() { return m.size; },
    });
}
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null, deleteProject: async () => {},
        listProjectIds: async () => [], listProjects: async () => [],
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/bible' }));

const putMediaToBin = vi.fn(async (_blob: Blob, _meta: { mediaKey: string; entityId?: string }) => 'bin-1');
vi.mock('@/lib/bin-media', () => ({ putMediaToBin: (b: Blob, m: { mediaKey: string }) => putMediaToBin(b, m) }));
const getMedia = vi.fn(async (_key: string) => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }));
vi.mock('@/lib/media-store', async (orig) => ({ ...(await orig<object>()), getMedia: (k: string) => getMedia(k) }));
let keys: Record<string, string> = { worldlabsKey: 'wl-test-key' };
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => keys }));
const bells: { msg: string; kind: string }[] = [];
vi.mock('@/stores/error-log-store', async (orig) => ({ ...(await orig<object>()), bell: (msg: string, kind: string) => void bells.push({ msg, kind }) }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }) }));

// ── The route + the downloads, mocked. `world` = what the route answers on a poll. ──
const SIGNED = 'https://storage.googleapis.com/wlt/world-500k.spz?X-Goog-Signature=abc';
interface Sent { url: string; body?: Record<string, unknown> }
let sent: Sent[] = [];
let pollReply: { status: number; json: Record<string, unknown> } = { status: 200, json: {} };
const READY = {
    worldStatus: 'ready', worldId: 'w-1', worldUrl: 'https://marble.worldlabs.ai/world/w-1',
    spzUrls: { '500k': SIGNED }, panoUrl: 'https://storage.googleapis.com/wlt/pano.png?X-Goog-Signature=p',
    colliderUrl: 'https://storage.googleapis.com/wlt/collider.glb?X-Goog-Signature=c',
    metricScaleFactor: 1.63, groundPlaneOffset: 1.39, model: 'marble-1.1', creditsUsed: 1580,
};
vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : undefined;
    sent.push({ url, body });
    const reply = (status: number, json: unknown) => ({ ok: status < 300, status, json: async () => json, blob: async () => new Blob([]) }) as unknown as Response;
    if (url === '/api/worldlabs-generate') {
        if (body?.submitOnly) return reply(202, { operationId: 'op-1', worldStatus: 'pending' });
        return reply(pollReply.status, pollReply.json);
    }
    if (url.startsWith('/api/proxy-media?url=')) return { ok: true, status: 200, blob: async () => new Blob([new Uint8Array([9, 9])]) } as unknown as Response;
    throw new Error(`unexpected fetch ${url}`);
}));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { createProject, createScene, type Project } from '@/lib/schema';
import { SET_DESCRIPTION_MAX, SET_DESCRIPTION_TAIL, setDescriptionOf, setPhotosOf } from '@/lib/coverage/location-set';
import * as A from '@/components/coverage/location-set-actions';
import { LocationSetLineView, MainPictureSetLine } from '@/components/bible/LocationSetLine';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as T from '@/lib/assistant-director/ad-coverage-tools';
import { LOOK_ONLY_TOOLS } from '@/lib/assistant-director/ad-honesty';
import { CONFIRMS } from '@/lib/assistant-director/ad-change-check';

function fixture(): Project {
    const p = createProject('Klotho First');
    p.id = 'proj-k';
    p.scenes = [createScene('INT. CONCERT HALL - NIGHT', 0)];
    p.bibleEntities = [
        { id: 'loc-hall', name: 'INT. CONCERT HALL', type: 'location', media: { imageRef: 'bible-img:proj-k:loc-hall:1',
            sideRefs: { north: 'bible-side:proj-k:loc-hall:north:1', east: 'bible-side:proj-k:loc-hall:east:1', south: 'bible-side:proj-k:loc-hall:south:1' } } },
        { id: 'loc-street', name: 'EXT. STREET', type: 'location', media: { imageRef: 'bible-img:proj-k:loc-street:1' } },
        { id: 'loc-empty', name: 'INT. CELLAR', type: 'location' },
    ] as never;
    return p;
}
const loc = (id = 'loc-hall') => useProjectStore.getState().project!.bibleEntities.find((e) => e.id === id)!;
const generates = () => sent.filter((s) => s.url === '/api/worldlabs-generate' && s.body?.submitOnly);

beforeEach(() => {
    useProjectStore.setState({ project: fixture() } as never);
    sent = []; bells.length = 0; putMediaToBin.mockClear();
    keys = { worldlabsKey: 'wl-test-key' };
    pollReply = { status: 200, json: READY };
});

describe('photo pick: the Main picture only (pure, t_be48654d)', () => {
    it('always the Main picture at azimuth 0 — side pictures are never sent, even when all 4 exist', () => {
        const pick = setPhotosOf(fixture().bibleEntities[0]);                 // the hall HAS N/E/S side pictures
        expect(pick.photos).toEqual([{ side: 'main', pictureKey: 'bible-img:proj-k:loc-hall:1', azimuth: 0 }]);
        expect(pick.words).toBe('Sends: Main picture + description');
        const four = setPhotosOf({ name: 'X', media: { imageRef: 'k:1', sideRefs: { north: 'a:1', east: 'b:1', south: 'c:1', west: 'd:1' } } });
        expect(four.photos).toEqual([{ side: 'main', pictureKey: 'k:1', azimuth: 0 }]);
    });
    it('no Main picture → says so (sides alone are not enough); a blob: is never read; an http/data address still works', () => {
        const none = setPhotosOf(fixture().bibleEntities[2]);
        expect(none).toMatchObject({ photos: [], words: '', missing: 'INT. CELLAR has no Main picture yet — pick or make one first, then build the 3D set.' });
        expect(setPhotosOf({ name: 'X', media: { sideRefs: { north: 'n:1' } } }).photos).toEqual([]);
        expect(setPhotosOf({ name: 'X', imageUrl: 'blob:http://localhost:3000/abc' }).photos).toEqual([]);
        expect(setPhotosOf({ name: 'X', imageUrl: 'blob:http://localhost:3000/abc', media: { imageRef: 'k:1' } }).photos).toEqual([{ side: 'main', pictureKey: 'k:1', azimuth: 0 }]);
        expect(setPhotosOf({ name: 'X', imageUrl: 'https://x.test/a.png' }).photos).toEqual([{ side: 'main', url: 'https://x.test/a.png', azimuth: 0 }]);
    });
});

describe('setDescriptionOf — the room words, only what the Bible says (pure)', () => {
    const diner = { name: "INT. ROSIE'S DINER - NIGHT", description: 'A narrow 1950s roadside diner: a long chrome counter with red stools runs the length of the room, booths along the windows.',
        architecturalStyle: 'Streamline moderne', atmosphere: 'Warm neon glow, late and quiet.' };
    it('Interior/Exterior from the name, the name, the description, the look words, then the fixed tail', () => {
        expect(setDescriptionOf(diner)).toBe("Interior: ROSIE'S DINER. A narrow 1950s roadside diner: a long chrome counter with red stools runs the length of the room, booths along the windows. "
            + 'Streamline moderne. Warm neon glow, late and quiet. One continuous space; nothing beyond what the picture shows.');
        expect(setDescriptionOf({ name: 'EXT. MAIN STREET', description: '' })).toBe('Exterior: MAIN STREET. One continuous space; nothing beyond what the picture shows.');
    });
    it('no INT./EXT. in the name → no guess; empty words skipped; repeats said once; same input = same answer', () => {
        expect(setDescriptionOf({ name: 'The Cellar', description: '  ', atmosphere: 'Damp.' })).toBe('The Cellar. Damp. One continuous space; nothing beyond what the picture shows.');
        expect(setDescriptionOf({ name: 'Hall', description: 'Big.', architecturalStyle: 'big' })).toBe('Hall. Big. One continuous space; nothing beyond what the picture shows.');
        expect(setDescriptionOf(diner)).toBe(setDescriptionOf({ ...diner }));
    });
    it('never over 600 characters, and the tail always survives', () => {
        const long = setDescriptionOf({ name: 'INT. HALL', description: 'word '.repeat(400) });
        expect(SET_DESCRIPTION_MAX).toBe(600);
        expect(long.length).toBeLessThanOrEqual(SET_DESCRIPTION_MAX);
        expect(long.endsWith('… ' + SET_DESCRIPTION_TAIL)).toBe(true);
        expect(long.startsWith('Interior: HALL. word word')).toBe(true);
    });
});

describe('buildLocationSet — background, resume, Bin', () => {
    it('saves the operationId BEFORE waiting, then finishes in the background with MediaKeys only', async () => {
        const v = await A.buildLocationSet({ locationId: 'loc-hall' });
        expect(v.set).toMatchObject({ status: 'building', operationId: 'op-1' });
        expect(loc().set3d?.operationId).toBe('op-1');                          // durable before any poll
        const first = generates()[0].body!;
        expect((first.images as { azimuth: number }[]).map((i) => i.azimuth)).toEqual([0]);   // Main only, sides ignored
        expect(getMedia).toHaveBeenCalledWith('bible-img:proj-k:loc-hall:1');
        expect(getMedia.mock.calls.some(([k]) => /bible-side/.test(k))).toBe(false);
        expect(first.textPrompt).toBe(setDescriptionOf(fixture().bibleEntities[0]));
        expect(first.textPrompt).toBe('Interior: CONCERT HALL. One continuous space; nothing beyond what the picture shows.');
        expect(first.worldlabsKey).toBe('wl-test-key');
        await A.waitForLocationSet('loc-hall');
        const e = loc();
        expect(e.set3d).toMatchObject({ status: 'ready', worldId: 'w-1', metricScaleFactor: 1.63, groundPlaneOffset: 1.39, model: 'marble-1.1',
            builtFrom: 'main', mainPictureKey: 'bible-img:proj-k:loc-hall:1', description: first.textPrompt });
        expect(e.imageUrl).toBeUndefined();                                     // the build never writes imageUrl
        expect(e.media?.worldRef).toMatch(/^bible-world:proj-k:loc-hall:splat-500k:/);
        expect(e.media?.panoramaRef).toMatch(/^bible-world:proj-k:loc-hall:pano:/);
        expect(e.media?.colliderRef).toMatch(/^bible-world:proj-k:loc-hall:collider:/);
        // Durable values: MediaKeys — never a blob: and never a signed address (the Marble page link is a plain page).
        const saved = JSON.stringify(e);
        expect(saved).not.toMatch(/blob:|X-Goog|storage\.googleapis/);
        expect(putMediaToBin.mock.calls.map((c) => c[1].mediaKey)).toEqual([e.media!.worldRef, e.media!.panoramaRef, e.media!.colliderRef]);
        // Downloads go through our proxy, never saved as-is.
        expect(sent.filter((s) => s.url.startsWith('/api/proxy-media')).length).toBe(3);
        expect(bells.some((b) => b.kind === 'success' && /3D set ready/.test(b.msg))).toBe(true);
    });

    it('resume after a reload uses the saved operationId — no second generate', async () => {
        useProjectStore.getState().updateBibleEntity('loc-hall', { set3d: { status: 'building', operationId: 'op-saved', startedAt: 1, builtFrom: [] } });
        expect(A.resumeLocationSetBuilds()).toEqual(['loc-hall']);
        await A.waitForLocationSet('loc-hall');
        expect(generates()).toHaveLength(0);
        expect(sent.find((s) => s.url === '/api/worldlabs-generate')!.body).toMatchObject({ operationId: 'op-saved' });
        expect(loc().set3d?.status).toBe('ready');
        // Pressing the button on a saved build also resumes it, free.
        useProjectStore.getState().updateBibleEntity('loc-hall', { set3d: { status: 'failed', operationId: 'op-saved', startedAt: 1, builtFrom: [], error: 'net' } });
        sent = [];
        await A.buildLocationSet({ locationId: 'loc-hall' });
        await A.waitForLocationSet('loc-hall');
        expect(generates()).toHaveLength(0);
    });

    it('pressing again while it builds does nothing but return the status', async () => {
        pollReply = { status: 202, json: { worldStatus: 'pending', operationId: 'op-1' } };
        await A.buildLocationSet({ locationId: 'loc-hall' });
        const again = await A.buildLocationSet({ locationId: 'loc-hall' });
        expect(again.running).toBe(true);
        expect(again.status).toMatch(/^Building 3D set/);
        expect(generates()).toHaveLength(1);
        pollReply = { status: 200, json: READY };
        await A.waitForLocationSet('loc-hall');
    });

    it('failed → the error is saved and shown (red + bell), never green; a dead job is forgotten', async () => {
        pollReply = { status: 500, json: { worldStatus: 'failed', error: 'World generation failed: bad photos' } };
        await A.buildLocationSet({ locationId: 'loc-hall' });
        await A.waitForLocationSet('loc-hall');
        expect(loc().set3d).toMatchObject({ status: 'failed', error: 'World generation failed: bad photos' });
        expect(loc().set3d?.operationId).toBeUndefined();
        expect(loc().media?.worldRef).toBeUndefined();
        await vi.waitFor(() => expect(bells.some((b) => b.kind === 'error' && /3D set failed/.test(b.msg))).toBe(true));
        expect(bells.some((b) => b.kind === 'success')).toBe(false);
        const html = renderToStaticMarkup(<LocationSetLineView view={A.readLocationSet('loc-hall')} onBuild={() => {}} onRebuild={() => {}} />);
        expect(html).toMatch(/role="alert"[^>]*data-set-failed=""[^>]*>3D set failed: World generation failed: bad photos/);
        expect(html).not.toMatch(/3D set ready/);
    });

    it('no key → loud "Add your World Labs key in Settings", nothing sent; no pictures → says so', async () => {
        keys = {};
        await expect(A.buildLocationSet({ locationId: 'loc-hall' })).rejects.toThrow('Add your World Labs key in Settings');
        expect(sent).toHaveLength(0);
        keys = { worldlabsKey: 'wl-test-key' };
        await expect(A.buildLocationSet({ locationId: 'loc-empty' })).rejects.toThrow(/has no Main picture yet/);
        expect(sent).toHaveLength(0);
    });

    it('a ready set is rebuilt only when asked (rebuild = a new generate)', async () => {
        await A.buildLocationSet({ locationId: 'loc-street' });
        await A.waitForLocationSet('loc-street');
        await expect(A.buildLocationSet({ locationId: 'loc-street' })).rejects.toThrow(/already has a 3D set/);
        expect(generates()).toHaveLength(1);
        expect(generates()[0].body!.images).toEqual([{ azimuth: 0, dataUrl: expect.stringMatching(/^data:image\/png;base64,/) }]);
        await A.buildLocationSet({ locationId: 'loc-street', rebuild: true });
        await A.waitForLocationSet('loc-street');
        expect(generates()).toHaveLength(2);
    });
});

describe('the Bible line (view)', () => {
    it('shows what will be sent before it fires; ready shows Open in Marble + Rebuild', async () => {
        const before = renderToStaticMarkup(<LocationSetLineView view={A.readLocationSet('loc-hall')} onBuild={() => {}} onRebuild={() => {}} />);
        expect(before).toContain('Build 3D set');
        expect(before.replace(/<[^>]+>/g, '')).toContain('Build 3D set · Sends: Main picture + description');
        await A.buildLocationSet({ locationId: 'loc-hall' });
        await A.waitForLocationSet('loc-hall');
        const ready = renderToStaticMarkup(<LocationSetLineView view={A.readLocationSet('loc-hall')} onBuild={() => {}} onRebuild={() => {}} />);
        expect(ready).toContain('3D set ready');
        expect(ready).toContain('href="https://marble.worldlabs.ai/world/w-1"');
        expect(ready).toContain('Open in Marble');
        expect(ready).toContain('Rebuild');
        expect(ready).not.toMatch(/credit|\$/i);                               // cost only in Settings → Usage
    });
});

describe('AD tool and button call the SAME function', () => {
    it('buildLocationSet3D runs buildLocationSet (by name → id) and reads the saved build back', async () => {
        const spy = vi.spyOn(A, 'buildLocationSet');
        const r = await T.buildLocationSet3D.run({ location: 'Concert Hall' });
        expect(spy).toHaveBeenCalledWith({ locationId: 'loc-hall', rebuild: false });
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/Started the 3D set of INT\. CONCERT HALL \(from Main picture \+ description\)/);
        expect(loc().set3d?.operationId).toBe('op-1');
        await A.waitForLocationSet('loc-hall');
        const read = await T.readLocationSet3D.run({ location: 'loc-hall' });
        // t_49edd6c1: this test's collider is not a real GLB → the room could not be measured, said loudly in the read-back
        expect(read.message).toMatch(/3D set ready — floor plan not measured: .*\. Sends: Main picture \+ description\..*Open in Marble/);
        spy.mockRestore();
    });
    it('is costly + self-checked; the read is look-only; both are in the AD catalog', () => {
        expect(T.buildLocationSet3D.classification).toBe('costly');
        expect(CONFIRMS.buildLocationSet3D).toBeTruthy();
        expect(LOOK_ONLY_TOOLS.has('readLocationSet3D')).toBe(true);
        expect(T.AD_COVERAGE_TOOLS.map((t) => t.key)).toEqual(expect.arrayContaining(['buildLocationSet3D', 'readLocationSet3D']));
    });
    it('the AD tool reports a missing key loudly (ok: false)', async () => {
        keys = {};
        const r = await T.buildLocationSet3D.run({ location: 'loc-hall' });
        expect(r).toMatchObject({ ok: false, message: 'Add your World Labs key in Settings → Keys' });
    });
});

describe('t_9d12e52e: the line sits right under a location\'s Main picture', () => {
    it('renders under the Main picture of a location, never for a character or prop', () => {
        const html = renderToStaticMarkup(<MainPictureSetLine type="location" entityId="loc-hall" />);
        expect(html).toContain('data-main-set-line="loc-hall"');
        // (the inner LocationSetLine reads the store via a server snapshot = empty under renderToStaticMarkup;
        //  its words are covered by the LocationSetLineView tests above)
        expect(html).toContain('overflow-wrap:anywhere');                       // wraps inside the 150px card
        expect(html).toContain('w-full min-w-0');
        expect(renderToStaticMarkup(<MainPictureSetLine type="character" entityId="loc-hall" />)).toBe('');
        expect(renderToStaticMarkup(<MainPictureSetLine type="prop" entityId="loc-hall" />)).toBe('');
    });
    it('BibleStudio puts it inside the Main slot, right after the Main card; the 4-sides panel is gone (t_673ac818)', () => {
        const studio = readFileSync(resolve(__dirname, '../components/bible/BibleStudio.tsx'), 'utf8');
        const main = studio.indexOf('bdp-look-card bdp-look-card--main');
        const line = studio.indexOf('<MainPictureSetLine type={placeholderType} entityId={entityId} />');
        const firstLook = studio.indexOf('{ordered.map(look =>');
        expect(main).toBeGreaterThan(0);
        expect(line).toBeGreaterThan(main);
        expect(line).toBeLessThan(firstLook);
        expect(studio).not.toMatch(/LocationSidesPanel|>Sides</);
        expect(existsSync(resolve(__dirname, '../components/bible/LocationSidesPanel.tsx'))).toBe(false);
    });
});
