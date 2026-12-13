/* ═══════════════════════════════════════════════════════════════
   LOCK · BIBLE CARD VERSIONS (owner 2026-11-26) — "What used this coat?"
   1 · One action, two doors: the card's versions strip click and the AD's setBiblePictureVersion both call
       bible-media setBibleCardVersion; the AD asks first, reads back by id (imageRef = that version), one Ctrl+Z (AD step).
   2 · The AD reads the SAME usedIn() result in words (bibleStatus entry=<name>) — read-only, no prices, no ids.
   3 · Every door that saves a Bible main picture goes through persistBibleImage (→ addVersion); the Storyboard picture
       make records the versions on its take (madeWithVersions). Doors: docs/ad/bible-versions.md.
   Pure logic: bible-versions.test.ts · the shared strip: versions-strip-unchanged.test.tsx. No paid calls.
   ═══════════════════════════════════════════════════════════════ */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useProjectStore } from '@/stores/project-store';
import { AD_TOOLS, getADTool } from '@/lib/assistant-director/ad-tools';
import { confirmChange, CONFIRMS } from '@/lib/assistant-director/ad-change-check';
import { TARGET_PARAMS } from '@/lib/assistant-director/ad-target-check';
import { setCachedMediaUrl } from '@/lib/media-url-cache';
import type { Project } from '@/lib/schema';

vi.mock('@/hooks/use-app-toast', () => ({ appToast: { error: vi.fn(), warning: vi.fn(), success: vi.fn() } }));

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const P = () => useProjectStore.getState().project!;
const leo = () => P().bibleEntities.find((e) => e.id === 'c1')!;

function fixture(): Project {
    const ev = (version: number, mediaKey: string) => [{ entityId: 'c1', slot: 'main', version, mediaKey }];
    return {
        id: 'p1', name: 'Diner', binAssets: [],
        scenes: [{ id: 's1', heading: 'INT. DINER', location: 'Diner', timeOfDay: 'NIGHT', characterIds: [], order: 0 }],
        bibleEntities: [{ id: 'c1', type: 'character', name: 'Leo', description: '', media: {
            imageRef: 'k2', imageVersions: ['k1'],
            pictureVersions: [{ v: 1, mediaKey: 'k1', madeAt: 1, tool: 'Generate' }, { v: 2, mediaKey: 'k2', madeAt: 2, tool: 'Redo' }],
        } }],
        shotRows: [
            { id: 'r1', sceneId: 's1', order: 0, characterIds: ['c1'], media: { imageRef: 't1', imageVersionMeta: [{ ref: 't1', generatedAt: 1, entityVersions: ev(1, 'k1') }] } },
            { id: 'r2', sceneId: 's1', order: 1, characterIds: ['c1'], media: { imageRef: 't2', imageVersionMeta: [{ ref: 't2', generatedAt: 2, entityVersions: ev(2, 'k2') }] } },
            { id: 'r3', sceneId: 's1', order: 2, characterIds: ['c1'], media: { imageRef: 't3', imageVersionMeta: [{ ref: 't3', generatedAt: 3 }] } },
        ],
    } as unknown as Project;
}
beforeEach(() => { useProjectStore.setState({ project: fixture() }); setCachedMediaUrl('k1', 'blob:k1'); setCachedMediaUrl('k2', 'blob:k2'); });

describe('1 · go back — one action, two doors', () => {
    it('the AD door asks first, switches the card picture, and the read-back confirms it by id', async () => {
        const t = getADTool('setBiblePictureVersion')!;
        expect(t.area).toBe('bible');
        expect(await t.destroys!({ card: 'Leo', version: 'v1' })).toMatch(/Make v1 Leo's card picture again \(it shows v2 now\)\? Shots already made keep their version/);
        const r = await t.run({ card: 'Leo', version: 'v1' });
        expect(r.ok, r.message).toBe(true);
        expect(leo().media?.imageRef).toBe('k1');
        expect(leo().media?.pictureVersions).toHaveLength(2); // nothing deleted
        const v = await confirmChange('setBiblePictureVersion', { card: 'Leo', version: 'v1' }, r);
        expect(v.ok, (v as { problem?: string }).problem).toBe(true);
        expect(await t.destroys!({ card: 'Leo', version: '1' })).toBeNull(); // already there = nothing to ask
    });
    it('an unknown version is refused loudly and changes nothing', async () => {
        const r = await getADTool('setBiblePictureVersion')!.run({ card: 'Leo', version: '9' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/Leo has no version 9 \(it has v1, v2\)\. Nothing was changed\./);
        expect(leo().media?.imageRef).toBe('k2');
    });
    it('the strip and the AD call the SAME function; the AD door is last (cache order), checked, targeted by name', () => {
        expect(src('src/components/bible/BiblePictureVersions.tsx')).toMatch(/setBibleCardVersion\(entityId, v\)/);
        expect(src('src/lib/assistant-director/ad-bible-doors.ts')).toMatch(/setBibleCardVersion\(c\.e\.id, v\)/);
        expect(AD_TOOLS.at(-20)?.key).toBe('setBiblePictureVersion'); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); rehearsal-5 +1 2026-11-28 (setClipOn); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
        expect('setBiblePictureVersion' in CONFIRMS).toBe(true);
        expect(TARGET_PARAMS.setBiblePictureVersion).toEqual({ card: 'bible-card' });
    });
});

describe('2 · the AD reads the same usedIn() in words', () => {
    it('bibleStatus entry=Leo says the versions and which shots used which (board codes, no ids, no prices)', async () => {
        const t = getADTool('bibleStatus')!;
        expect(t.reads).toBe(true);
        const r = await t.run({ entry: 'Leo' });
        expect(r.ok, r.message).toBe(true);
        expect(r.message).toMatch(/Picture versions: v1 Generate, v2 Redo — the card shows v2\./);
        expect(r.message).toMatch(/Used in 3 shots: 1 on this version \(1B\), 1 on an older one \(1A on v1\), 1 made before versions were recorded \(1C\) — which picture they used is not known\./);
        expect(r.message).toMatch(/offer to remake the older shots/);
        expect(r.message).not.toMatch(/\$|\br[123]\b|\bk[12]\b/);
    });
});

describe('3 · every picture-saving door → persistBibleImage → addVersion; the make records versions', () => {
    it('the one save writes the versions list; the doors call it', () => {
        expect(src('src/lib/bible-media.ts').match(/addVersion\(entity,/g)?.length).toBe(3); // pick · same bytes · new picture
        for (const f of ['src/lib/bible-picture.ts', 'src/components/bible/BibleStudio.tsx', 'src/components/VisualBiblePanel.tsx',
            'src/components/vpb/BibleCardNode.tsx', 'src/lib/storyboard-doors.ts']) expect(src(f), f).toMatch(/persistBibleImage\(/);
    });
    it('the Storyboard picture make records madeWithVersions on its take; an edit keeps its take\'s record', () => {
        const g = src('src/hooks/use-vpb-generation.ts');
        expect(g).toMatch(/madeWithVersions\(liveP\.bibleEntities/);
        expect(g).toMatch(/\.\.\.\(madeWith \? \{ entityVersions: madeWith \} : \{\}\)/);
        expect(src('src/lib/shot-picture-edit.ts')).toMatch(/entityVersions: ev/);
    });
});
