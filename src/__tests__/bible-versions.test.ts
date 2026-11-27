/* BIBLE CARD VERSIONS (owner 2026-11-26) — "What used this coat?"
   The pure module (lib/bible-versions), the save door (persistBibleImage), a make through the real ref resolver,
   and usedIn (current / older / not recorded, shot labels by id). */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi } from 'vitest';
import type { BibleEntity, ShotRow, Project } from '@/lib/schema';
import { createProject } from '@/lib/schema';
import { versionsOf, currentVersionOf, addVersion, setActiveVersion, madeWithVersions, usedIn, usedInLine, olderPictureNote } from '@/lib/bible-versions';
import { parseBindAndResolve } from '@/lib/shot-ref-resolver';
import { useProjectStore } from '@/stores/project-store';
import { persistBibleImage } from '@/lib/bible-media';

vi.mock('@/hooks/use-app-toast', () => ({ appToast: { error: vi.fn(), warning: vi.fn(), success: vi.fn() } }));

const leo = (media: BibleEntity['media'] = {}): BibleEntity => ({ id: 'leo', type: 'character', name: 'Leo', shotIds: [], source: 'user', createdAt: 1, updatedAt: 5, media } as unknown as BibleEntity);

describe('versionsOf / currentVersionOf — old entries are read, never rewritten', () => {
    it('an old entry with only an imageRef reads as v1 (nothing is written back)', () => {
        const e = leo({ imageRef: 'k1' });
        expect(versionsOf(e)).toEqual([{ v: 1, mediaKey: 'k1', madeAt: 5 }]);
        expect(currentVersionOf(e)?.v).toBe(1);
        expect(e.media?.pictureVersions).toBeUndefined();
    });
    it('an old entry with older takes reads them first, the current one last', () => {
        const e = leo({ imageRef: 'k3', imageVersions: ['k1', 'k2'], imageVersionMeta: [{ ref: 'k1', generatedAt: 100 }] });
        expect(versionsOf(e).map((x) => [x.v, x.mediaKey])).toEqual([[1, 'k1'], [2, 'k2'], [3, 'k3']]);
        expect(versionsOf(e)[0].madeAt).toBe(100);
        expect(currentVersionOf(e)?.v).toBe(3);
    });
    it('no picture = no versions', () => {
        expect(versionsOf(leo())).toEqual([]);
        expect(currentVersionOf(leo())).toBeNull();
    });
});

describe('addVersion / setActiveVersion', () => {
    it('a new picture is the next number and becomes the card picture', () => {
        const p = addVersion(leo({ imageRef: 'k1' }), 'k2', 200, 'Make its picture');
        expect(p.pictureVersions.map((x) => x.v)).toEqual([1, 2]);
        expect(p.pictureVersions[1]).toEqual({ v: 2, mediaKey: 'k2', madeAt: 200, tool: 'Make its picture' });
        expect(p.imageRef).toBe('k2');
        expect(p.imageVersions).toEqual(['k1']);
    });
    it('the same key again adds nothing', () => {
        const e = leo({ imageRef: 'k2', pictureVersions: [{ v: 1, mediaKey: 'k1', madeAt: 1 }, { v: 2, mediaKey: 'k2', madeAt: 2 }] });
        expect(addVersion(e, 'k1', 9).pictureVersions).toHaveLength(2);
    });
    it('going back to v1 keeps every version and its number; imageRef = v1', () => {
        const e = leo({ imageRef: 'k2', imageVersions: ['k1'], pictureVersions: [{ v: 1, mediaKey: 'k1', madeAt: 1 }, { v: 2, mediaKey: 'k2', madeAt: 2 }] });
        const r = setActiveVersion(e, 1);
        if ('error' in r) throw new Error(r.error);
        expect(r.imageRef).toBe('k1');
        expect(r.pictureVersions.map((x) => [x.v, x.mediaKey])).toEqual([[1, 'k1'], [2, 'k2']]);
        expect(r.imageVersions).toEqual(['k2']);
    });
    it('an unknown version is refused in plain words', () => {
        const r = setActiveVersion(leo({ imageRef: 'k1' }), 7);
        expect('error' in r && r.error).toMatch(/Leo has no version 7 \(it has v1\)/);
    });
});

describe('persistBibleImage (the ONE save door) keeps the versions list', () => {
    const P = '5fd8b167-e578-4a72-aaaa-0000000000ab';
    const dataUrl = (seed: number) => `data:image/jpeg;base64,${Buffer.from(new Uint8Array(30_000).map((_, i) => (i * seed) % 251)).toString('base64')}`;
    it('two made pictures = v1, v2; picking the first again keeps both numbers', async () => {
        useProjectStore.setState({ project: { ...createProject('t'), id: P, binAssets: [], bibleEntities: [leo()] } });
        const ent = () => useProjectStore.getState().project!.bibleEntities[0];
        expect(await persistBibleImage('character', 'leo', dataUrl(3))).toBe(true);
        expect(await persistBibleImage('character', 'leo', dataUrl(7))).toBe(true);
        expect(versionsOf(ent()).map((v) => v.v)).toEqual([1, 2]);
        expect(currentVersionOf(ent())?.v).toBe(2);
        const first = versionsOf(ent())[0].mediaKey;
        const { setCachedMediaUrl } = await import('@/lib/media-url-cache');
        setCachedMediaUrl(first, 'blob:first');
        expect(await persistBibleImage('character', 'leo', 'blob:first', { isSelection: true })).toBe(true);
        expect(currentVersionOf(ent())?.v).toBe(1);
        expect(versionsOf(ent()).map((v) => v.v)).toEqual([1, 2]);
        expect(ent().media?.imageRef).toBe(first);
    });
});

/* ── shots ── */
const scene = (id: string, order: number) => ({ id, heading: `INT. ${id}`, location: id, timeOfDay: 'DAY', characterIds: [], order } as never);
const shot = (id: string, sceneId: string, order: number, take?: { ref: string; entityVersions?: unknown }): ShotRow => ({
    id, sceneId, order, characterIds: ['leo'], subjectDescription: '@Leo walks', media: take ? { imageRef: take.ref, imageVersionMeta: [{ ref: take.ref, generatedAt: 1, ...(take.entityVersions ? { entityVersions: take.entityVersions } : {}) }] } : undefined,
} as unknown as ShotRow);

describe('a make records the version (through the real ref resolver)', () => {
    it('records the card\'s active version at make time; a later switch does not rewrite it', () => {
        const ents = [leo({ imageRef: 'k2', pictureVersions: [{ v: 1, mediaKey: 'k1', madeAt: 1 }, { v: 2, mediaKey: 'k2', madeAt: 2 }] })];
        const s = { ...shot('s1', 'a', 0), characterIds: [] } as ShotRow; // bound only by its @mention
        const { bindings } = parseBindAndResolve(s, ents, 'p');
        const rec = madeWithVersions(ents, bindings);
        expect(rec).toEqual([{ entityId: 'leo', slot: 'main', version: 2, mediaKey: 'k2' }]);
        // the director goes back to v1 later — the record made before stays v2
        const r = setActiveVersion(ents[0], 1);
        if ('error' in r) throw new Error(r.error);
        ents[0] = { ...ents[0], media: { ...ents[0].media, ...r } };
        expect(rec[0].version).toBe(2);
        expect(madeWithVersions(ents, bindings)[0].version).toBe(1);
    });
    it('an entry with no picture records nothing', () => {
        expect(madeWithVersions([leo()], { characterIds: ['leo'] })).toEqual([]);
    });
});

describe('usedIn(project, entityId) — labels by id, never position', () => {
    const v = (version: number, mediaKey: string) => [{ entityId: 'leo', slot: 'main', version, mediaKey }];
    const project = (): Project => ({
        ...createProject('t'), id: 'p',
        scenes: [scene('b', 1), scene('a', 0)],
        bibleEntities: [leo({ imageRef: 'k2', pictureVersions: [{ v: 1, mediaKey: 'k1', madeAt: 1 }, { v: 2, mediaKey: 'k2', madeAt: 2 }] })],
        shotRows: [
            shot('s-2c', 'b', 2, { ref: 't1', entityVersions: v(1, 'k1') }),  // 2C — older
            shot('s-1a', 'a', 0, { ref: 't2', entityVersions: v(2, 'k2') }),  // 1A — current
            shot('s-1b', 'a', 1, { ref: 't3' }),                               // 1B — made before versions were recorded
            shot('s-2a', 'b', 0),                                              // 2A — no picture yet: not "used"
            shot('s-2b', 'b', 1, { ref: 't4', entityVersions: v(2, 'k2') }),  // 2B — current
            shot('s-2d', 'b', 3, { ref: 't5', entityVersions: [] }),          // 2D — recorded, made before Leo had a picture: not "used"
        ],
    });
    it('splits current / older / not recorded with the board codes', () => {
        const u = usedIn(project(), 'leo');
        expect(u.total).toBe(4);
        expect(u.onCurrent.map((x) => x.label)).toEqual(['1A', '2B']);
        expect(u.onOlder).toEqual([{ id: 's-2c', label: '2C', version: 1 }]);
        expect(u.notRecorded.map((x) => x.label)).toEqual(['1B']);
    });
    it('the card line says it in plain words', () => {
        expect(usedInLine(usedIn(project(), 'leo'))).toBe('Used in 4 shots — 2 on this version, 1 on an older one (2C) · 1 made before versions were recorded');
    });
    it('after going back to v1, the shots made on v2 read as older', () => {
        const p = project();
        const r = setActiveVersion(p.bibleEntities[0], 1);
        if ('error' in r) throw new Error(r.error);
        p.bibleEntities[0] = { ...p.bibleEntities[0], media: { ...p.bibleEntities[0].media, ...r } };
        const u = usedIn(p, 'leo');
        expect(u.onCurrent.map((x) => x.label)).toEqual(['2C']);
        expect(u.onOlder.map((x) => [x.label, x.version])).toEqual([['1A', 2], ['2B', 2]]);
    });
    it('a shot on an older picture gets a quiet note on its Storyboard card; others none', () => {
        expect(olderPictureNote(project(), 's-2c')).toBe('made with an older Leo picture');
        expect(olderPictureNote(project(), 's-1a')).toBeNull();
        expect(olderPictureNote(project(), 's-1b')).toBeNull();
    });
    it('nothing used = a plain line', () => {
        const p = project(); p.shotRows = [];
        expect(usedInLine(usedIn(p, 'leo'))).toBe('Not used in any shot yet');
    });
});
