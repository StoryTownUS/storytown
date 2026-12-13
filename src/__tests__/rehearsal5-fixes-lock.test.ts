/**
 * rehearsal 5 (Leo test, 2026-11-28) — LOCKS.md row "Rehearsal 5 fixes".
 *   1  Merge "Remove green spill" = FFmpeg's own `despill` (type green/blue, FFmpeg defaults mix 0.5 / expand 0) on the
 *      foreground's colour before the overlay + a screen edge shrink (matte `erosion`, 0–3 px, default 1); Auto reads the
 *      screen colour behind the subject; the recipe keeps what really ran, so the export rebuild = the preview.
 *   G6 the Bin send's change check reads the sent key the Bin path returns (`video.mediaKey`) from the SAME versions list
 *      listClipVersions reads — never "not in the shot's version history" while the version is active.
 *   G7 a version sent onto a switched-OFF clip says so plainly with its action (setClipOn = the clip menu's Enable).
 *   G4 after a send / a timeline look the playhead goes to that clip.
 *   G5 readTimeline says each clip's on / off.  G1 readToolCards measures a Matte card's (rebuilt) preview.
 *   G3 a send that looks (Matte / Merge-over card) is a PAID call: the ask card + Usage line like any look.
 *   G8 export names + readTimeline use the shown version's number (listClipVersions' numbering); a Merge card says where
 *      its result was sent.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildMergeFilterGraph, screenColour, DEFAULT_MERGE_SETTINGS, validateMergeSettings, type MergeSettings } from '@/lib/compose-merge/merge-graph';
import { CONFIRMS } from '@/lib/assistant-director/ad-change-check';
import { useSegments } from '@/stores/segment-store';
import { shownVersionNumber, type Segment } from '@/lib/segments';
import { editorName } from '@/components/vpb/ltx/edit-package';
import { shotLines } from '@/components/vpb/ltx/muybridge-handle';
import { clipLines } from '@/lib/assistant-director/ad-muybridge-tools';
import { AD_TOOLS, getADTool } from '@/lib/assistant-director/ad-tools';
import { asCalled } from '@/lib/assistant-director/ad-types';
import { TARGET_PARAMS } from '@/lib/assistant-director/ad-target-check';

const src = (p: string) => readFileSync(`src/${p}`, 'utf8');
const graph = (s: Partial<MergeSettings>, hasMatte = true) =>
    buildMergeFilterGraph({ settings: { ...DEFAULT_MERGE_SETTINGS, ...s }, hasMatte, background: { width: 1568, height: 672 }, video: true });

describe('1 — Remove green spill (FFmpeg despill) + screen edge shrink', () => {
    it('defaults: Auto, FFmpeg\'s own mix 0.5 / expand 0, shrink 1 px', () => {
        expect(DEFAULT_MERGE_SETTINGS).toMatchObject({ despill: 'auto', despillMix: 0.5, despillExpand: 0, screenShrink: 1 });
    });
    it('green: despill on the foreground colour BEFORE alphamerge, 1 erosion on the matte', () => {
        const g = graph({ despill: 'green' });
        expect(g).toContain('[0:v]format=rgba,tpad=stop=-1:stop_mode=clone,despill=type=green:mix=0.5:expand=0[fgc]');
        expect(g).toContain('[2:v]format=gray,tpad=stop=-1:stop_mode=clone,erosion[mat]');
        expect(g.indexOf('despill')).toBeLessThan(g.indexOf('alphamerge'));
        expect(graph({ despill: 'blue', screenShrink: 3 })).toMatch(/despill=type=blue[\s\S]*erosion,erosion,erosion\[mat\]/);
    });
    it('off / unresolved auto / an old recipe (no despill) = no despill, no extra shrink', () => {
        for (const d of ['off', 'auto', undefined] as const) {
            const g = graph({ despill: d });
            expect(g).not.toContain('despill');
            expect(g).not.toContain('erosion');
        }
    });
    it('bad values are refused in plain words', () => {
        expect(() => validateMergeSettings({ ...DEFAULT_MERGE_SETTINGS, screenShrink: 4 })).toThrow(/0 to 3/);
        expect(() => validateMergeSettings({ ...DEFAULT_MERGE_SETTINGS, despillMix: 2 })).toThrow(/spill mix/);
    });
    it('Auto reads the screen colour behind the subject (matte dark = background)', () => {
        const frame = (bg: [number, number, number]) => {
            const rgb = new Uint8Array(100 * 3), gray = new Uint8Array(100);
            for (let i = 0; i < 100; i++) {
                const fg = i % 2 === 0; // half subject, half screen
                gray[i] = fg ? 255 : 0;
                rgb.set(fg ? [200, 150, 120] : bg, i * 3);
            }
            return [rgb, gray] as const;
        };
        expect(screenColour(...frame([60, 200, 70]))).toBe('green');
        expect(screenColour(...frame([30, 60, 210]))).toBe('blue');
        expect(screenColour(...frame([90, 90, 90]))).toBeNull();
    });
    it('the run passes every setting, keeps what REALLY ran in the recipe; the export rebuild uses it', () => {
        expect(src('components/vpb/ltx/merge-card-run.ts')).toMatch(/mergeClips\(\{ \.\.\.settings, foreground, background, matte \}\)/);
        expect(src('components/vpb/ltx/merge-card-run.ts')).toMatch(/settings: result\.settings \?\? settings/);
        expect(src('lib/compose-merge/merge-clips.ts')).toMatch(/settings\.despill === 'auto'\) settings\.despill = matteBlob \? await screenOf/);
        expect(src('components/vpb/ltx/edit-package.ts')).toMatch(/despill: recipe\.settings\.despill \?\? 'off'/);
    });
    it('the Merge card draws the setting (inside Composite — one card height) and the AD can set it', () => {
        const card = src('components/vpb/MuybridgeMergeNode.tsx');
        expect(card).toMatch(/label: 'Remove green spill'/);
        expect(card).toMatch(/label: 'Screen edge shrink'/);
        expect(card).toMatch(/groups\[1\]\.rows\.push\(/);
        expect(src('lib/assistant-director/ad-tool-card-picks.ts')).toMatch(/'despill', 'despillMix', 'despillExpand', 'screenShrink'/);
    });
});

const seg = (over: Partial<Segment>): Segment => ({ id: 's-1j', timelineId: 'tl', trackId: 'V1', start: 35, duration: 5, job: 'image-to-video', prompt: '', status: 'done', clipId: 'c-1j', ...over } as Segment);
const V = [
    { id: 'v1', mediaKey: 'orig', name: 'Original', madeBy: 'original', at: 1 },
    { id: 'v2', mediaKey: 'veed', name: 'Merge', madeBy: 'Merge', at: 2 },
    { id: 'v3', mediaKey: 'ltx', name: 'Merge', madeBy: 'Merge', at: 3 },
] as Segment['versions'];

describe('G6 — the Bin send\'s change check reads the same versions listClipVersions reads', () => {
    it('a Bin send (data.video.mediaKey) whose version is active is CONFIRMED', async () => {
        useSegments.setState({ segments: [seg({ versions: V, currentVersionId: 'v3' })] });
        const r = await CONFIRMS.sendToolCardToTimeline({ binAssetId: 'ba-1' }, { ok: true, message: '', data: { binAssetId: 'ba-1', segmentId: 's-1j', video: { mediaKey: 'ltx' } } }, { changes: [] });
        expect(r.ok).toBe(true);
    });
    it('a key that is not in the versions still fails loudly', async () => {
        useSegments.setState({ segments: [seg({ versions: V, currentVersionId: 'v3' })] });
        const r = await CONFIRMS.sendToolCardToTimeline({}, { ok: true, message: '', data: { segmentId: 's-1j', mediaKey: 'nope' } }, { changes: [] });
        expect(r.ok).toBe(false);
    });
});

describe('G7 / G4 — a switched-off clip is said with its action; the playhead goes to the clip', () => {
    it('setClipOn = the clip menu\'s Enable / Disable, appended last, read back, targeted by THE lookup', () => {
        expect(AD_TOOLS.at(-18)?.key).toBe('setClipOn'); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); previs-1 +1 2026-11-30 (setPersonAction)
        expect(typeof CONFIRMS.setClipOn).toBe('function');
        expect((TARGET_PARAMS as Record<string, unknown>).setClipOn).toEqual({ clipId: 'clip' });
        expect(src('lib/assistant-director/ad-muybridge-doors.ts')).toMatch(/door\.setClipsEnabled\(\[id\], on\)/);
    });
    it('every send door: the AD reply asks "turn it on to see it?" and the Send button toasts with a "Turn it on" action', () => {
        const t = src('lib/assistant-director/ad-muybridge-tools.ts');
        expect(t).toMatch(/clip is turned off — turn it on to see it\?/);
        expect(t.match(/await afterSendWords\(/g)?.length).toBe(3); // Bin, Matte, Merge / finishing
        expect(src('components/vpb/ltx/muybridge-handle.ts')).toMatch(/clip is turned off — turn it on to see it\?[\s\S]{0,200}label: 'Turn it on'/);
        expect(t).toMatch(/door\.setPlayhead\(t\)/);
        expect(src('lib/assistant-director/ad-look-tool.ts')).toMatch(/getTimelineEditDoor\(\)\?\.setPlayhead\(t\)/);
    });
});

describe('G5 / G1 — readTimeline says on / off; readToolCards measures the rebuilt preview', () => {
    it('a switched-off clip reads OFF', () => {
        const base = { trackName: 'V2', trackId: 'V2', start: 35, end: 40, duration: 5, name: 'Leo' };
        expect(clipLines([{ ...base, id: 'a', on: false }])[0]).toMatch(/OFF \(turned off — plays nothing\)/);
        expect(clipLines([{ ...base, id: 'b', on: true }])[0]).toMatch(/· on$/);
        expect(src('components/vpb/ltx/muybridge-handle.ts')).toMatch(/on: c\.enabled !== false/);
    });
    it('a Matte card is measured from its preview file', () => {
        expect(src('lib/assistant-director/ad-tool-card-read.ts')).toMatch(/isMediaKey\(d\.previewMediaKey\) \? d\.previewMediaKey : d\.resultMediaKey/);
    });
});

describe('G3 — a send that looks is a paid call', () => {
    it('a Matte card send asks like a look (costly), a plain finishing send stays free', () => {
        const t = getADTool('sendToolCardToTimeline')!;
        expect(asCalled(t, { cardId: 'matte-1' }).classification).toBe('costly');
        expect(asCalled(t, { cardId: 'upscale-1' }).classification).toBe('reversible');
        expect(t.ask?.({ cardId: 'matte-1' })).toMatch(/paid look/);
        expect(src('lib/assistant-director/ad-budget.ts')).toMatch(/'lookAtTimelineFrame' \|\| tool\.key === 'sendToolCardToTimeline'/);
    });
});

describe('G8 — one version number everywhere', () => {
    it('the shown version is numbered like listClipVersions (1 = oldest)', () => {
        expect(shownVersionNumber({ versions: V, currentVersionId: 'v3' })).toEqual({ n: 3, of: 3 });
        expect(shownVersionNumber({ versions: [], currentVersionId: undefined })).toBeNull();
    });
    it('export file name uses it: Shot 1J version 3 → S01_1J_V_v3', () => {
        expect(editorName({ scene: 1, name: '1J', kind: 'V', take: 2, version: 3 })).toBe('S01_1J_V_v3');
        expect(editorName({ scene: 1, name: '1A', kind: 'V', take: 4 })).toBe('S01_1A_V_take4');
    });
    it('readTimeline\'s shot line says the same count', () => {
        expect(shotLines([seg({ versions: V, currentVersionId: 'v2' })]).join('')).toMatch(/versions: 3, showing version 2/);
    });
    it('a Merge card says where its result was sent', () => {
        expect(src('lib/assistant-director/ad-tool-card-read.ts')).toMatch(/sent to \$\{shotOfCard\(seg\.id\)\} as version/);
    });
});
