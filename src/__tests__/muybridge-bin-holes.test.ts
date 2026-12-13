/* ═══════════════════════════════════════════════════════════════
   LOCK (owner, 2026-11-11): "Muybridge/Bin: the AD has the app's own actions; names unique; copies own their sound".
   One guard per hole from the full AD run (fix-plan sections 8 + 9). Each test fails if its hole comes back.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInitialEditorState, type EditorState } from '../vendor/ltx-editor/frontend/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '../vendor/ltx-editor/frontend/views/editor/video-editor-utils';
import { duplicateClips as vendorDuplicate } from '../vendor/ltx-editor/frontend/views/editor/editor-actions';
import type { TimelineClip } from '../vendor/ltx-editor/frontend/types/project-model';
import { AD_TOOLS, getADTool } from '@/lib/assistant-director/ad-tools';
import { CONFIRMS, READ_ONLY } from '@/lib/assistant-director/ad-change-check';
import { setShotFormat, unlinkShot } from '@/lib/assistant-director/ad-muybridge-tools';
import { shotName, storyboardShotName } from '@/lib/assistant-director/ad-plain-names';
import { getShotLabel } from '@/lib/shot-label';
import { readQuickLook } from '@/lib/assistant-director/ad-bin-tools';
import { registerCanvasPictureReader, registerCanvasDisconnector } from '@/components/vpb/ltx/muybridge-handle';
import { binCardName } from '@/components/vpb/BinAssetCard';
import { resolveToolJob } from '@/lib/assistant-director/ad-tool-engines';
import { settingsTabFromWord, SETTINGS_TABS } from '@/lib/settings-tabs';
import { parseMoveTerm } from '@/lib/coverage/move-terms';
import { parseCameraValue } from '@/lib/coverage/camera-card';
import { lightColor, WARMTH_COLORS } from '@/lib/coverage/blocking-controls';
import { scriptStaging } from '@/lib/coverage/script-staging';
import { sceneHeadingFor } from '@/lib/story-steps';
import { buildShotFacts, factsHash, factsSheet } from '@/lib/shot-description/facts';
import { useSegments } from '@/stores/segment-store';
import { useSegmentWired } from '@/stores/segment-wired-store';
import { useOutputAspect } from '@/stores/output-aspect-store';
import { useProjectStore } from '@/stores/project-store';
import type { Segment } from '@/lib/segments';
import type { FloorPlan } from '@/lib/coverage/types';

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const seg = (over: Partial<Segment> & { id: string }): Segment => ({
    timelineId: 'tl1', trackId: 'V1', start: 0, duration: 5, job: 'text-to-video', source: { kind: 'words' },
    prompt: '', status: 'empty', createdAt: 1, updatedAt: 1, ...over,
} as Segment);

describe('H-RUN-38 frame shape: an existing shot CAN change shape (the app\'s own fields)', () => {
    beforeEach(() => { useSegments.setState({ segments: [seg({ id: 'seg-a' })] }); useOutputAspect.setState({ aspect: '16:9' }); });
    it('aspect 9:16 lands on the shot, the film keeps its shape; the read-back reads it', async () => {
        const r = await setShotFormat.run({ segmentId: 'seg-a', aspect: 'vertical' });
        expect(r.ok, r.message).toBe(true);
        expect(useSegments.getState().segments[0].aspect).toBe('9:16');
        expect(useOutputAspect.getState().aspect).toBe('16:9');
        expect((await CONFIRMS.setShotFormat({ segmentId: 'seg-a', aspect: '9:16' }, r, { changes: [] })).ok).toBe(true);
    });
    it('wholeFilm = the card\'s Aspect ratio row (the project shape)', async () => {
        const r = await setShotFormat.run({ segmentId: 'seg-a', aspect: '1:1', wholeFilm: true });
        expect(r.ok, r.message).toBe(true);
        expect(useOutputAspect.getState().aspect).toBe('1:1');
    });
    it('a word that is no shape is refused loudly, nothing changed', async () => {
        const r = await setShotFormat.run({ segmentId: 'seg-a', aspect: 'tall-ish' });
        expect(r.ok).toBe(false);
        expect(useSegments.getState().segments[0].aspect).toBeUndefined();
    });
});

describe('H-RUN-39 Unlink picture also cuts a picture CABLE (the canvas\'s own cut door)', () => {
    afterEach(() => { registerCanvasPictureReader(null); registerCanvasDisconnector(null); });
    it('a cable-wired first frame is cut; a cut that did not stick is a loud failure', async () => {
        useSegments.setState({ segments: [seg({ id: 'seg-q' })] });
        let wired = true;
        registerCanvasPictureReader(() => (wired ? { first: 'k', keys: ['k'], more: [], count: 1, dups: 0, firstNodeId: 'import-pic-1' } : { keys: [], more: [], count: 0, dups: 0 }));
        registerCanvasDisconnector(async (a, b) => { expect([a, b]).toEqual(['import-pic-1', 'segment-seg-q']); wired = false; return { ok: true, message: 'cut' }; });
        const r = await unlinkShot.run({ segmentId: 'seg-q', what: 'picture' });
        expect(r.ok, r.message).toBe(true);
        expect((await CONFIRMS.unlinkShot({ segmentId: 'seg-q', what: 'picture' }, r, { changes: [] })).ok).toBe(true);
        wired = true;
        registerCanvasDisconnector(async () => ({ ok: false, message: 'the cable is still there' }));
        expect((await unlinkShot.run({ segmentId: 'seg-q', what: 'picture' })).ok).toBe(false);
    });
});

describe('H-RUN-42 / H-RUN-32 one naming rule: a thing is called what its card shows, never a list number', () => {
    afterEach(() => useSegmentWired.setState({ byId: {} }));
    it('a timeline shot = its card\'s label; a storyboard shot = its board code; the two never share a name', () => {
        const shots = [seg({ id: 's1', start: 0 }), seg({ id: 's2', start: 5 })];
        useSegmentWired.getState().set('s2', { label: '1A' });
        expect(shotName('s2', shots)).toBe('Shot 1A');                  // the card's own label
        expect(shotName('s1', shots)).toBe('Shot A');                   // same rule (nameShots) when the canvas is shut
        const p = { scenes: [{ id: 'sc1', order: 0 }, { id: 'sc2', order: 1 }], shotRows: [{ id: 'r1', sceneId: 'sc2', order: 0 }, { id: 'r2', sceneId: 'sc2', order: 1 }, { id: 'r3', sceneId: 'sc2', order: 2 }] } as never;
        expect(storyboardShotName('r3', p)).toBe('Storyboard Shot 2C');   // H-RUN-32: never "Storyboard Shot 7"
        const rows = (p as { shotRows: never[] }).shotRows, scenes = (p as { scenes: never[] }).scenes;
        for (const r of rows) expect(storyboardShotName((r as { id: string }).id, p)).toBe(`Storyboard Shot ${getShotLabel(r, scenes, rows)}`);   // ONE rule with shot-label
    });
    it('no AD namer counts positions any more', () => {
        expect(src('src/lib/assistant-director/ad-delete-tools.ts')).not.toMatch(/Storyboard Shot \$\{i \+ 1\}|timeline Shot \$\{i \+ 1\}/);
        expect(src('src/lib/assistant-director/ad-state-report.ts')).not.toMatch(/`Shot \$\{n \+ 1\}/);
        expect(src('src/components/vpb/ltx/muybridge-handle.ts')).not.toMatch(/`#\$\{i \+ 1\} \$\{s\.id\}/);
    });
});

describe('H-RUN-47 a copied clip owns its sound', () => {
    const clip = (id: string, trackIndex: number, type: string, linked?: string[]) =>
        ({ id, assetId: null, type, startTime: 2, duration: 1, trimStart: 0, trimEnd: 0, speed: 1, trackIndex, ...(linked ? { linkedClipIds: linked } : {}) }) as unknown as TimelineClip;
    it('Duplicate copies the linked sound too, and no copy links back to an original', () => {
        const model = {
            assets: [], bins: {}, activeTimelineId: 'tl-1',
            timelines: [{ id: 'tl-1', name: 'T', createdAt: 0, subtitles: [],
                tracks: [{ id: 'v4', name: 'V4', kind: 'video' }, { id: 'a4', name: 'A4', kind: 'audio' }],
                clips: [clip('v', 0, 'video', ['a']), clip('a', 1, 'audio', ['v'])] }],
        } as unknown as EditorState['editorModel'];
        const next = vendorDuplicate(createInitialEditorState(model, { ...DEFAULT_LAYOUT }), ['v']);
        const clips = next.editorModel.timelines[0].clips;
        expect(clips).toHaveLength(4);
        const copies = clips.filter((c) => c.id !== 'v' && c.id !== 'a');
        const ids = new Set(copies.map((c) => c.id));
        for (const c of copies) {
            expect(c.startTime).toBe(3);
            expect(c.linkedClipIds?.every((l) => ids.has(l)), 'a copy links only to copies').toBe(true);
        }
        expect(clips.find((c) => c.id === 'a')!.linkedClipIds).toEqual(['v']);   // the original's sound is untouched
    });
});

describe('H-RUN-10 the Bin card shows the ITEM\'s name (what rename writes)', () => {
    it('name = the item label, and the card renames the item, not the active take', () => {
        expect(binCardName({ label: 'QA name', mediaKey: 'shot-img:x/y.png' })).toBe('QA name');
        const card = src('src/components/vpb/BinAssetCard.tsx');
        expect(card).toContain('{binCardName(asset, ');   // bin-labels: + where it plays (Shot · Take); still the ITEM, never displayAsset
        expect(card).toContain('onRenameStart(asset)');
        expect(card).not.toContain("{displayAsset.label || displayAsset.mediaKey.split('/').pop() || '—'}");
    });
});

describe('H-RUN-43 / H-RUN-60 new AD tools = the app\'s own actions, with their honesty lock', () => {
    it('deleteBinItem: the Bin\'s own delete, asks first, read back from the Bin', async () => {
        const t = getADTool('deleteBinItem')!;
        expect(t).toBeTruthy();
        expect(CONFIRMS.deleteBinItem).toBeTruthy();
        useProjectStore.setState({ project: { id: 'p', name: 'P', binAssets: [{ id: 'ba-1', label: 'Shot 5 last frame', mediaKey: 'k', type: 'image', createdAt: 1 }], shotRows: [], scenes: [], bibleEntities: [] } as never });
        expect(t.destroys!({ id: 'ba-1' })).toMatch(/Delete "Shot 5 last frame" from the Bin\?/);
        const r = await t.run({ id: 'ba-1' });
        expect(r.ok, r.message).toBe(true);
        expect(useProjectStore.getState().project!.binAssets).toEqual([]);
        expect((await CONFIRMS.deleteBinItem({ id: 'ba-1' }, r, { changes: [] })).ok).toBe(true);
        expect((await t.run({ id: 'ba-1' })).ok).toBe(false);
        expect(src('src/lib/assistant-director/ad-bin-tools.ts')).toContain('removeBinAsset(id)');
    });
    it('openSettings is NOT an AD tool (owner 2026-11-11: Settings is the director\'s own room)', () => {
        expect(getADTool('openSettings')).toBeUndefined();
    });
    it('no viewer on screen → "none" (showBinItem then fails loudly); the door never no-ops silently', async () => {
        expect(await readQuickLook('ba-x', 0)).toBe('none');
        expect(src('src/components/vpb/BinDrawer.tsx')).not.toMatch(/if \(idx < 0\) return;/);
        expect(src('src/components/vpb/BinQuickLook.tsx')).toContain('data-asset-ids=');
    });
});

describe('H-RUN-5 "Matte (no background)" lists the picture engines too', () => {
    it('any ask that says background = both lists', () => {
        const r = resolveToolJob('Matte (no background)');
        expect(r.kind === 'engines' && r.queries.map((q) => q.job)).toEqual(['remove-background', 'video-matte']);
    });
});

describe('H-RUN-27 plain film words', () => {
    it('"slow push in", "a gentle pan", "bird\'s eye", "low angle"', () => {
        expect(parseMoveTerm('slow push in')).toBe('push-in');
        expect(parseMoveTerm('a gentle pan')).toBe('pan');
        expect(parseCameraValue('angle', "bird's eye")).toBe('overhead');
        expect(parseCameraValue('angle', 'low angle')).toBe('low');
    });
});

describe('H-RUN-30 a light is drawn in its colour', () => {
    it('"red neon sign" is red, a neon with no colour word takes the shelf\'s red, a plain lamp keeps its warmth', () => {
        expect(lightColor({ name: 'red neon sign', warmth: 'neutral' })).not.toBe(WARMTH_COLORS.neutral);
        expect(lightColor({ name: 'sign', kind: 'neon' })).toBe(lightColor({ name: 'red neon sign' }));
        expect(lightColor({ name: 'table lamp', warmth: 'warm' })).toBe(WARMTH_COLORS.warm);
    });
});

describe('H-RUN-16 a new scene heading names a real place', () => {
    it('a known place the words name; a place said; else null (the AD asks), never "[LOCATION]"', () => {
        useProjectStore.setState({ project: { id: 'p', name: 'P', scenes: [{ id: 's', heading: "INT. ROSIE'S DINER - NIGHT", order: 0 }], bibleEntities: [{ id: 'l', type: 'location', name: 'Parking Lot' }], shotRows: [], binAssets: [] } as never });
        expect(sceneHeadingFor("Maya comes back to Rosie's Diner.")).toBe("INT. ROSIE'S DINER - NIGHT");
        expect(sceneHeadingFor('They fight in the parking lot at night.')).toBe('INT. PARKING LOT - NIGHT');
        expect(sceneHeadingFor('Something happens.', 'the docks')).toBe('INT. THE DOCKS - DAY');
        expect(sceneHeadingFor('Something happens.')).toBeNull();
    });
});

describe('H-RUN-26 the screenplay\'s action lines place people (not only "behind the counter")', () => {
    const plan: FloorPlan = {
        id: 'p', actors: [],
        walls: [
            { id: 'w1', name: 'North', a: { x: 0, y: 0 }, b: { x: 14, y: 0 } }, { id: 'w2', name: 'East', a: { x: 14, y: 0 }, b: { x: 14, y: 9 } },
            { id: 'w3', name: 'South', a: { x: 14, y: 9 }, b: { x: 0, y: 9 } }, { id: 'w4', name: 'West', a: { x: 0, y: 9 }, b: { x: 0, y: 0 } },
        ],
        openings: [{ id: 'o3', kind: 'door', side: 'East', at: 1.5, w: 0.9, name: 'front door' }],
        pieces: [{ id: 'c', name: 'long counter', x: 7, y: 6.3, w: 8.5, d: 0.7 }],
    } as unknown as FloorPlan;
    it('"SAL wipes the counter. MAYA enters, soaked." → Sal behind the counter, Maya just inside the front door', () => {
        const spots = scriptStaging(['SAL (50s, cook) wipes the counter. MAYA (20s) enters, soaked.'], [{ id: 'sal', name: 'Sal' }, { id: 'maya', name: 'Maya' }], plan);
        const sal = spots.find((s) => s.id === 'sal')!, maya = spots.find((s) => s.id === 'maya')!;
        expect(sal.where).toBe('behind the long counter');
        expect(sal.spot!.y).toBeGreaterThan(6.65);                       // the far side from the room's middle
        expect(maya.where).toBe('just inside the front door');
        expect(Math.hypot(maya.spot!.x - 14, maya.spot!.y - 1.5)).toBeLessThan(2);
        expect(scriptStaging(['Maya walks to the counter.'], [{ id: 'maya', name: 'Maya' }], plan)).toEqual([]);   // a move is not a start
    });
});

describe('H-RUN-31 the Prompt Composer writes from the card\'s action and the scene\'s time', () => {
    const base = {
        shotName: '1D', stagingText: 'Staging: Warm hard sunlight comes through the street windows. Lamps glow over the booths.',
        sceneActionLines: [], moment: 'SAL wipes the counter.',
        parts: { size: 'Full', lensMm: 50, distanceM: 3, foreground: [], middle: [], background: { people: [], text: '' } } as never,
    };
    it('an edited card action makes the paragraph stale; night drops daylight words', () => {
        const a = buildShotFacts({ ...base, shotAction: 'Medium on Sal as he drops the rag.', time: 'NIGHT' });
        const b = buildShotFacts({ ...base, shotAction: 'Close on Maya.', time: 'NIGHT' });
        expect(factsHash(a)).not.toBe(factsHash(b));
        expect(factsSheet(a)).toContain('Medium on Sal as he drops the rag.');
        expect(factsSheet(a)).toMatch(/night: no daylight/);
        expect(a.light).not.toMatch(/sunlight/i);
        expect(a.light).toMatch(/Lamps glow/);
        expect(src('src/lib/shot-description/write.ts')).toMatch(/shotAction: row\.action/);
    });
});
