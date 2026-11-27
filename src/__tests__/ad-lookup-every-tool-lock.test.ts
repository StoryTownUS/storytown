// @vitest-environment jsdom
/* ad-lookup-2 LOCK (owner GO 2026-11-25, boards/operations.md "Graph = one lookup inside tool calls"): EVERY AD tool that
   changes the project has ONE row in ad-target-check TARGET_PARAMS — its target params (looked up by THE lookup before it
   runs or asks), or `targets: none` + a one-line reason. A new changing tool missing from the table fails the build.
   Params still on their tool's own finder are `not-yet` and listed in ad-lookup-baseline.json (shrink-only).
   Per new kind: one / none / several. Replays: two Bible cards named "Leo" → asked; moveClips on "the music clip" with two
   music clips → asked, nothing moved; two timelines with Shot 1A → the choices say which timeline. No paid calls. */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { useProjectStore } from '@/stores/project-store';
import { useSegments } from '@/stores/segment-store';
import { createProject, createScene, createShotRow, type BibleEntity, type BinAsset } from '@/lib/schema';
import type { Segment } from '@/lib/segments';
import { AD_TOOLS, getADTool } from '@/lib/assistant-director/ad-tools';
import { READ_ONLY } from '@/lib/assistant-director/ad-change-check';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { resolveTarget, type Lookup, type LookupWorld } from '@/lib/assistant-director/ad-lookup';
import { TARGET_PARAMS, lookupTableGaps, notYetParams, lookUpTargets } from '@/lib/assistant-director/ad-target-check';
import type { CanvasCardRow } from '@/lib/assistant-director/ad-canvas-read';
import { registerMuybridgeReader, registerTimelineEditDoor, registerCanvasCardDoors, type TimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';

/** The baseline may only SHRINK: raise this number = a review-visible edit of this file. */
const BASELINE_MAX = 125;
const baseline = (JSON.parse(readFileSync('src/lib/assistant-director/ad-lookup-baseline.json', 'utf8')) as { notYet: string[] }).notYet;

describe('the lookup table covers every tool that changes the project', () => {
    it('every AD tool is READ_ONLY or has a row (target params, or none + why)', () => {
        expect(lookupTableGaps(AD_TOOLS, READ_ONLY)).toEqual([]);
    });
    it('a planted changing tool with no row FAILS with the lock message', () => {
        expect(lookupTableGaps([...AD_TOOLS, { key: 'plantedPaintTool' }], READ_ONLY))
            .toEqual(['plantedPaintTool changes the project — add it to the lookup table (its target params, or none + why)']);
        // …and a planted READ_ONLY tool needs no row
        expect(lookupTableGaps([{ key: 'readProject' }], READ_ONLY)).toEqual([]);
    });
    it('every row names a real tool and its real params; every `none` has a reason', () => {
        for (const [tool, spec] of Object.entries(TARGET_PARAMS)) {
            const def = getADTool(tool);
            expect(def, tool).toBeDefined();
            if (typeof spec === 'string') { expect(spec.length, tool).toBeGreaterThan(20); continue; }
            expect(Object.keys(spec).length, `${tool}: an empty row — say none + why instead`).toBeGreaterThan(0);
            for (const p of Object.keys(spec)) expect(def!.params.some((x) => x.id === p), `${tool}.${p}`).toBe(true);
        }
    });
    it('not-yet params = ad-lookup-baseline.json exactly, and the baseline only shrinks', () => {
        const now = notYetParams();
        const added = now.filter((x) => !baseline.includes(x));
        const wired = baseline.filter((x) => !now.includes(x));
        expect(added, `${added.join(', ')}: wire it through THE lookup (a kind in ad-lookup.ts) — the baseline never grows`).toEqual([]);
        expect(wired, `${wired.join(', ')}: wired now — delete its line from ad-lookup-baseline.json and lower BASELINE_MAX`).toEqual([]);
        expect(baseline.length).toBeLessThanOrEqual(BASELINE_MAX);
        expect(new Set(baseline).size).toBe(baseline.length);
    });
    it('moveClips and setTimelineOrder are wired', () => {
        expect(TARGET_PARAMS.moveClips).toEqual({ clipId: 'clip', trackId: 'track' });
        expect(TARGET_PARAMS.setTimelineOrder).toEqual({ shotId: 'play-shot', goesRightAfter: 'play-shot' });
    });
});

/* ─── the new kinds: one / none / several ─── */
const bible = (id: string, type: BibleEntity['type'], name: string, description = ''): BibleEntity => ({ id, type, name, description } as BibleEntity);
const bin = (id: string, label: string, type = 'image'): BinAsset => ({ id, label, type, mediaKey: `k-${id}`, createdAt: 1 } as unknown as BinAsset);
const clipOf = (id: string, trackId: string, start: number, end: number, name: string, kind = 'audio') =>
    ({ id, trackId, trackName: trackId, kind, start, end, duration: end - start, name, assetId: null, sourceIn: 0, sourceOut: null, speed: 1, muted: false });
const snapOf = (over: Partial<TimelineSnapshot> = {}): TimelineSnapshot => ({
    shots: [], timeline: { id: 'tl1', name: 'Timeline' }, otherTimelines: [{ id: 'tl2', name: 'Timeline — Finished' }],
    tracks: [{ id: 'V1', name: 'V1', kind: 'video', muted: false, locked: false }, { id: 'A1', name: 'A1', kind: 'audio', muted: false, locked: false },
        { id: 'A2', name: 'Music', kind: 'audio', muted: false, locked: false }, { id: 'A3', name: 'Music', kind: 'audio', muted: false, locked: false }],
    clips: [clipOf('c-v', 'V1', 0, 5, 'Shot 1A', 'video'), clipOf('c-m1', 'A1', 0, 30, 'Music — Theme'), clipOf('c-m2', 'A2', 30, 60, 'Music — Outro'), clipOf('c-vo', 'A1', 30, 40, 'Voice Over')],
    segments: [], pictures: [], drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 60, ...over,
} as unknown as TimelineSnapshot);
const row = (id: string, kind: string, name: string, state = ''): CanvasCardRow => ({ id, kind, name, state, into: [], out: [], x: 0, y: 0, line: '' } as unknown as CanvasCardRow);

function world(): LookupWorld {
    const p = createProject('Kinds');
    const sc1 = createScene('INT. DINER - NIGHT', 0); sc1.id = 'sc1';
    const sc2 = createScene('EXT. ROOF - DAY', 1); sc2.id = 'sc2';
    const sc3 = createScene('EXT. ROOF - DAY', 2); sc3.id = 'sc3';
    p.scenes = [sc1, sc2, sc3];
    p.shotRows = [createShotRow('sc1', 0, 'Leo waits.', { id: 'sr-a' })];
    p.bibleEntities = [bible('b-leo', 'character', 'Leo', 'the bartender'), bible('b-leo-bar', 'location', 'Leo', 'his bar'), bible('b-maya', 'character', 'Maya'), bible('b-hall', 'location', 'Concert Hall')];
    p.binAssets = [bin('ba-1', 'Rooftop still'), bin('ba-2', 'Take B'), bin('ba-3', 'Take B')];
    return {
        project: p, segments: [], timeline: snapOf(),
        canvas: [row('n-up1', 'tool:upscale', "Shot 1A's Upscale v1", 'made'), row('n-up2', 'tool:upscale', "Shot 1A's Upscale v2", 'not made'), row('n-note', 'sticky', '"buy milk"')],
        scenes: [{ sceneId: 'sc1', number: 1, heading: 'INT. DINER - NIGHT' }, { sceneId: 'sc2', number: 2, heading: 'EXT. ROOF - DAY' }, { sceneId: 'sc3', number: 3, heading: 'EXT. ROOF - DAY' }],
        looseScene: (id) => id === 'loose-1',
    };
}
const one = (l: Lookup) => (l.status === 'one' ? l.target.id : l.status);
const names = (l: Lookup) => (l.status === 'several' ? l.choices.map((c) => c.plainName) : []);

describe('ad-lookup-2 kinds (one / none / several)', () => {
    const w = world();
    it('bible-card (findBibleCard): by name or id; two cards named Leo → several, told apart by kind', () => {
        expect(one(resolveTarget('bible-card', 'maya', w))).toBe('b-maya');
        expect(one(resolveTarget('bible-card', 'b-hall', w))).toBe('b-hall');
        expect(one(resolveTarget('bible-card', 'Nobody', w))).toBe('none');
        expect(names(resolveTarget('bible-card', 'Leo', w))).toEqual(['Leo (character)', 'Leo (place)']);
    });
    it('bible-person / bible-place only look among people / places', () => {
        expect(one(resolveTarget('bible-person', 'Leo', w))).toBe('b-leo');
        expect(one(resolveTarget('bible-place', 'Leo', w))).toBe('b-leo-bar');
        expect(one(resolveTarget('bible-person', 'Concert Hall', w))).toBe('none');
    });
    it('bin-item: by id or label; two items with one label → several', () => {
        expect(one(resolveTarget('bin-item', 'rooftop still', w))).toBe('ba-1');
        expect(one(resolveTarget('bin-item', 'ba-2', w))).toBe('ba-2');
        const none = resolveTarget('bin-item', 'ba-gone', w);
        expect(none.status === 'none' && none.reason).toMatch(/Bin item.*listBin/);
        expect(resolveTarget('bin-item', 'Take B', w).status).toBe('several');
    });
    it('clip: by id, "A1 at 35 s", or words; "the music clip" with two → several', () => {
        expect(one(resolveTarget('clip', 'c-vo', w))).toBe('c-vo');
        expect(one(resolveTarget('clip', 'A1 at 35 s', w))).toBe('c-vo');
        expect(one(resolveTarget('clip', 'the voice over clip', w))).toBe('c-vo');
        expect(one(resolveTarget('clip', 'the trumpet clip', w))).toBe('none');
        const music = resolveTarget('clip', 'the music clip', w);
        expect(music.status).toBe('several');
        expect(names(music).join(' | ')).toMatch(/"Music — Theme".*\| .*"Music — Outro"/);
        expect(names(music).join(' ')).not.toMatch(/c-m\d/);
        expect(one(resolveTarget('clip', 'c-m1', { ...w, timeline: null }))).toBe('none'); // Muybridge closed
    });
    it('track: by id or name; two tracks named Music → several (sound / video said)', () => {
        expect(one(resolveTarget('track', 'V1', w))).toBe('V1');
        expect(one(resolveTarget('track', 'track a1', w))).toBe('A1');
        expect(one(resolveTarget('track', 'V9', w))).toBe('none');
        expect(names(resolveTarget('track', 'music', w))).toEqual(['track Music (sound, 1 clip)', 'track Music (sound, 0 clips)']);
    });
    it('timeline: by its tab name (dashes alike) or id; two tabs with one name → several, the open one said', () => {
        expect(one(resolveTarget('timeline', 'timeline - finished', w))).toBe('tl2');
        expect(one(resolveTarget('timeline', 'Cut 3', w))).toBe('none');
        const twins = { ...w, timeline: snapOf({ otherTimelines: [{ id: 'tl2', name: 'Timeline' }] }) };
        expect(names(resolveTarget('timeline', 'Timeline', twins))).toEqual(['"Timeline" (the open one)', '"Timeline" (another tab)']);
    });
    it('canvas-card: by id or on-screen name; "Shot 1A\'s Upscale" fits two → several', () => {
        expect(one(resolveTarget('canvas-card', "Shot 1A's Upscale v2", w))).toBe('n-up2');
        expect(one(resolveTarget('canvas-card', 'n-note', w))).toBe('n-note');
        expect(one(resolveTarget('canvas-card', 'grade', w))).toBe('none');
        expect(resolveTarget('canvas-card', 'upscale', w).status).toBe('several');
        expect(one(resolveTarget('canvas-card', 'n-note', { ...w, canvas: null }))).toBe('none'); // canvas closed
    });
    it('scene (scenesNamed): number / id / heading; two scenes with one heading → several (never the first)', () => {
        expect(one(resolveTarget('scene', '1', w))).toBe('sc1');
        expect(one(resolveTarget('scene', 'scene 2', w))).toBe('sc2');
        expect(one(resolveTarget('scene', 'diner', w))).toBe('sc1');
        expect(one(resolveTarget('scene', 'loose-1', w))).toBe('loose-1');
        expect(one(resolveTarget('scene', 'EXT. BEACH', w))).toBe('none');
        expect(names(resolveTarget('scene', 'EXT. ROOF - DAY', w))).toEqual(['Scene 2 (EXT. ROOF - DAY)', 'Scene 3 (EXT. ROOF - DAY)']);
    });
    it('play-shot: a Storyboard shot by code, or the play order\'s own card id', () => {
        expect(one(resolveTarget('play-shot', '1A', w))).toBe('sr-a');
        expect(one(resolveTarget('play-shot', 'shot-4', w))).toBe('shot-4');
        expect(one(resolveTarget('play-shot', '9Z', w))).toBe('none');
    });
});

/* ─── replays through the executor (the real path) ─── */
const seg = (id: string, row: string | undefined, start: number, timelineId = 'tl1'): Segment => ({
    id, timelineId, trackId: 'V1', start, duration: 5, job: 'text-to-video', prompt: 'x', ...(row ? { shotRowId: row } : {}), source: {}, status: 'idle', createdAt: start,
} as unknown as Segment);

describe('replays', () => {
    beforeEach(() => {
        const w = world();
        useProjectStore.setState({ project: w.project } as never);
        useSegments.getState().setAll([]);
        registerMuybridgeReader(() => snapOf({ segments: useSegments.getState().segments.map((s) => ({ id: s.id, trackId: s.trackId, start: s.start, end: s.start + s.duration, job: s.job, status: s.status })) } as never));
        registerCanvasCardDoors(null);
    });

    it('two Bible cards named "Leo" → the director is asked which; nothing changed', async () => {
        const before = JSON.stringify(useProjectStore.getState().project?.bibleEntities);
        for (const call of [{ tool: 'deleteBibleCard', args: { cardId: 'Leo' } }, { tool: 'makeBiblePicture', args: { card: 'Leo' } }]) {
            const out = await executeADTool(call);
            expect(out.status, call.tool).toBe('error');
            if (out.status !== 'error') continue;
            expect(out.result.errorKind).toBe('ask-director');
            expect(out.result.message).toMatch(/"Leo" fits 2 — Leo \(character\), Leo \(place\)\. Which one\?/);
            expect(out.result.message).not.toMatch(/b-leo/);
            expect(out.lookup?.[0]).toMatchObject({ status: 'several', choices: 2 });
        }
        expect(JSON.stringify(useProjectStore.getState().project?.bibleEntities)).toBe(before);
    });

    it('moveClips on "the music clip" with two music clips → asked, nothing moved', async () => {
        const calls: string[] = [];
        registerTimelineEditDoor(new Proxy({}, { get: (_t, k) => () => { calls.push(String(k)); return undefined; } }) as never);
        try {
            const out = await executeADTool({ tool: 'moveClips', args: { clipId: 'the music clip', time: 70 } });
            expect(out.status).toBe('error');
            if (out.status === 'error') {
                expect(out.result.errorKind).toBe('ask-director');
                expect(out.result.message).toMatch(/"the music clip" fits 2 — .*Music — Theme.*Music — Outro.*Which one\? Nothing was changed\./);
            }
            expect(calls).toEqual([]); // the editor was never touched
            // one music clip by its name → the tool gets THAT clip's id (and the track by name)
            const looked = lookUpTargets('moveClips', { clipId: 'Music — Outro', time: 70, trackId: 'A1' }, { ...world(), timeline: snapOf() });
            expect(looked.stop).toBeUndefined();
            expect(looked.args).toMatchObject({ clipId: 'c-m2', trackId: 'A1' });
        } finally { registerTimelineEditDoor(null); }
    });

    it('two timelines with Shot 1A → the choices say which timeline', async () => {
        useSegments.getState().setAll([seg('seg-a', 'sr-a', 0, 'tl1'), seg('seg-f', 'sr-a', 0, 'tl2')]);
        const out = await executeADTool({ tool: 'setVideoEngine', args: { segmentId: '1A', engine: 'best' } });
        expect(out.status).toBe('error');
        if (out.status === 'error') {
            expect(out.result.errorKind).toBe('ask-director');
            expect(out.result.message).toMatch(/Shot 1A on Timeline, Shot 1A on Timeline — Finished\. Which one\?/);
        }
    });

    it('setTimelineOrder by Storyboard code → the play order gets the row id', () => {
        const looked = lookUpTargets('setTimelineOrder', { mode: 'put', shotId: '1A', goesRightAfter: 'shot-2' });
        expect(looked.stop).toBeUndefined();
        expect(looked.args).toMatchObject({ shotId: 'sr-a', goesRightAfter: 'shot-2' });
    });
});
