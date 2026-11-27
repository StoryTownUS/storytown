/* LOCK · storyboard-doors-1 (owner GO 2026-11-25): the AD reads the board, frame shapes = the menu, a picture fix on a
   Storyboard shot lands as a NEW TAKE (the editor's own save), Plays is retired. */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const STORE = new Map<string, Blob>();
vi.mock('@/lib/bin-media', () => ({ putMediaToBin: async (b: Blob, m: { mediaKey: string }) => { STORE.set(m.mediaKey, b); return `asset-${m.mediaKey}`; } }));
vi.mock('@/lib/media-store', async (orig) => ({ ...(await orig<object>()), getMedia: async (k: string) => STORE.get(k) ?? null }));
const cropSpy = vi.fn(async () => ({ url: 'data:image/png;base64,Q1JPUA==', w: 30, h: 30 }));
vi.mock('@/lib/image-local-ops', async (orig) => ({ ...(await orig<object>()), cropImage: () => cropSpy() }));

import { useProjectStore } from '@/stores/project-store';
import { AD_TOOLS, getADTool } from '@/lib/assistant-director/ad-tools';
import { READ_ONLY } from '@/lib/assistant-director/ad-change-check';
import { storyboardReadout, storyboardCounts } from '@/lib/assistant-director/ad-storyboard-board';
import { FRAME_SHAPES } from '@/lib/assistant-director/ad-bible-tools';
import { TARGET_PARAMS } from '@/lib/assistant-director/ad-target-check';
import { appStateReads } from '@/lib/assistant-director/ad-loop';
import { ASPECTS } from '@/lib/aspect-options';
import { momentRows } from '@/lib/coverage/moment-rows';
import { moveCoverageToShot } from '@/lib/coverage/reconnect';
import { emptySceneCoverage } from '@/lib/coverage/model';
import type { Project } from '@/lib/schema';

const A1 = 'shot-img:p1:r1:t1', A2 = 'shot-img:p1:r1:t2';
function fixture(): Project {
    return {
        id: 'p1', name: 'Fixture', bibleEntities: [],
        scenes: [{ id: 'sc1', order: 0, heading: 'INT. KITCHEN - DAY' }, { id: 'sc2', order: 1, heading: 'EXT. YARD - NIGHT' }],
        shotRows: [
            { id: 'r1', sceneId: 'sc1', order: 0, action: 'Maya pours coffee.\nShe looks up.', status: 'approved',
                media: { imageRef: A1, imageVersions: [A1, A2], imageVersionMeta: [
                    { ref: A1, generatedAt: 1, label: 'Take A', modelAnswered: 'gemini-3-pro-image' },
                    { ref: A2, generatedAt: 2, label: 'Take B (edited)' }] } },
            { id: 'r2', sceneId: 'sc1', order: 1, action: 'Close on the cup.' },
            { id: 'r3', sceneId: 'sc2', order: 0, action: 'The yard at night.', aspectRatioOverride: '9:16' },
        ],
        binAssets: [{ id: 'b1', mediaKey: A1, type: 'shot', label: 'Take A', shotRowId: 'r1', createdAt: 1 }],
    } as unknown as Project;
}

describe('1 · readStoryboard: the board as the cards show it, READ_ONLY', () => {
    const out = storyboardReadout(fixture(), { aspect: '16:9', model: 'Nano Banana Pro' });
    it('lists label / words / picture / takes with model / current / kept, in board order', () => {
        expect(out.ok).toBe(true);
        const lines = out.message.split('\n');
        expect(lines[0]).toBe('Storyboard: 3 shots (1 with a picture, 2 without) · frame shape 16:9 (the format menu) · safe lines: off · picture model Nano Banana Pro.');
        expect(lines[2]).toBe('Scene 1 notes: none'); // board-read-notes: each scene's notes line comes before its shots
        expect(lines[3]).toBe('1A [id r1] · "Maya pours coffee." · picture: yes · takes: *Take A [gemini-3-pro-image], Take B (edited) · kept (Keep selected)'); // storyboard-cleanup: an old approved shot reads as kept
        expect(lines[4]).toBe('1B [id r2] · "Close on the cup." · picture: none');
        expect(lines[5]).toBe('Scene 2 notes: none');
        expect(lines[6]).toBe('2A [id r3] · "The yard at night." · picture: none · own shape 9:16');
    });
    it('one scene by number; a scene that is not there is a plain refusal', () => {
        expect(storyboardReadout(fixture(), { aspect: null, model: 'x' }, '2').message).toMatch(/frame shape Auto[\s\S]*\n2A \[id r3\]/);
        expect(storyboardReadout(fixture(), { aspect: null, model: 'x' }, '2').message).not.toMatch(/1A/);
        expect(storyboardReadout(fixture(), { aspect: null, model: 'x' }, '9').ok).toBe(false);
    });
    it('a long project is summarized per scene', () => {
        const p = fixture();
        p.shotRows = Array.from({ length: 45 }, (_, i) => ({ id: `x${i}`, sceneId: 'sc1', order: i, action: 'a' })) as never;
        const m = storyboardReadout(p, { aspect: null, model: 'x' }).message;
        expect(m).toMatch(/Scene 1: 45 shots \(1A–1AS\), 0 with a picture, 45 without/);
        expect(m).toMatch(/call readStoryboard with scene/);
    });
    it('is a registered READ_ONLY storyboard tool, a free read the app runs, and the state report counts the same rows', () => {
        const t = getADTool('readStoryboard')!;
        expect(t.area).toBe('storyboard');
        expect(READ_ONLY.has('readStoryboard')).toBe(true);
        expect(appStateReads('Which shots still need a picture?')).toContainEqual({ tool: 'readStoryboard', args: {} });
        expect(storyboardCounts(fixture())).toEqual({ shots: 3, withPicture: 1, without: 2 });
    });
});

describe('2 · setFrameShape offers exactly the format menu', () => {
    it('options === ASPECTS', () => {
        expect(FRAME_SHAPES).toEqual(ASPECTS.map((a) => a.label));
        expect(getADTool('setFrameShape')!.description).toContain(ASPECTS.map((a) => a.label).join(', '));
    });
    it('Auto clears the shape like the menu; 5:4 (not on the menu) is refused', async () => {
        useProjectStore.setState({ project: fixture() });
        const { useOutputAspect } = await import('@/stores/output-aspect-store');
        expect((await getADTool('setFrameShape')!.run({ shape: '4:3' })).ok).toBe(true);
        expect(useOutputAspect.getState().aspect).toBe('4:3');
        expect((await getADTool('setFrameShape')!.run({ shape: 'Auto' })).ok).toBe(true);
        expect(useOutputAspect.getState().aspect).toBeNull();
        expect((await getADTool('setFrameShape')!.run({ shape: '5:4' })).ok).toBe(false);
    });
});

describe('3 · a picture tool with `shot` saves a NEW TAKE through saveShotPictureTake', () => {
    const TOOLS = ['expandPicture', 'upscalePicture', 'editPicture', 'anglePicture', 'enhanceFace', 'cropPicture', 'recreatePicture'];
    it('every one takes `shot` through THE lookup and says so', () => {
        for (const k of TOOLS) {
            expect(getADTool(k)!.params.some((p) => p.id === 'shot'), k).toBe(true);
            expect(getADTool(k)!.description, k).toContain('Name a Storyboard shot to save it as a new take on that shot.');
            expect((TARGET_PARAMS[k] as Record<string, string>).shot, k).toBe('storyboard-shot');
        }
    });
    it('cropPicture shot "1A": the current take is the source, a new take is added and current, old takes kept', async () => {
        useProjectStore.setState({ project: fixture() });
        STORE.set(A1, new Blob(['png'], { type: 'image/png' }));
        const r = await getADTool('cropPicture')!.run({ shot: '1A', aspect: '16:9' });
        expect(r.ok, r.message).toBe(true);
        const row = useProjectStore.getState().project!.shotRows.find((x) => x.id === 'r1')!;
        expect(row.media!.imageVersions!.slice(0, 2)).toEqual([A1, A2]);
        expect(row.media!.imageVersions).toHaveLength(3);
        expect(row.media!.imageRef).toBe(row.media!.imageVersions![2]);
        expect(row.media!.imageVersionMeta![2].label).toBe('Take C (crop)');
        expect(r.data).toMatchObject({ shotId: 'r1', takeRef: row.media!.imageRef });
        expect(r.message).toMatch(/Saved as Take C \(crop\) on Storyboard Shot 1A/);
    });
    it('the save goes through the shared lib function (no second copy)', () => {
        const src = readFileSync(join(process.cwd(), 'src/lib/assistant-director/ad-picture-tools.ts'), 'utf8');
        expect(src).toMatch(/import\('@\/lib\/shot-picture-edit'\)/);
        expect(src).toMatch(/saveShotPictureTake\(shot\.id/);
    });
});

describe('4 · Plays is retired', () => {
    it('pickShotForMoment and setPlaysForMoment no longer exist anywhere in src/lib or the store', () => {
        expect(AD_TOOLS.some((t) => t.key === 'pickShotForMoment')).toBe(false);
        expect('setPlaysForMoment' in useProjectStore.getState()).toBe(false);
        const dir = join(process.cwd(), 'src/lib/assistant-director');
        const hits = readdirSync(dir).filter((f) => /\.(ts|json)$/.test(f) && readFileSync(join(dir, f), 'utf8').includes('pickShotForMoment'));
        expect(hits).toEqual([]);
        expect(readFileSync(join(process.cwd(), 'src/stores/project-store.ts'), 'utf8')).not.toMatch(/setPlaysForMoment/);
    });
    it('an old project with playsBySceneLine still loads; the pick is ignored (first shot plays)', () => {
        const cov = { ...emptySceneCoverage('sc1'), playsBySceneLine: { l1: 'r2' },
            lines: [{ id: 'c1', shotId: 'r1', start: { lineId: 'l1' }, end: { lineId: 'l1' } }, { id: 'c2', shotId: 'r2', start: { lineId: 'l1' }, end: { lineId: 'l1' } }] } as never;
        expect(momentRows(cov, ['l1'], [{ id: 'r1', order: 0 }, { id: 'r2', order: 1 }] as never)[0].playsShotId).toBe('r1');
        expect(moveCoverageToShot(cov, new Map([['r2', 'r9']])).playsBySceneLine).toEqual({ l1: 'r2' });
        const p = { ...fixture(), coverage: { sc1: cov } } as Project;
        useProjectStore.setState({ project: JSON.parse(JSON.stringify(p)) });
        expect(useProjectStore.getState().project!.coverage!.sc1.playsBySceneLine).toEqual({ l1: 'r2' });
    });
});
