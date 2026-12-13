// @vitest-environment jsdom
/* ═══════════════════════════════════════════════════════════════
   LOCK · AD placement says where: playhead time + what is covered (owner autopilot, muybridge-playhead 2026-11-26)
   Live 2026-11-26 (Leo test): the AD promised "at 10 seconds" while the playhead sat at 0 — the ask card said only
   "at the playhead", and Go ahead would have covered Shot 1A. So:
   1 · setPlayhead = the ruler's right-click "Move playhead here" (actions.setCurrentTime, through the timeline edit door);
       atSec or after (a shot / clip by THE lookup); refuses NaN / negative / ambiguous; read back ±1 frame.
   2 · addCardToTimeline's ask card names the card, the REAL playhead time and what it covers (plain names, no ids);
       its result says where the clip landed (read back from the new clip ids).
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AD_TOOLS, getADTool } from '@/lib/assistant-director/ad-tools';
import { confirmChange, CONFIRMS, MEDIA_CHECKED, READ_ONLY, SELF_CHECKED } from '@/lib/assistant-director/ad-change-check';
import { TARGET_PARAMS } from '@/lib/assistant-director/ad-target-check';
import { getADSkill } from '@/lib/assistant-director/ad-skills';
import { registerCanvasCardDoors, registerTimelineEditDoor, registerMuybridgeReader, getMuybridgeReader, type CanvasCardDoors } from '@/components/vpb/ltx/muybridge-handle';
import type { TimelineEditDoor } from '@/components/vpb/ltx/timeline-edit-door';
import { useSegments } from '@/stores/segment-store';
import { useSegmentWired } from '@/stores/segment-wired-store';
import { draftSegment } from '@/lib/segments';

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

/* The live case: V1 = Shot 1A 0–5 s, Shot 1C 5–10 s; A1 the same; playhead 0. */
let playhead: number;
let clips: Array<{ id: string; trackId: string; trackName: string; kind: string; start: number; end: number; duration: number; linkedClipIds: string[] }>;
const clip = (id: string, track: 'V1' | 'A1', start: number, end: number, link: string) =>
    ({ id, trackId: track, trackName: track, kind: track === 'V1' ? 'video' : 'audio', start, end, duration: end - start, linkedClipIds: [link] });
// A real Upscale card wired from Shot 1A's card (readCanvas names it "Shot 1A's Upscale (<engine>, v1)").
const CARD = { id: 'upscale-1', type: 'upscaleNode', position: { x: 300, y: 0 }, data: { versions: [{ mediaKey: 'vid:up' }], resultMediaKey: 'vid:up', videoKey: 'vid:up' } };
const SHOT_CARD = { id: 'segment-seg-a', type: 'segmentNode', position: { x: 0, y: 0 }, data: {} };
const EDGES = [{ id: 'e1', source: 'segment-seg-a', target: 'upscale-1', targetHandle: 'finish-clip-in' }];

beforeEach(() => {
    playhead = 0;
    clips = [clip('clip-a', 'V1', 0, 5, 'clip-sa'), clip('clip-sa', 'A1', 0, 5, 'clip-a'), clip('clip-c', 'V1', 5, 10, 'clip-sc'), clip('clip-sc', 'A1', 5, 10, 'clip-c')];
    const a = { ...draftSegment(), id: 'seg-a', start: 0, duration: 5, timelineId: 'tl-1', trackId: 'V1', clipId: 'clip-a' };
    const c = { ...draftSegment(), id: 'seg-c', start: 5, duration: 5, timelineId: 'tl-1', trackId: 'V1', clipId: 'clip-c' };
    useSegments.setState({ segments: [a, c] } as never);
    useSegmentWired.setState({ byId: { 'seg-a': { label: '1A' }, 'seg-c': { label: '1C' } } } as never);
    registerMuybridgeReader(() => ({
        tracks: [{ id: 'V1', name: 'V1', kind: 'video', muted: false, locked: false }, { id: 'A1', name: 'A1', kind: 'audio', muted: false, locked: false }],
        clips: clips.map((x) => ({ ...x, name: '', assetId: null, sourceIn: 0, sourceOut: null, speed: 1, muted: false })),
        segments: [
            { id: 'seg-a', job: 'text-to-video', trackId: 'V1', start: 0, end: 5, status: 'done', prompt: '', engine: null, clipId: 'clip-a' },
            { id: 'seg-c', job: 'text-to-video', trackId: 'V1', start: 5, end: 10, status: 'done', prompt: '', engine: null, clipId: 'clip-c' },
        ],
        timeline: { id: 'tl-1', name: 'Main' }, otherTimelines: [],
    }) as never);
    registerTimelineEditDoor({
        read: () => ({ clips, tracks: [{ id: 'V1', name: 'V1', kind: 'video' }, { id: 'A1', name: 'A1', kind: 'audio' }], playhead }),
        setPlayhead: (t: number) => { playhead = Math.max(0, t); },
    } as unknown as TimelineEditDoor);
    registerCanvasCardDoors({
        read: (id: string) => (id === CARD.id ? CARD : null),
        list: () => ({ nodes: [SHOT_CARD, CARD], edges: EDGES }),
        addToTimeline: async () => { clips.push(clip('clip-new', 'V1', playhead, playhead + 5, '')); return 'Put on V1.'; },
    } as unknown as CanvasCardDoors);
});

const run = (k: string, args: Record<string, unknown>) => getADTool(k)!.run(args);

describe('1 · setPlayhead = the ruler\'s "Move playhead here"', () => {
    it('one action, two doors: the door calls the editor\'s own setCurrentTime (the ruler menu\'s path)', () => {
        expect(src('src/vendor/ltx-editor/frontend/views/editor/VideoEditorTimelineEditingPanel.tsx')).toMatch(/onPlayhead=\{\(t\) => setCurrentTime\(t\)\}/);
        expect(src('src/vendor/ltx-editor/frontend/views/editor/VideoEditorTimelineEditingPanel.tsx')).toMatch(/const setCurrentTime = useCallback\(\(time: number\) => \{\s*actions\.setCurrentTime\(time\)/);
        expect(src('src/components/vpb/ltx/timeline-edit-door.ts')).toMatch(/setPlayhead: \(t\) => actions\.setCurrentTime\(t\)/);
    });
    it('honesty lock: appended last, area muybridge, ONE check list (CONFIRMS), a lookup row, no ask card', () => {
        expect(AD_TOOLS[AD_TOOLS.length - 22].key).toBe('setPlayhead'); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake) after it; rehearsal-5 +1 2026-11-28 (setClipOn); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
        const t = getADTool('setPlayhead')!;
        expect(t.area).toBe('muybridge');
        expect(t.classification).toBe('reversible');
        expect(t.destroys).toBeUndefined();
        expect([MEDIA_CHECKED.has('setPlayhead'), 'setPlayhead' in CONFIRMS, READ_ONLY.has('setPlayhead'), 'setPlayhead' in SELF_CHECKED].filter(Boolean)).toEqual([true]);
        expect(TARGET_PARAMS.setPlayhead).toEqual({ after: 'clip' });
    });
    it('atSec moves it and reads it back; the message says the time and what sits there', async () => {
        const r = await run('setPlayhead', { atSec: 10 });
        expect(r.ok, r.message).toBe(true);
        expect(playhead).toBe(10);
        expect(r.message).toBe('Moved the playhead to 0:10.0 — the end of Shot 1C (the end of the timeline).');
        expect((await confirmChange('setPlayhead', { atSec: 10 }, r)).ok).toBe(true);
        playhead = 3; // somebody moved it after → the read-back fails
        expect((await confirmChange('setPlayhead', { atSec: 10 }, r)).ok).toBe(false);
        const mid = await run('setPlayhead', { atSec: 2.5 });
        expect(mid.message).toBe('Moved the playhead to 0:02.5 — on Shot 1A.');
    });
    it('past the end → clamped to the timeline length, said so', async () => {
        const r = await run('setPlayhead', { atSec: 99 });
        expect(r.ok).toBe(true);
        expect(playhead).toBe(10);
        expect(r.message).toMatch(/only 0:10\.0 long/);
    });
    it('refuses NaN / negative / both / neither, loud, nothing moved', async () => {
        playhead = 4;
        for (const args of [{ atSec: 'soon' }, { atSec: -1 }, { atSec: Number.NaN }, {}, { atSec: 1, after: 'Shot 1C' }]) {
            const r = await run('setPlayhead', args);
            expect(r.ok, JSON.stringify(args)).toBe(false);
            expect(r.message).toMatch(/playhead did not move/);
        }
        expect(playhead).toBe(4);
    });
    it('after: "Shot 1C" → the end of its clip (10 s)', async () => {
        const r = await run('setPlayhead', { after: 'Shot 1C' });
        expect(r.ok, r.message).toBe(true);
        expect(playhead).toBe(10);
        expect((await run('setPlayhead', { after: 'Shot 1A' })).message).toBe('Moved the playhead to 0:05.0 — the end of Shot 1A and the start of Shot 1C.');
    });
    it('ambiguous → refused, choices by plain name; unknown → refused; nothing moved', async () => {
        const two = await run('setPlayhead', { after: 'the video clip' });
        expect(two).toMatchObject({ ok: false, errorKind: 'ask-director' });
        expect(two.message).toMatch(/fits 2/);
        expect(two.message).not.toMatch(/clip-/);
        const none = await run('setPlayhead', { after: 'Shot 9Z' });
        expect(none).toMatchObject({ ok: false, errorKind: 'wrong-target' });
        expect(playhead).toBe(0);
    });
    it('a door that does not move → loud failure', async () => {
        registerTimelineEditDoor({ read: () => ({ clips, tracks: [], playhead: 0 }), setPlayhead: () => {} } as unknown as TimelineEditDoor);
        const r = await run('setPlayhead', { atSec: 5 });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/still at 0:00\.0/);
        registerTimelineEditDoor(null);
        expect((await run('setPlayhead', { atSec: 5 })).message).toMatch(/Muybridge is not open/);
    });
});

describe('2 · addCardToTimeline says WHERE', () => {
    const ask = (args: Record<string, unknown>) => Promise.resolve(getADTool('addCardToTimeline')!.destroys!(args));
    it('the live case: playhead 0 → names the card, 0:00.0 and Shot 1A on V1 / A1; no internal id', async () => {
        const q = (await ask({ card: 'upscale-1' }))!;
        expect(q).toBe('Put Shot 1A\'s Upscale (no engine picked, v1) on the timeline at 0:00.0? It covers Shot 1A on V1 / A1 for the card\'s length. One Ctrl+Z takes it back.');
        expect(q).not.toMatch(/clip-|upscale-|node-|seg-/);
    });
    it('a known length: it covers what that length reaches', async () => {
        CARD.data = { ...CARD.data, durationSeconds: 7 } as typeof CARD.data;
        try {
            expect(await ask({ card: 'upscale-1' })).toMatch(/at 0:00\.0\? It covers Shot 1A, Shot 1C on V1 \/ A1 for 7 s\./);
        } finally { delete (CARD.data as Record<string, unknown>).durationSeconds; }
    });
    it('playhead at the end → "Nothing is covered (end of the timeline)"', async () => {
        playhead = 10;
        expect(await ask({ card: 'upscale-1' })).toMatch(/at 0:10\.0\? Nothing is covered \(end of the timeline\)\./);
    });
    it('leftovers-ad 5 (live: "Nothing is covered" over Shot 1E\'s empty slot at 10–15 s): an empty shot slot is named', async () => {
        playhead = 10;
        const e = { ...draftSegment(), id: 'seg-e', start: 10, duration: 5, timelineId: 'tl-1', trackId: 'V1' };
        useSegments.setState({ segments: [...useSegments.getState().segments, e] } as never);
        useSegmentWired.setState({ byId: { ...useSegmentWired.getState().byId, 'seg-e': { label: '1E' } } } as never);
        const read = getMuybridgeReader()!;
        registerMuybridgeReader(() => { const snap = read(); return { ...snap, segments: [...snap.segments, { id: 'seg-e', job: 'text-to-video', trackId: 'V1', start: 10, end: 15, status: 'empty', prompt: '', engine: null }] }; });
        const q = (await ask({ card: 'upscale-1' }))!;
        expect(q).toBe('Put Shot 1A\'s Upscale (no engine picked, v1) on the timeline at 0:10.0? It covers Shot 1E (no clip yet) for the card\'s length. One Ctrl+Z takes it back.');
        playhead = 2; // a clip AND an empty slot under a 10 s card → both named
        CARD.data = { ...CARD.data, durationSeconds: 10 } as typeof CARD.data;
        try {
            expect(await ask({ card: 'upscale-1' })).toMatch(/It covers Shot 1A, Shot 1C on V1 \/ A1 and Shot 1E \(no clip yet\) for 10 s\./);
        } finally { delete (CARD.data as Record<string, unknown>).durationSeconds; }
    });
    it('the timeline cannot be read → says so, never a made-up time', async () => {
        registerTimelineEditDoor(null);
        expect(await ask({ card: 'upscale-1' })).toMatch(/at the playhead \(its time could not be read\)/);
    });
    it('the result says where it landed (read back from the new clip ids)', async () => {
        playhead = 10;
        const r = await run('addCardToTimeline', { card: 'upscale-1' });
        expect(r.ok, r.message).toBe(true);
        expect(r.message).toBe('Put on V1. It starts at 0:10.0. One Ctrl+Z takes it off.');
        expect((r.data as { start: number }).start).toBe(10);
    });
    it('tool text + page: call setPlayhead first, never a time the playhead is not at', () => {
        const line = 'To place it somewhere else, call setPlayhead first — never tell the director a time the playhead is not at.';
        expect(getADTool('addCardToTimeline')!.description).toContain(line);
        const page = getADSkill('muybridge-timeline')!.body;
        expect(page).toContain('`setPlayhead`');
        expect(page).toContain('call `setPlayhead` first — never tell the director a time the playhead is not at');
        expect(page.length).toBeLessThanOrEqual(11 * 1024);
    });
});
