import { describe, it, expect } from 'vitest';
import type { BibleEntity, ShotRow } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { emptyBoard, addLook, wear, splitScene, addItem, makeItem, togglePick, type DeptBoard } from '@/lib/department-board';
import { placeShots, shotBibleContext, shotReferenceKeys, characterPromptLine, chipSummary, shotCast, setCastChoice } from '@/lib/shot-bible-context';

const L = (id: string, type: string, text: string) => ({ id, type, text }) as unknown as ScreenplayLine;
const lines = [
    L('h1', 'scene-heading', 'INT. CRT - NIGHT'), L('a1', 'action', 'NOUS sits.'),
    L('h2', 'scene-heading', 'EXT. CITY - DAY'), L('a2', 'action', 'Montage.'), L('a3', 'action', 'More.'), L('a4', 'action', 'End.'),
];
const shot = (id: string, lineId: string | null, chars: string[] = ['nous']) =>
    ({ id, characterIds: chars, scriptSpans: lineId ? [{ lineId, start: 0, end: 3, quote: 'x' }] : [] }) as unknown as ShotRow;

function board(): DeptBoard {
    let b = emptyBoard();
    b = addLook(addLook(b, 'Pixel'), 'Flesh');
    const looks = b.columns.filter((c) => c.kind === 'look');
    const pixel = looks.find((c) => c.name === 'Pixel')!, flesh = looks.find((c) => c.name === 'Flesh')!;
    b = addItem(b, pixel.id, makeItem('note', { text: 'white tee, headphones' }));
    const img = makeItem('image', { mediaKey: 'mk-pixel' });
    b = addItem(b, pixel.id, img);
    b = togglePick(b, img.id);
    b = wear(b, pixel.id, ['sc1']);
    b = wear(b, flesh.id, ['sc2']);
    return b;
}
const nous = (b: DeptBoard) => ({
    id: 'nous', name: 'Nous', type: 'character',
    profile: { text: 'A girl who stepped out of an illustration.' },
    castRef: { actor: 'Ana', refs: [{ id: 'r1', mediaKey: 'mk-cast' }] },
    departments: { wardrobe: b },
}) as unknown as BibleEntity;

describe('shot-bible-context', () => {
    it('places shots in scenes by their script lines, in shot-list order', () => {
        const p = placeShots([shot('s1', 'a1'), shot('s2', 'a2'), shot('s3', 'a4'), shot('s4', null)], lines);
        expect(p.get('s1')).toMatchObject({ sceneKey: 'sc1', orderInScene: 0, shotsInScene: 1 });
        expect(p.get('s3')).toMatchObject({ sceneKey: 'sc2', orderInScene: 1, shotsInScene: 2 });
        expect(p.get('s4')).toEqual({});
    });

    it('a shot with no script-line link still finds its scene from its project scene (by heading)', () => {
        const scenes = [{ id: 'S-city', heading: 'EXT. CITY - DAY', order: 1 }, { id: 'S-crt', heading: 'INT. CRT - NIGHT', order: 0 }];
        const s = { id: 'u1', characterIds: [], scriptSpans: [], sceneId: 'S-city' } as unknown as ShotRow;
        expect(placeShots([s], lines, scenes).get('u1')).toMatchObject({ sceneKey: 'sc2' });
    });

    it('gives the look worn in that scene, with its ★ picture, notes, profile and cast (owner #16: one picture per character by default)', () => {
        const p = placeShots([shot('s1', 'a1')], lines);
        const ctx = shotBibleContext(shot('s1', 'a1'), p.get('s1')!, [nous(board())]);
        const c = ctx.characters[0];
        expect(c.profile).toMatch(/illustration/);
        expect(c.looks[0]).toMatchObject({ dept: 'wardrobe', name: 'Pixel', pickedMediaKey: 'mk-pixel', notes: 'white tee, headphones' });
        // owner #16: ONE picture by default (the worn look ★), not look + face + Cast
        expect(shotReferenceKeys(ctx).map((r) => r.mediaKey)).toEqual(['mk-pixel']);
        expect(characterPromptLine(c)).toBe('Nous: A girl who stepped out of an illustration. Wearing: white tee, headphones.');
        expect(chipSummary(c, ctx)).toContain('Wardrobe: Pixel (Sc 1)');
    });

    it('montage: shot order maps to slots a, b, c when the counts match', () => {
        let b = board();
        b = splitScene(b, 'sc2', 2);
        const pixel = b.columns.find((c) => c.name === 'Pixel')!;
        b = wear(b, pixel.id, ['sc2#1']); // shot b wears Pixel, a keeps Flesh
        const shots = [shot('s2', 'a2'), shot('s3', 'a3')];
        const p = placeShots(shots, lines);
        const a = shotBibleContext(shots[0], p.get('s2')!, [nous(b)]);
        const bb = shotBibleContext(shots[1], p.get('s3')!, [nous(b)]);
        expect(a.slot).toMatchObject({ letter: 'a', by: 'order' });
        expect(a.characters[0].looks[0].name).toBe('Flesh');
        expect(bb.slot).toMatchObject({ letter: 'b', by: 'order' });
        expect(bb.characters[0].looks[0].name).toBe('Pixel');
    });

    it('montage with a different shot count falls back to slot a — and says so', () => {
        const b = splitScene(board(), 'sc2', 3);
        const shots = [shot('s2', 'a2'), shot('s3', 'a3')];
        const p = placeShots(shots, lines);
        const ctx = shotBibleContext(shots[1], p.get('s3')!, [nous(b)]);
        expect(ctx.slot).toMatchObject({ letter: 'a', by: 'first' });
        expect(ctx.notes.join(' ')).toMatch(/split into 3 montage shots but has 2/);
    });

    it('who is in a shot: hand links + @mentions + names in its script lines; user removals stick; crowds skipped', () => {
        const ents = [
            { id: 'nous', name: 'Nous', type: 'character' },
            { id: 'hermes', name: 'Hermes', type: 'character' },
            { id: 'readers', name: 'Readers', type: 'character', isGroup: true },
            { id: 'lib', name: 'Library', type: 'location' },
        ] as unknown as BibleEntity[];
        const ls = [L('h', 'scene-heading', 'INT. LIBRARY'), L('x', 'action', 'NOUS watches HERMES pass the Readers.')];
        const base = { characterIds: [] as string[], action: 'Wide on @Library', sourceLineIds: ['x'] } as unknown as ShotRow;
        expect(shotCast(base, ls, ents).all).toEqual(['nous', 'hermes', 'lib']);
        expect(shotCast({ ...base, castExcludeIds: ['hermes'] } as ShotRow, ls, ents).all).toEqual(['nous', 'lib']);
        expect(shotCast({ ...base, characterIds: ['readers'] } as ShotRow, ls, ents).all).toEqual(['nous', 'hermes', 'readers', 'lib']);
        const ctx = shotBibleContext(base, {}, ents, shotCast(base, ls, ents).all);
        expect(ctx.characters.map((c) => c.name)).toEqual(['Nous', 'Hermes']);
    });

    it('is honest about unlinked shots and missing characters', () => {
        const ctx = shotBibleContext(shot('s4', null, ['nous', 'ghost']), {}, [nous(board())]);
        expect(ctx.characters[0].looks).toEqual([]);
        expect(ctx.notes.join(' ')).toMatch(/not linked to the script/);
        expect(ctx.notes.join(' ')).toMatch(/no longer in the Bible/);
    });

    it('v1.19 a shot can wear another look (this shot only) and choose exactly which pictures are sent (owner #16: one picture per character by default)', () => {
        // a 2D "Icon" look with its own ★ picture, beside Pixel (worn in Sc 1) and Flesh
        let b = board();
        b = addLook(b, 'Icon');
        const icon = b.columns.find((c) => c.name === 'Icon')!;
        const flat = makeItem('image', { mediaKey: 'mk-icon' });
        b = togglePick(addItem(b, icon.id, flat), flat.id);
        const ent = { ...nous(b), imageUrl: 'data:image/png;base64,AA' } as unknown as BibleEntity;
        const p = placeShots([shot('s1', 'a1')], lines).get('s1')!;

        // default: follows the scene (Pixel) and sends ONLY Pixel ★ (owner #16: fewest files)
        const d = shotBibleContext(shot('s1', 'a1'), p, [ent], undefined, 'P').characters[0];
        expect(d.looks[0].name).toBe('Pixel');
        expect(d.lookOverride).toBe(false);
        expect(d.refsSent).toEqual(['mk-pixel']); // ONE picture by default
        expect(d.refOptions.map((o) => o.label)).toEqual(['Pixel ★', 'Icon ★', 'Face (card)', 'Cast 1']);
        expect(d.wardrobeLooks.map((l) => l.name)).toEqual(expect.arrayContaining(['Pixel', 'Flesh', 'Icon']));

        // 2026-10-15: the face is saved as a TAKE (bible-img:P:nous:<take>) — that key must be sent,
        // not the bare bible-img:P:nous which the save path never writes (faces were silently dropped).
        // With owner #16 (one picture default), the face is only sent when explicitly ticked.
        const withTake = { ...ent, media: { imageRef: 'bible-img:P:nous:take-1' } } as unknown as BibleEntity;
        const t = shotBibleContext(shot('s1', 'a1'), p, [withTake], undefined, 'P').characters[0];
        // Default: only the look ★ is sent (owner #16)
        expect(t.refsSent).toEqual(['mk-pixel']);
        // When user ticks the face, the take key is sent (not the bare bible-img:P:nous)
        const t2 = shotBibleContext(
            { ...shot('s1', 'a1'), castChoice: setCastChoice(undefined, 'nous', { refs: ['bible-img:P:nous:take-1'] }) } as ShotRow,
            p, [withTake], undefined, 'P'
        ).characters[0];
        expect(t2.refsSent).toContain('bible-img:P:nous:take-1');
        expect(t2.refsSent).not.toContain('bible-img:P:nous');

        // this shot wears Icon → its ★ goes instead of Pixel's; the chip says "this shot only"
        const s1 = { ...shot('s1', 'a1'), castChoice: setCastChoice(undefined, 'nous', { lookId: icon.id }) } as ShotRow;
        const ctx = shotBibleContext(s1, p, [ent], undefined, 'P');
        const c = ctx.characters[0];
        expect(c.looks[0].name).toBe('Icon');
        expect(c.lookOverride).toBe(true);
        expect(c.refsSent[0]).toBe('mk-icon');
        expect(chipSummary(c, ctx)).toContain('(this shot only)');

        // the transformation shot: tick ONLY Icon ★ + Pixel ★ — no face, no Cast photo
        const s2 = { ...s1, castChoice: setCastChoice(s1.castChoice, 'nous', { refs: ['mk-icon', 'mk-pixel'] }) } as ShotRow;
        const keys = shotReferenceKeys(shotBibleContext(s2, p, [ent], undefined, 'P')).map((r) => r.mediaKey);
        expect(keys).toEqual(['mk-icon', 'mk-pixel']);

        // back to the scene: clearing both removes the entry entirely
        expect(setCastChoice(setCastChoice(s2.castChoice, 'nous', { lookId: null }), 'nous', { refs: null })).toBeUndefined();

        // a deleted look falls back to the scene's, loudly
        const gone = { ...shot('s1', 'a1'), castChoice: { nous: { lookId: 'deleted' } } } as ShotRow;
        const g = shotBibleContext(gone, p, [ent], undefined, 'P');
        expect(g.characters[0].looks[0].name).toBe('Pixel');
        expect(g.notes.join(' ')).toMatch(/deleted/);
    });

    it('owner #16: one picture per character by default (fewest files)', () => {
        // Character with look ★ + face + Cast photo: default sends ONLY the look ★
        let b = board();
        const pixel = b.columns.find((c) => c.name === 'Pixel')!;
        const ent = { ...nous(b), imageUrl: 'data:image/png;base64,AA' } as unknown as BibleEntity;
        const p = placeShots([shot('s1', 'a1')], lines).get('s1')!;
        const ctx = shotBibleContext(shot('s1', 'a1'), p, [ent], undefined, 'P');
        const c = ctx.characters[0];
        // Default (refsCustom=false): ONE picture = the worn look ★
        expect(c.refsCustom).toBe(false);
        expect(c.refsSent.length).toBe(1);
        expect(c.refsSent[0]).toBe('mk-pixel');

        // User ticks 2 pictures → BOTH are sent (refsCustom=true)
        const s2 = { ...shot('s1', 'a1'), castChoice: setCastChoice(undefined, 'nous', { refs: ['mk-pixel', 'bible-img:P:nous'] }) } as ShotRow;
        const ctx2 = shotBibleContext(s2, p, [ent], undefined, 'P');
        const c2 = ctx2.characters[0];
        expect(c2.refsCustom).toBe(true);
        expect(c2.refsSent).toEqual(['mk-pixel', 'bible-img:P:nous']);
    });

    it('owner #16: no look → face; no face → first Cast photo (one picture)', () => {
        // Test the fallback chain: when there's no worn look, face is used; when no face, Cast photo
        // Note: board() always has a worn look by default, so we test the face→Cast fallback here
        let b = board();
        const pixelCol = b.columns.find((c) => c.name === 'Pixel')!;
        // Create an entity with NO face (media.imageRef) and NO worn look picture
        // but WITH a Cast photo
        const entNoFaceNoLook: BibleEntity = {
            id: 'nous',
            name: 'Nous',
            type: 'character',
            profile: { text: 'A girl who stepped out of an illustration.' },
            departments: { wardrobe: { columns: [] } }, // no looks
            castRef: { actor: 'Voice', refs: [{ mediaKey: 'mk-cast', label: 'Cast 1' }] },
            media: {}, // no face
        } as unknown as BibleEntity;
        const p = placeShots([shot('s1', 'a1')], lines).get('s1')!;
        const ctx = shotBibleContext(shot('s1', 'a1'), p, [entNoFaceNoLook], undefined, 'P');
        const c = ctx.characters[0];
        // No look, no face → first Cast photo (one picture)
        expect(c.refsSent.length).toBe(1);
        expect(c.refsSent[0]).toBe('mk-cast');
        expect(c.looks.length).toBe(0); // no looks worn
    });
});
