// @vitest-environment jsdom
/* ad-lookup-3 LOCK (owner GO 2026-11-25). G-37: moveClips "Shot 1A" → Shot 1A's V1 clip + its linked A1 sound on the open
   timeline (the editor's own linked group), then moveClips' own overlap check runs. G-38: a target the BRAIN picked when the
   director didn't say which ("move the shot one second later", 6 shots, none open) → asked "Which shot?", nothing moved;
   named / on screen / named in the last 2 turns / the only shot → runs. The tool-step record says lookup.grounded.
   ad-lookup-4 G-39: 'recent' = the last 2 turns name exactly ONE shot (the director's words first, else the AD's); 2+ → asked.
   No paid calls anywhere in this file. */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useProjectStore } from '@/stores/project-store';
import { useSegments } from '@/stores/segment-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { createProject, createScene, createShotRow } from '@/lib/schema';
import type { Segment } from '@/lib/segments';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { resolveTarget, liveWorld } from '@/lib/assistant-director/ad-lookup';
import { registerMuybridgeReader, registerTimelineEditDoor, registerCanvasCardDoors, type TimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';
import type { TimelineEditView } from '@/components/vpb/ltx/timeline-edit-door';

const CODES = ['a', 'b', 'c', 'd', 'e', 'f'];
type C = TimelineEditView['clips'][number];
let clips: C[] = [];
let moves: string[] = [];
const clip = (id: string, track: 'V1' | 'A1', start: number, link: string): C => ({
    id, trackId: track, trackName: track, kind: track === 'V1' ? 'video' : 'audio', start, end: start + 5, duration: 5, speed: 1,
    locked: false, maxDuration: null, linkedClipIds: [link],
});
const tracks = [{ id: 'V1', name: 'V1', kind: 'video', locked: false, muted: false, subtitle: false }, { id: 'A1', name: 'A1', kind: 'audio', locked: false, muted: false, subtitle: false }];
const view = (): TimelineEditView => ({ clips: clips.map((c) => ({ ...c })), tracks, inPoint: null, outPoint: null, playhead: 0, canUndo: false, canRedo: false,
    clipboard: [], timeline: { id: 'tl1', name: 'Timeline' }, timelines: [{ id: 'tl1', name: 'Timeline' }] });
const segs = () => useSegments.getState().segments;

/** `n` shots 1A… each = a V1 clip + its linked A1 sound, `every` seconds apart (5 = back to back). */
function setUp(n: number, every: number) {
    const p = createProject('Grounded');
    const sc = createScene('INT. HALL - NIGHT', 0); sc.id = 'sc1';
    p.scenes = [sc];
    p.shotRows = CODES.slice(0, n).map((k, i) => createShotRow('sc1', i, `Beat ${k}.`, { id: `sr-${k}` }));
    useProjectStore.setState({ project: p } as never);
    useSegments.getState().setAll(CODES.slice(0, n).map((k, i) => ({ id: `seg-${k}`, timelineId: 'tl1', trackId: 'V1', start: i * every, duration: 5,
        job: 'text-to-video', prompt: 'x', shotRowId: `sr-${k}`, clipId: `v-${k}`, source: {}, status: 'done', createdAt: i } as unknown as Segment)));
    useSegments.setState({ selectedIds: [] } as never);
    clips = CODES.slice(0, n).flatMap((k, i) => [clip(`v-${k}`, 'V1', i * every, `s-${k}`), clip(`s-${k}`, 'A1', i * every, `v-${k}`)]);
    moves = [];
    registerMuybridgeReader(() => ({
        shots: [], timeline: { id: 'tl1', name: 'Timeline' }, otherTimelines: [], tracks, clips: view().clips,
        segments: segs().map((s) => ({ id: s.id, trackId: s.trackId, start: s.start, end: s.start + s.duration, job: s.job, status: s.status, clipId: (s as unknown as { clipId: string }).clipId })),
        pictures: [], drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 60,
    } as unknown as TimelineSnapshot));
    registerTimelineEditDoor({
        read: view,
        move: (id: string, start: number) => { // the drag's plain grab: the clip + its linked piece by one delta
            const c = clips.find((x) => x.id === id)!; const dt = start - c.start;
            const group = new Set([id, ...c.linkedClipIds]);
            clips = clips.map((x) => (group.has(x.id) ? { ...x, start: x.start + dt, end: x.end + dt } : x));
            moves.push(id);
        },
    } as never);
    registerCanvasCardDoors(null);
}
const chat = (...said: Array<[('user' | 'assistant'), string]>) =>
    useADConversationStore.setState({ turns: said.map(([role, content]) => ({ role, content })), jobProjectId: null, shotFocus: null } as never);
const startOf = (id: string) => clips.find((c) => c.id === id)!.start;
/** What the brain sends for "one second later" on Shot X. */
const brainMoves = (shot: string, to: number) => executeADTool({ tool: 'moveClips', args: { clipId: shot, time: to } }, { fromModel: true });

afterEach(() => { registerTimelineEditDoor(null); chat(); });

describe('G-37: a shot\'s name as a clip', () => {
    beforeEach(() => setUp(6, 5));
    it('"Shot 1A" / "1A" → Shot 1A\'s V1 clip + its A1 sound (the editor\'s linked group)', async () => {
        for (const said of ['Shot 1A', '1A']) {
            const f = resolveTarget('clip', said, await liveWorld());
            expect(f.status, said).toBe('one');
            if (f.status !== 'one') continue;
            expect(f.target).toMatchObject({ id: 'v-a', segmentId: 'seg-a', group: ['v-a', 's-a'] });
            expect(f.target.plainName).toBe('Shot 1A\'s clips (V1 0–5 s + A1 0–5 s)');
        }
    });
    it('replay: moveClips "Shot 1A" one second later → found, then the overlap check refuses (Shot 1B is there)', async () => {
        chat(['user', 'Move Shot 1A one second later']);
        const out = await brainMoves('Shot 1A', 1);
        expect(JSON.stringify(out)).not.toMatch(/Not on the open timeline/);
        expect(out.lookup?.[0]).toMatchObject({ param: 'clipId', status: 'one', grounded: 'named' });
        expect(out.status).toBe('error'); // moveClips' own overlap check, not the lookup
        if (out.status === 'error') expect(out.result.message).toMatch(/^Moving it to 1 s would land on top of .* Nothing was changed\./);
        expect(moves).toEqual([]);
    });
});

describe('G-38: the app stops a guessed target', () => {
    beforeEach(() => setUp(6, 10));
    it('"move the shot one second later", 6 shots, none open → asked "Which shot?", nothing moved', async () => {
        chat(['user', 'Move the shot one second later']);
        const before = JSON.stringify(clips);
        const out = await brainMoves('Shot 1A', 1);
        // ad-approval-loop-2: "Which shot?" is the choice card — a button per shot (plain names; ids only as values).
        expect(out.status).toBe('needs-approval');
        if (out.status === 'needs-approval') {
            expect(out.prompt).toMatch(/^Which shot/);
            expect(out.choices?.map((c) => c.label)).toEqual(['Shot 1A', 'Shot 1B', 'Shot 1C', 'Shot 1D', 'Shot 1E', 'Shot 1F']);
        }
        expect(out.lookup?.[0]).toMatchObject({ grounded: 'asked' });
        expect(JSON.stringify(clips)).toBe(before);
    });
    it('"move Shot 1B one second later" → runs on Shot 1B', async () => {
        chat(['user', 'move Shot 1B one second later']);
        const out = await brainMoves('Shot 1B', 11);
        expect(out.status).toBe('done');
        expect(out.lookup?.[0]).toMatchObject({ grounded: 'named' });
        expect([startOf('v-b'), startOf('s-b')]).toEqual([11, 11]);
    });
    it('Shot 1B open on screen + "move it" → runs', async () => {
        chat(['user', 'move it one second later']);
        useSegments.setState({ selectedIds: ['seg-b'] } as never);
        const out = await brainMoves('Shot 1B', 11);
        expect(out.status).toBe('done');
        expect(out.lookup?.[0]).toMatchObject({ grounded: 'on-screen' });
        expect(startOf('v-b')).toBe(11);
    });
    it('"look at Shot 1C", then "move it" → runs on 1C (named in the last 2 turns)', async () => {
        chat(['user', 'look at Shot 1C'], ['assistant', 'Shot 1C runs 20–25 s on V1 with its sound on A1.'], ['user', 'move it one second later']);
        const out = await brainMoves('Shot 1C', 21);
        expect(out.status).toBe('done');
        expect(out.lookup?.[0]).toMatchObject({ grounded: 'recent' });
        expect(startOf('v-c')).toBe(21);
        // the brain picking ANOTHER shot for "it" is still a guess
        const guess = await brainMoves('Shot 1A', 1);
        expect(guess.lookup?.[0]).toMatchObject({ grounded: 'asked' });
    });
    it('one shot in the project + "move the shot" → runs (nothing to guess)', async () => {
        setUp(1, 10);
        chat(['user', 'move the shot one second later']);
        const out = await brainMoves('Shot 1A', 1);
        expect(out.status).toBe('done');
        expect(out.lookup?.[0]).toMatchObject({ grounded: 'only-one' });
        expect(startOf('s-a')).toBe(1);
    });
    it('an approved click / an app-run call is never re-judged', async () => {
        chat(['user', 'Move the shot one second later']);
        const out = await executeADTool({ tool: 'moveClips', args: { clipId: 'Shot 1A', time: 1 } });
        expect(out.status).toBe('done');
        expect(out.lookup?.[0].grounded).toBeUndefined();
    });
});

describe('G-39: "recent" counts only ONE named shot', () => {
    beforeEach(() => setUp(6, 5));
    it('replay: the AD\'s last reply named 1A and 1B, "move the shot one second later" → asked (1A, 1B first), nothing moved', async () => {
        chat(['user', 'tidy up the timeline'], ['assistant', 'Moving Shot 1A one second later would land it on top of Shot 1B\'s clips. Nothing was changed.'],
            ['user', 'Move the shot one second later on the timeline.']);
        const before = JSON.stringify(clips);
        for (const [shot, to] of [['Shot 1B', 6], ['Shot 1A', 1]] as const) {
            const out = await brainMoves(shot, to);
            expect(out.status, shot).toBe('needs-approval'); // ad-approval-loop-2: the choice card, 1A and 1B first
            if (out.status === 'needs-approval') expect(out.choices?.slice(0, 3).map((c) => c.label)).toEqual(['Shot 1A', 'Shot 1B', 'Shot 1C']);
            expect(out.lookup?.[0]).toMatchObject({ grounded: 'asked' });
        }
        expect(JSON.stringify(clips)).toBe(before);
        expect(moves).toEqual([]);
    });
    it('the AD\'s last reply named only 1C + "move it" → runs on 1C', async () => {
        chat(['user', 'what is at 10 s?'], ['assistant', 'Shot 1C sits at 10–15 s on V1.'], ['user', 'move it to 30 s']);
        const out = await brainMoves('Shot 1C', 30);
        expect(out.status).toBe('done');
        expect(out.lookup?.[0]).toMatchObject({ grounded: 'recent' });
        expect(startOf('v-c')).toBe(30);
    });
    it('the director said "look at 1B", the AD mentioned 1A and 1B → "move it" = 1B (the director\'s words first)', async () => {
        chat(['user', 'look at Shot 1B'], ['assistant', 'Shot 1B starts right where Shot 1A ends.'], ['user', 'move it to 30 s']);
        const guess = await brainMoves('Shot 1A', 30);
        expect(guess.lookup?.[0]).toMatchObject({ grounded: 'asked' });
        const out = await brainMoves('Shot 1B', 30);
        expect(out.status).toBe('done');
        expect(out.lookup?.[0]).toMatchObject({ grounded: 'recent' });
        expect(startOf('v-b')).toBe(30);
    });
    it('the director names 1A; the brain moves Shot 1B "to make room" (1B named just before) → asked, nothing moved', async () => {
        chat(['user', 'look at Shot 1B'], ['assistant', 'Shot 1B runs 5–10 s.'], ['user', 'move Shot 1A one second later']);
        const out = await brainMoves('Shot 1B', 30);
        // ad-approval-loop-2: the director named ANOTHER one → the choice card: the named one first, then the brain's pick.
        expect(out.status).toBe('needs-approval');
        if (out.status === 'needs-approval') expect(out.choices?.map((c) => c.label)).toEqual(['Shot 1A', 'Shot 1B']);
        expect(out.lookup?.[0]).toMatchObject({ grounded: 'asked' });
        expect(moves).toEqual([]);
    });
});
