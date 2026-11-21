// @vitest-environment jsdom
/* AD HOLES group F (owner plan 2026-11-13, the LAST blocking holes): only things that CHANGE the film unasked or break a
   house law. One guard per hole — each fails if the old cause comes back.
   Evidence: handoffs/ad-retest-step2-2026-11-13.md "## Final check after ad-holes-e". */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@/lib/media-url-cache', async (orig) => ({
    ...(await orig<typeof import('@/lib/media-url-cache')>()),
    resolveMediaUrl: async (k: string) => `resolved:${k}`,
}));

import { getADTool } from '@/lib/assistant-director/ad-tools';
import { confirmChange, NAMED_ONLY, wideScope, shotKindDrift } from '@/lib/assistant-director/ad-change-check';
import { unasked, idsIn } from '@/lib/assistant-director/ad-world';
import { unlinkAsked } from '@/lib/assistant-director/ad-read-back-kit';
import { chainCameraMoveOp, unchainOp, setCameraMoveOp, type SceneCoverage } from '@/lib/coverage';
import { pinKindOnCut, resolveJob, canvasFieldsFromWires, type Segment } from '@/lib/segments';
import { durableJSON } from '@/lib/repository';
import { refImageUrl } from '@/lib/shot-ref-resolver';
import { whyThisShot } from '@/lib/coverage/shot-truth';
import { useProjectStore } from '@/stores/project-store';
import { HALL, SETUP_1A, SETUP_1B, SETUP_1C } from './coverage-fixture';

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

/* ── H-RT-27: link / unlink a NAMED pair ── */
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });
function cov(): SceneCoverage {
    return {
        sceneId: 'scene-1', floorPlan: { ...HALL },
        setups: [SETUP_1A, SETUP_1B, SETUP_1C].map((s) => ({ ...s })),
        lines: [
            { id: 'l1', sceneId: 'scene-1', setupId: 's1a', size: 'WS', start: at('a1'), end: at('a1'), status: 'approved' },
            { id: 'l2', sceneId: 'scene-1', setupId: 's1b', size: 'MS', start: at('a2'), end: at('a2'), status: 'approved' },
            { id: 'l3', sceneId: 'scene-1', setupId: 's1c', size: 'CU', start: at('d1'), end: at('d1'), status: 'approved' },
        ],
        actorPositions: Object.fromEntries(HALL.actors.map((a) => [a.id, { ...a }])),
    };
}
const POSE = (x: number, y: number) => ({ x, y, aim: { x: 20, y: 13.5 } });
const push = (c: SceneCoverage, id: string) => setCameraMoveOp(c, id, { start: POSE(20, 25), end: POSE(20, 18), path: 'straight' });
const S = 'scene-1';
const key = (L: string) => `project.coverage{${S}}.cameraMoves{${L}}`;
const j = (v: unknown) => (v === undefined ? undefined : JSON.stringify(v));
const withCov = (c: SceneCoverage) => useProjectStore.setState({ project: { ...(useProjectStore.getState().project ?? {}), id: 'p-f', shotRows: [], scenes: [], coverage: { [S]: c } } as never });

describe('H-RT-27 a named pair is linked / unlinked by chainCameraMoves; an unlink never links', () => {
    it('tool text: chainCameraMoves owns named pairs (with unlink); linkShotToNextShot only for "the next shot"', () => {
        const chain = getADTool('chainCameraMoves')!, next = getADTool('linkShotToNextShot')!;
        expect(chain.params.map((p) => p.id)).toEqual(expect.arrayContaining(['from', 'to', 'unlink']));
        expect(chain.description).toMatch(/Starts: —/);
        expect(chain.description).toMatch(/linkShotToNextShot only when they say "the next shot"/);
        expect(next.description).toMatch(/use chainCameraMoves instead/);
    });
    it('the unlink is the camera card\'s own door (unchainShotCameraMove) — one action, every door', () => {
        const t = src('src/lib/assistant-director/ad-coverage-tools.ts');
        const body = t.slice(t.indexOf('export const chainCameraMoves'), t.indexOf('export const linkShotToNextShot'));
        expect(body).toMatch(/d\.unchainShotCameraMove\(sceneId, to\)/);
    });
    it('an unlink flag in any spelling unlinks; only a plain "no" may link', () => {
        for (const v of [true, 'true', 'True', 'yes', 1, '1']) expect(unlinkAsked(v)).toBe(true);
        for (const v of [undefined, null, false, 'false', 'no', '']) expect(unlinkAsked(v)).toBe(false);
    });
    it('change check: the ASKED link is not "Not asked for"; another link that points at a named shot IS', () => {
        const base = push(push(cov(), 'l2'), 'l3');
        const asked = chainCameraMoveOp(base, 'l2', 'l3');
        const other = chainCameraMoveOp(asked, 'l2', 'l1');
        const changes = [
            { key: key('l3'), before: j(base.cameraMoves!.l3), after: j(asked.cameraMoves!.l3) },
            // 1A had its own move and now continues from the named 1B (the H-RT-27 re-link) — a change, not the asked one
            { key: key('l1'), before: j({ end: POSE(1, 1), path: 'straight' }), after: j(other.cameraMoves!.l1) },
        ];
        const args = { scene: S, from: '1B', to: '1C' }, data = { sceneId: S, lineId: 'l3', from: 'l2', to: 'l3', linked: true };
        const named = new Set([...idsIn(args, data), 'l2']);   // even with the "from" shot named
        const out = unasked(changes, named, wideScope('chainCameraMoves', named), NAMED_ONLY.chainCameraMoves).map((c) => c.key);
        expect(out).toEqual([key('l1')]);
        expect(NAMED_ONLY.linkShotToNextShot).toBeTruthy();
    });
    it('unlink read-back: says the camera is back and where it stands; FAILS when the unlink made a link', async () => {
        const linked = chainCameraMoveOp(push(cov(), 'l2'), 'l2', 'l1');
        const freed = unchainOp(linked, 'l1').cov;
        withCov(freed);
        const res = { ok: true, message: 'Unlinked.', data: { sceneId: S, lineId: 'l1', to: 'l1', freed: 'l1', restored: true, linked: false } };
        const good = await confirmChange('chainCameraMoves', { to: '1A', unlink: true }, res,
            { changes: [{ key: key('l1'), before: j(linked.cameraMoves!.l1) }] });
        expect(good.ok).toBe(true);
        expect(good.message).toMatch(/back to what it was before the link: it holds still at its own spot/);
        const bad = chainCameraMoveOp(freed, 'l2', 'l3');
        withCov(bad);
        const r = await confirmChange('chainCameraMoves', { to: '1A', unlink: true }, res,
            { changes: [{ key: key('l1'), before: j(linked.cameraMoves!.l1) }, { key: key('l3'), after: j(bad.cameraMoves!.l3) }] });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/MADE a link/);
    });
});

/* ── H-RT-28: a cut never changes the shot's kind — one path for every cut ── */
describe('H-RT-28 a picture cable cut keeps the shot\'s engine and length (kind: owner GO 2026-11-14 — it goes back)', () => {
    const seg = (o: Partial<Segment>) => ({ id: 'c', job: 'image-to-video', clipId: 'clip-c', firstKey: 'k', modelPick: 'fal|ltx', duration: 6, start: 11, source: { kind: 'prompt' }, ...o }) as Segment;
    it('pinKindOnCut pins a derived video kind; a picked or non-derived kind needs no pin', () => {
        expect(pinKindOnCut(seg({}))).toEqual({ job: 'image-to-video', jobPicked: true });
        expect(pinKindOnCut(seg({ jobPicked: true }))).toBeNull();
        expect(pinKindOnCut(seg({ job: 'extend-video' as never }))).toBeNull();
    });
    it('after the pin the wiring pass keeps Image to Video with no picture wired', () => {
        const cut = { ...seg({ firstKey: undefined }), ...pinKindOnCut(seg({}))! };
        expect(resolveJob(cut, {})).toBe('image-to-video');
        expect(canvasFieldsFromWires(cut, {}).job).toBe('image-to-video');
        expect(resolveJob(seg({ firstKey: undefined }), {})).toBe('text-to-video');   // the old cause, unpinned
    });
    // owner GO 2026-11-14 supersedes the KIND pin (LOCKS "Removed"): the cut path no longer pins — the wiring pass
    // re-derives the mode on the SAME model (shot-mode-follows-inputs-lock pins that).
    it('the canvas\'s ONE cut path no longer pins the kind (removing an input goes back)', () => {
        const g = src('src/components/vpb/MuybridgeNodeGraph.tsx');
        const body = g.slice(g.indexOf('const handleEdgesChange = useCallback'), g.indexOf('const handleEdgesChangeRef'));
        expect(body.indexOf('pinKindOnCut(seg)')).toBe(-1);
    });
    it('disconnectNodes names the shot and its read-back FAILS on a kind / engine / length change', async () => {
        const before = j(seg({})), after = j(seg({ job: 'text-to-video', firstKey: undefined }));
        expect(shotKindDrift({ changes: [{ key: 'segments[c]', before, after }] }, 'c')).toBe('');   // kind re-derives (owner GO 2026-11-14)
        expect(shotKindDrift({ changes: [{ key: 'segments[c]', before, after: j(seg({ modelPick: 'fal|kling' })) }] }, 'c')).toBe('engine');
        expect(shotKindDrift({ changes: [{ key: 'segments[c]', before, after: j(seg({ duration: 9 })) }] }, 'c')).toBe('length');
        expect(shotKindDrift({ changes: [{ key: 'segments[c]', before, after: j(seg({ firstKey: undefined, jobPicked: true })) }] }, 'c')).toBe('');
        expect(src('src/lib/assistant-director/ad-muybridge-tools.ts')).toMatch(/b\.startsWith\('segment-'\) \? b\.slice\('segment-'\.length\)/);
    });
});

/* ── DURABLE MEDIA: a saved project holds no blob: URL ── */
describe('durable media: a saved project contains no "blob:" anywhere', () => {
    it('durableJSON drops every blob: string (fields → "", lists → dropped) and keeps the mediaKey', () => {
        const project = { id: 'p', shotRows: [{ id: 'r', referenceImageUrls: ['blob:http://x/1', 'img:k'], resolvedRefs: {
            characters: [{ entityId: 'maya', name: 'Maya', imageUrl: 'blob:http://localhost:3000/abc', mediaKey: 'bible-img:p:maya' }], locations: [], objects: [] } }] };
        const out = durableJSON(project);
        expect(out).not.toMatch(/blob:/);
        const back = JSON.parse(out);
        expect(back.shotRows[0].resolvedRefs.characters[0]).toEqual({ entityId: 'maya', name: 'Maya', imageUrl: '', mediaKey: 'bible-img:p:maya' });
        expect(back.shotRows[0].referenceImageUrls).toEqual(['img:k']);
    });
    it('every local save (IndexedDB, localStorage, restore point) writes through durableJSON', () => {
        const idb = src('src/lib/idb-repository.ts'), local = src('src/lib/local-repository.ts');
        expect(idb).toMatch(/put\(durableJSON\(project\), project\.id\)/);
        expect(idb).toMatch(/put\(JSON\.parse\(durableJSON\(point\)\)\)/);
        expect(local).toMatch(/setItem\(key, durableJSON\(project\)\)/);
        expect(idb).not.toMatch(/JSON\.stringify\(project\)/);
    });
    it('a saved ref with no URL is resolved from its mediaKey at read time', async () => {
        expect(await refImageUrl({ imageUrl: '', mediaKey: 'bible-img:p:maya' })).toBe('resolved:bible-img:p:maya');
        expect(await refImageUrl({ imageUrl: 'data:x' })).toBe('data:x');
        expect(src('src/hooks/use-vpb-generation.ts')).toMatch(/dataUrl: await refImageUrl\(r\)/);
    });
});

/* ── H-RT-29 + the 2B row label ── */
describe('H-RT-29 the continuity look runs on the cards that HAVE pictures; the row says the saved size', () => {
    it('bibleStatus lookAtAll text: runs on cards with a picture, no "set must be complete" rule', () => {
        const p = getADTool('bibleStatus')!.params.find((x) => x.id === 'lookAtAll')!;
        expect(p.description).toMatch(/runs on the cards that HAVE a picture/);
        expect(p.description).toMatch(/There is NO "the set must be complete" rule/);
    });
    it('a shot row saved Full on a wide margin line says "Full:", never "Wide:" next to "Size: Full"', () => {
        const c = cov();
        expect(whyThisShot(c, 'l1', [], () => undefined, 'FS')).toBe('Full: shows the room and everyone in it.');
        expect(whyThisShot(c, 'l1', [], () => undefined, 'WS')).toBe('Wide: shows the room and everyone in it.');
    });
});
