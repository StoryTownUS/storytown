/* LOCK · storyboard-cleanup (owner GO 2026-11-25). The Storyboard is the picture department: what Coverage / Script /
   Bible own is SHOWN on the card, changed on its own page.
   1 · retired doors are gone: scene ⚡ "Generate images for this scene" + 🎬 Cinematographer (Storyboard banner and
       the Storyboard List view), Approve / Unlock, Copy prompt + prompt log, Break apart, Split into Sequence (+ its
       stub route); cast / location are read-only on the card.
   2 · the card's Size / Angle / Lens = Coverage's camera record (one save: setShotCamera).
   3 · the image editor's Delete takes the picture off the shot — the Bin keeps the item and the file; the previous
       take becomes current.
   4 · an OLD project with a shot approved=true still loads (Edit / Try again) and counts as kept (Keep selected
       = the approval) everywhere that used to read "approved". */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/hooks/use-app-toast', () => ({ appToast: { error: vi.fn(), warning: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null,
        deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [],
    }),
}));

import { useProjectStore } from '@/stores/project-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import * as media from '@/lib/media-store';
import { putMediaToBin } from '@/lib/bin-media';
import { takePictureOff } from '@/lib/delete-image';
import { cardCameraRows, pickCardCamera } from '@/components/vpb/shot-card-camera';
import { chosenValue } from '@/lib/coverage/camera-card';
import { isShotKept } from '@/lib/shot-kept';
import { keepShotTake } from '@/lib/shot-picture-edit';
import { storyboardShots } from '@/lib/assistant-director/ad-storyboard-board';
import SceneHeader from '@/components/vpb/SceneHeader';
import ShotBottomActions from '@/components/vpb/ShotBottomActions';
import type { ShotImageState } from '@/lib/imageTypes';

const src = (f: string) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const img = (n: number) => `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, n, n + 1, n + 2, 0xff, 0xd9]).toString('base64')}`;

function project(): { p: Project; shotId: string } {
    const p = createProject('t');
    const sc = createScene('INT. KITCHEN - DAY', 0);
    const row = createShotRow(sc.id, 0, 'Maya pours coffee.');
    useProjectStore.setState({ project: { ...p, scenes: [sc], shotRows: [row], binAssets: [], bibleEntities: [] } });
    return { p: useProjectStore.getState().project!, shotId: row.id };
}
const row = (id: string) => useProjectStore.getState().project!.shotRows.find((r) => r.id === id)!;
const state = (status: ShotImageState['status']) => ({ shotIndex: 0, status, image: { url: 'x' } } as unknown as ShotImageState);

beforeEach(() => { project(); });

describe('1 · retired Storyboard doors are gone', () => {
    it('scene banner: no ⚡ Generate-scene, no 🎬 Cinematographer (scene notes, colour, screenplay stay)', () => {
        const html = renderToStaticMarkup(
            <SceneHeader scene={{ id: 'sc', location: 'KITCHEN', summary: '' } as never} sceneIndex={0} shotCount={1} collapsed={false}
                onToggleCollapse={() => {}} onUpdateScene={() => {}} onClearScene={() => {}} hasSceneImages />,
        );
        expect(html).not.toMatch(/Generate images for this scene/);
        expect(html).not.toMatch(/cinematographer/i);
        expect(html).toMatch(/Add note/);
        expect(html).toMatch(/Show full scene as screenplay/);
    });
    it('card actions: no Approve / Unlock; a made picture offers Edit + Try again', () => {
        for (const st of ['generated', 'approved'] as const) {
            const html = renderToStaticMarkup(
                <ShotBottomActions shot={{} as never} index={0} state={state(st)} hasActiveProvider generatingAll={false}
                    onGenerateImage={() => {}} onTryAgain={() => {}} onOpenLightbox={() => {}} />,
            );
            expect(html).not.toMatch(/vpb-action-approve|vpb-action-unlock|Unlock/);
            expect(html).toMatch(/vpb-action-edit/);
            expect(html).toMatch(/vpb-action-tryagain/);
        }
    });
    it('the card: no Copy prompt / prompt log, Break apart, Split into Sequence; cast / location read-only', () => {
        const card = src('components/vpb/VpbShotCard.tsx');
        for (const gone of ['vpb-prompt-log', 'Break apart', 'onBreakApart', 'ShotSequenceControls', 'onSplitSequence',
            'vpb-cast-chip-remove', 'vpb-cast-add-chip', 'linkEntityToShotRow', 'unlinkEntityFromShotRow', 'onUpdateStatus']) {
            expect(card, gone).not.toContain(gone);
        }
        expect(card).toContain('Cast and location are changed in Coverage / Story Bible');
        expect(fs.existsSync(path.join(__dirname, '../app/api/split-sequence/route.ts'))).toBe(false);
        expect(fs.existsSync(path.join(__dirname, '../components/vpb/ShotSequenceControls.tsx'))).toBe(false);
        const vpb = src('components/VisualPromptBuilder.tsx');
        for (const gone of ['CinematographerPanel', 'generateSceneShots', 'handleSplitSequence', 'handleBreakApart', 'split-sequence']) {
            expect(vpb, gone).not.toContain(gone);
        }
        expect(src('hooks/use-vpb-generation.ts')).not.toMatch(/generateSceneShots|updateShotStatus|updateShotFraming|updateShotAngle/);
    });
    it('the Storyboard has no List view any more (storyboard-doors-3); Coverage\'s shot list keeps 🎬 (one ShotListPanel)', () => {
        const review = src('components/pipeline/ReviewPage.tsx');
        expect(review).not.toMatch(/storyboardViewMode|noCinematographer/);
        expect(src('components/coverage/CoveragePage.tsx')).not.toMatch(/noCinematographer/);
        expect(src('components/ShotListPanel.tsx')).toMatch(/\{!noCinematographer && <button\s+className="cine-open"/);
    });
});

describe('2 · Size / Angle / Lens on the card = Coverage\'s camera record', () => {
    it('a card pick saves through setShotCamera and Coverage reads the same value', () => {
        const id = useProjectStore.getState().project!.shotRows[0].id;
        const rows = cardCameraRows(row(id));
        for (const r of rows) {
            const choice = r.choices.find((c) => c.value !== r.value)!;
            expect(pickCardCamera(id, r.id, choice.value)).toBe(true);
            // Coverage's camera card reads chosenValue(shot, row, 'advanced') off the SAME shot row
            expect(chosenValue(row(id), r.id, 'advanced')).toBe(choice.value);
            expect(cardCameraRows(row(id)).find((x) => x.id === r.id)!.value).toBe(choice.value);
        }
        expect(row(id).cameraSetBy).toBe('user');
        // one save, never a second copy
        expect(src('components/vpb/shot-card-camera.ts')).toMatch(/import \{ setShotCamera \} from '@\/components\/coverage\/camera-actions'/);
        expect(src('components/coverage/CameraCard.tsx')).toMatch(/import \{ setShotCamera \} from '\.\/camera-actions'/);
    });
});

describe('3 · image-editor Delete takes the picture off the shot; the Bin keeps it', () => {
    it('take B (current) off → take A shows, the Bin item + file stay, no take comes back from the Bin', async () => {
        const id = useProjectStore.getState().project!.shotRows[0].id;
        const urlA = img(1), urlB = img(60);
        const pid = useProjectStore.getState().project!.id;
        const kA = `shot-img:${pid}:${id}:a`, kB = `shot-img:${pid}:${id}:b`;
        for (const [k, u] of [[kA, urlA], [kB, urlB]] as const) {
            await putMediaToBin(await (await fetch(u)).blob(), { mediaKey: k, type: 'shot', label: k, shotRowId: id } as never);
        }
        useProjectStore.getState().updateShotRow(id, { media: { imageRef: kB, imageVersions: [kA, kB], imageVersionMeta: [{ ref: kA, generatedAt: 1 }, { ref: kB, generatedAt: 2 }] } });
        expect(useProjectStore.getState().project!.binAssets!.length).toBe(2);

        const r = await takePictureOff(urlB);
        expect(r.shots).toBe(1);
        const m = row(id).media!;
        expect(m.imageRef).toBe(kA);                       // the previous take
        expect(m.imageVersions).toEqual([kA]);
        expect(m.imageVersionMeta!.map((x) => x.ref)).toEqual([kA]);
        const bin = useProjectStore.getState().project!.binAssets!;
        expect(bin.length).toBe(2);                         // the Bin keeps it
        expect(bin.find((a) => a.mediaKey === kB)!.shotRowId).toBeUndefined(); // un-filed, so not a take again
        expect(await media.getMedia(kB)).not.toBeNull();    // its file stays
    });
    it('the editor says so and never calls a Bin delete', () => {
        const ed = src('components/ImageEditLightbox.tsx');
        expect(ed).toContain("'Take this picture off the shot? It stays in your Bin.'");
        expect(ed).not.toMatch(/cannot be undone/);
        const lib = src('lib/delete-image.ts');
        expect(lib).not.toMatch(/removeBinAsset|deleteMedia/);
    });
});

describe('4 · an old project with approved=true loads; Keep selected = the approval', () => {
    it('approved still counts as kept; Keep selected makes a shot kept', () => {
        const id = useProjectStore.getState().project!.shotRows[0].id;
        expect(isShotKept(row(id))).toBe(false);
        useProjectStore.getState().updateShotRow(id, { status: 'approved' });
        expect(isShotKept(row(id))).toBe(true);
        useProjectStore.getState().updateShotRow(id, { status: 'done', media: { imageRef: 'shot-img:p:k1', imageVersions: ['shot-img:p:k1', 'shot-img:p:k2'] } });
        expect(isShotKept(row(id))).toBe(false);
        keepShotTake(id, 'shot-img:p:k1');
        expect(isShotKept(row(id))).toBe(true);
    });
    it('readStoryboard says "kept" for an old approved shot (never "approved (locked)")', () => {
        const id = useProjectStore.getState().project!.shotRows[0].id;
        useProjectStore.getState().updateShotRow(id, { status: 'approved' });
        const [s] = storyboardShots(useProjectStore.getState().project!);
        expect(s.kept).toBe(true);
        expect(src('lib/assistant-director/ad-storyboard-board.ts')).not.toMatch(/approved \(locked\)|status === 'approved'/);
    });
    it('Muybridge gets every shot with a picture (no "all approved" switch)', () => {
        expect(src('hooks/use-approved-shots.ts')).not.toMatch(/allApproved|'approved'/);
        expect(src('components/pipeline/ReviewPage.tsx')).not.toMatch(/allApproved/);
    });
});
