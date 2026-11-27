/* ═══════════════════════════════════════════════════════════════
   LOCK · BIBLE + PICTURE NOTES SAVE DURABLY (house law, 2026-11-26) — docs/ad/bible-doors.md Contradictions 1–3.
   a · place Extras + prop Visual Details / Significance / Current State are SAVED (bible-actions) and read back
       (project-bible-adapter) — '' clears, other fields kept.
   b · the prop reference photo = putMediaToBin + a MediaKey (media.referenceRef); a data:/blob: value is refused.
   c · a place's AND a prop's main-picture tool result → persistBibleImage → a new version, the old one kept.
   d · a picture note on a scene header = putMediaToBin + MediaKey (imageRef); nothing data:/blob: in the project.
   e · a failed Bin save is loud and saves nothing.
   f · static scan: no readAsDataURL result reaches the Bible boxes / saved notes.
   ═══════════════════════════════════════════════════════════════ */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useProjectStore } from '@/stores/project-store';
import { createProject, type BibleEntity } from '@/lib/schema';
import * as BA from '@/lib/bible-actions';
import { bibleEntitiesToProductionBibles } from '@/lib/project-bible-adapter';
import { persistBibleImage } from '@/lib/bible-media';
import { setSceneNotes, addPictureNote, sceneNotesOf } from '@/lib/storyboard-doors';
import { useBibleStore } from '@/stores/bible-store';

vi.mock('@/hooks/use-app-toast', () => ({ appToast: { error: vi.fn(), warning: vi.fn(), success: vi.fn() } }));
const binFail = { on: false };
vi.mock('@/lib/bin-media', async (orig) => {
    const real = await orig<typeof import('@/lib/bin-media')>();
    return { ...real, putMediaToBin: vi.fn((...a: Parameters<typeof real.putMediaToBin>) => (binFail.on ? Promise.reject(new Error('the Bin is full')) : real.putMediaToBin(...a))) };
});

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const PID = '5fd8b167-e578-4a72-aaaa-0000000000d5';
const ent = (id: string) => useProjectStore.getState().project!.bibleEntities.find((e) => e.id === id)!;
const temp = /^(data:|blob:)/;
const dataUrl = (seed: number) => `data:image/png;base64,${Buffer.from(new Uint8Array(4000).map((_, i) => (i * seed) % 251)).toString('base64')}`;

beforeEach(() => {
    binFail.on = false;
    const base = { shotIds: [], source: 'user', createdAt: 1, updatedAt: 1, description: '' };
    useProjectStore.setState({ project: { ...createProject('t'), id: PID, binAssets: [],
        scenes: [{ id: 's1', heading: 'INT. DINER', location: 'Diner', timeOfDay: 'NIGHT', characterIds: [], order: 0 }] as never,
        bibleEntities: [
            { ...base, id: 'loc1', type: 'location', name: 'Diner', description: 'booths, neon', atmosphere: 'Night' },
            { ...base, id: 'obj1', type: 'object', name: 'Lighter', description: 'brass' },
        ] as BibleEntity[] } });
});

describe('a · the four boxes keep their words', () => {
    it('updateLocation saves extras; updateObject saves visualDetails / significance / currentState; the read-back shows them', () => {
        BA.updateLocation('loc1', { extras: 'two truckers at the counter' });
        BA.updateObject('obj1', { visualDetails: 'dented lid', significance: "her father's", currentState: 'empty' });
        // "reload": rebuild the Bible view from the saved project only (a JSON round-trip = what the cloud keeps)
        const saved = JSON.parse(JSON.stringify(useProjectStore.getState().project!.bibleEntities)) as BibleEntity[];
        const b = bibleEntitiesToProductionBibles(saved);
        expect(b.locations[0].extras).toBe('two truckers at the counter');
        expect(b.objects[0]).toMatchObject({ visualDetails: 'dented lid', significance: "her father's", currentState: 'empty' });
        // other fields untouched
        expect(ent('loc1').description).toBe('booths, neon');
        expect(ent('obj1').description).toBe('brass');
    });
    it("'' clears a field (saved), the others stay", () => {
        BA.updateObject('obj1', { visualDetails: 'dented lid', significance: 'x' });
        BA.updateObject('obj1', { visualDetails: '' });
        expect(ent('obj1').visualDetails).toBe('');
        expect(ent('obj1').significance).toBe('x');
    });
    it('the legacy bible-store writer (VisualBiblePanel) lands on the SAME fields', () => {
        useBibleStore.getState().updateObjectBible('obj1', { significance: 'a gift' });
        useBibleStore.getState().updateLocationBible('loc1', { extras: 'a cook' });
        expect(ent('obj1').significance).toBe('a gift');
        expect(ent('loc1').extras).toBe('a cook');
    });
});

describe('b · prop reference photo = a Bin key', () => {
    it('a MediaKey is saved on media.referenceRef and read back; ✕ removes it; a data:/blob: value is refused', () => {
        const key = `bible-ref:${PID}:obj1:ref-1`;
        BA.updateObject('obj1', { referenceImageUrl: key });
        expect(ent('obj1').media?.referenceRef).toBe(key);
        expect(bibleEntitiesToProductionBibles([ent('obj1')]).objects[0].referenceImageUrl).toBe(key);
        expect(() => BA.updateObject('obj1', { referenceImageUrl: dataUrl(1) })).toThrow(/saved to the Bin first/);
        expect(() => BA.updateObject('obj1', { referenceImageUrl: 'blob:x' })).toThrow(/saved to the Bin first/);
        expect(ent('obj1').media?.referenceRef).toBe(key);
        BA.updateObject('obj1', { referenceImageUrl: undefined });
        expect(ent('obj1').media?.referenceRef).toBeUndefined();
    });
    it("the button copies the location reference-photo pattern (putMediaToBin + MediaKey.bibleReference → the KEY)", () => {
        const bs = src('src/components/bible/BibleStudio.tsx');
        const block = bs.slice(bs.indexOf('Upload prop reference photo') - 1800, bs.indexOf('Upload prop reference photo'));
        expect(block).toMatch(/MediaKey\.bibleReference\(pid, `\$\{entityId\}:ref-/);
        expect(block).toMatch(/await putMediaToBin\(file, \{ mediaKey, type: 'bible'/);
        expect(block).toMatch(/updateObjectBible\(entityId, \{ referenceImageUrl: mediaKey \}\)/);
        expect(block).toMatch(/appToast\.error\(`Couldn't save the prop reference photo/);
        expect(block).not.toMatch(/readAsDataURL/);
    });
});

describe('c · place AND prop main-picture tool → persistBibleImage → a new version, old kept', () => {
    it.each(['location', 'object'] as const)('%s', async (kind) => {
        const id = kind === 'location' ? 'loc1' : 'obj1';
        expect(await persistBibleImage(kind, id, dataUrl(3))).toBe(true);
        const first = ent(id).media!.imageRef!;
        expect(first).toMatch(/^bible-img:/);
        expect(await persistBibleImage(kind, id, dataUrl(7))).toBe(true);
        expect(ent(id).media!.imageRef).toMatch(/^bible-img:/);
        expect(ent(id).media!.imageRef).not.toBe(first);
        expect(ent(id).media!.imageVersions).toContain(first);
        expect(ent(id).media!.pictureVersions?.length).toBe(2);
    });
    it('the lightbox editor and the detail panel editor both call persistBibleImage (no updateX({ imageUrl }) door)', () => {
        const bs = src('src/components/bible/BibleStudio.tsx');
        expect(bs).toMatch(/onResult=\{\(newUrl, meta\) => \{\s*\/\/[^\n]*\n\s*if \(selectedCard\) void persistBibleImage\(selectedCard\.type, selectedCard\.id, newUrl, meta\)/);
        expect(bs).toMatch(/onSetEntityImage=\{\(type, id, dataUrl, meta\) => \{ void persistBibleImage\(type, id, dataUrl, meta\); \}\}/);
        expect(bs).not.toMatch(/onResult=\{[^}]*update(Location|Object)Bible\([^)]*imageUrl/);
    });
});

describe('d · picture notes are saved by Bin key', () => {
    it('addPictureNote → putMediaToBin + imageRef; setSceneNotes keeps it; nothing data:/blob: in the project', async () => {
        setSceneNotes('s1', [{ id: 'n1', text: 'look at this' }]);
        const note = await addPictureNote('s1', new Blob([new Uint8Array(500).fill(9)], { type: 'image/png' }), 'neon sign');
        expect(note.imageRef).toBe(`scene-note:${PID}:s1:${note.id}`);
        expect(useProjectStore.getState().project!.binAssets.some((a) => a.mediaKey === note.imageRef)).toBe(true);
        // the header edits the words → the picture stays, found by id
        setSceneNotes('s1', sceneNotesOf('s1').map((n) => (n.id === note.id ? { ...n, text: 'the sign' } : n)));
        expect(sceneNotesOf('s1')).toEqual([{ id: 'n1', text: 'look at this' }, { id: note.id, text: 'the sign', imageRef: note.imageRef }]);
        // an old data: picture note (display only) is never written
        setSceneNotes('s1', [...sceneNotesOf('s1'), { id: 'old', text: 'old', imageUrl: dataUrl(2) }]);
        expect(JSON.stringify(useProjectStore.getState().project!.scenes)).not.toMatch(/data:|blob:/);
        expect(() => setSceneNotes('s1', [{ id: 'x', text: 'x', imageRef: 'blob:x' }])).toThrow(/not saved to the Bin/);
    });
});

describe('e · a failed Bin save is loud and saves nothing', () => {
    it('addPictureNote throws in plain words and adds no note', async () => {
        binFail.on = true;
        await expect(addPictureNote('s1', new Blob(['x']), 'n')).rejects.toThrow('the Bin is full');
        expect(sceneNotesOf('s1')).toEqual([]);
    });
    it('the header drop and the prop photo show appToast.error on a failure (no data: fallback)', () => {
        const sh = src('src/components/vpb/SceneHeader.tsx');
        expect(sh).toMatch(/await addPictureNote\(scene\.id, file,[^\n]*\n\s*catch \(err\) \{ appToast\.error\(`Couldn't save the picture note/);
        expect(sh).not.toMatch(/readAsDataURL/);
    });
});

describe('f · static scan', () => {
    it('BibleStudio: no readAsDataURL result is passed to updateObjectBible / updateLocationBible', () => {
        const bs = src('src/components/bible/BibleStudio.tsx');
        expect(bs).not.toMatch(/onload = [^\n]*update(Object|Location)Bible\(/);
        expect(bs).not.toMatch(/referenceImageUrls?: (ev|e)\.target\?\.result/);
    });
    it('storyboard-doors / VisualPromptBuilder: no saved note carries an imageUrl; no session picture-note store', () => {
        const sd = src('src/lib/storyboard-doors.ts');
        expect(sd).toMatch(/n\.imageRef \? \{ id: n\.id, text: n\.text, imageRef: n\.imageRef \} : \{ id: n\.id, text: n\.text \}/);
        expect(src('src/components/VisualPromptBuilder.tsx')).not.toMatch(/sessionPictureNotes/);
    });
});
