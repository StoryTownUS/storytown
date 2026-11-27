// @vitest-environment jsdom
/* AD HOLES group A (owner plan 2026-11-13, step-2 re-test): the AD said something different from what the app showed.
   One guard per hole — each fails if the old cause comes back. Evidence: handoffs/ad-retest-step2-2026-11-13.md. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const door = vi.hoisted(() => ({
    listProjectsForMenu: vi.fn(),
    openProjectFromMenu: vi.fn(),
    startNewProject: vi.fn(),
}));
vi.mock('@/lib/project-open', () => ({
    listProjectsForMenu: door.listProjectsForMenu,
    openProjectFromMenu: door.openProjectFromMenu,
    startNewProject: door.startNewProject,
    lastProjectMenuList: () => null,
}));
vi.mock('@/lib/assistant-director/ad-continuity', () => ({
    checkBibleContinuity: async () => ({ ok: true, message: 'The pictures cut together.', issues: [] }),
}));

import { getADTool } from '@/lib/assistant-director/ad-tools';
import { useProjectStore } from '@/stores/project-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { useBibleViewStore } from '@/stores/bible-view-store';
import { useSegments } from '@/stores/segment-store';
import { useMakeBox } from '@/stores/make-box-store';
import { resizeStaleError } from '@/lib/assistant-director/ad-coverage-tools';
import { clipLines } from '@/lib/assistant-director/ad-muybridge-tools';
import { mediaByName, mediaKeyOfId } from '@/lib/assistant-director/ad-media';
import { storyboardCardToSend } from '@/components/vpb/ltx/send-to-timeline-door';
import {
    registerMuybridgeReader, registerClipKeyReader, registerCanvasPictureReader, registerCanvasDisconnector,
    type TimelineSnapshot,
} from '@/components/vpb/ltx/muybridge-handle';

const run = (tool: string, args: Record<string, unknown>) => getADTool(tool)!.run(args);

describe('H-RT-1 openProject: read back against the project ASKED for; the old turn stays in the old chat', () => {
    const ROWS = [
        { name: 'Maya Test', folderName: 'p-maya', modifiedAt: '2026-11-12T10:00:00.000Z' },
        { name: 'AD Full Run', folderName: 'p-full', modifiedAt: '2026-11-12T09:00:00.000Z' },
    ];
    beforeEach(() => {
        door.listProjectsForMenu.mockResolvedValue({ projects: ROWS, problems: [] });
        useProjectStore.setState({ project: { id: 'p-full', name: 'AD Full Run', bibleEntities: [], shotRows: [], scenes: [], binAssets: [] } as never });
        useADConversationStore.setState({ activeProjectId: 'p-full', jobProjectId: null, turns: [], byProject: {}, busy: false });
    });
    const openAs = (id: string, name: string) => door.openProjectFromMenu.mockImplementationOnce(async () => {
        useProjectStore.setState({ project: { id, name, bibleEntities: [], shotRows: [], scenes: [], binAssets: [] } as never });
        useADConversationStore.getState().syncProject(id);
        return { name };
    });

    it('the running job does NOT follow into the opened project\'s chat (no "wrong project" ping-pong)', async () => {
        useADConversationStore.getState().setBusy(true); // the director's request is a job in AD Full Run
        openAs('p-maya', 'Maya Test');
        const r = await run('openProject', { project: 'Maya Test' });
        expect(r.ok).toBe(true);
        expect((r.data as { id: string }).id).toBe('p-maya'); // the ASKED project's id
        expect(useADConversationStore.getState().jobProjectId).toBe('p-full');
        useADConversationStore.getState().addTurn({ role: 'assistant', content: 'Opened Maya Test.' });
        expect(useADConversationStore.getState().turns).toEqual([]); // nothing lands in Maya Test's chat
        expect(useADConversationStore.getState().byProject['p-full']?.map((t) => t.content)).toEqual(['Opened Maya Test.']);
        useADConversationStore.getState().setBusy(false);
    });

    it('another project on screen than the one asked = a loud failure, never "Opened"', async () => {
        openAs('p-other', 'Something Else');
        const r = await run('openProject', { project: 'p-maya' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/"Maya Test" did not open — "Something Else" is open/);
    });

    it('the source never calls followJobProject in openProject (createProject keeps its carry)', async () => {
        const { readFileSync } = await import('node:fs');
        const src = readFileSync('src/lib/assistant-director/ad-project-tools.ts', 'utf8');
        const body = src.slice(src.indexOf('export const openProject'), src.indexOf('export const AD_PROJECT_TOOLS'));
        expect(body).not.toMatch(/followJobProject\(/);
    });
});

describe('H-RT-2 / H-RUN-17 Story Bible: what the page REALLY shows (group cards included), every card\'s picture', () => {
    beforeEach(() => {
        useBibleViewStore.getState().setHiddenTiers([]);
        useProjectStore.setState({ project: { id: 'p1', name: 'Diner', shotRows: [], scenes: [], binAssets: [], bibleEntities: [
            { id: 'maya', name: 'Maya', type: 'character', castTier: 'principal', imageUrl: 'https://x/maya.png' },
            { id: 'dot', name: 'Dot', type: 'character', castTier: 'supporting' },
            { id: 'regs', name: 'Diner Regulars', type: 'character', castKind: 'background-group' },
            { id: 'booth', name: 'Back Booth', type: 'location' },
        ] } as never });
    });

    it('showCastTiers "principal" names the group card that is still on the page, and who is hidden', async () => {
        const r = await run('showCastTiers', { show: 'principal' });
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/On the page now: Maya, Diner Regulars; hidden: Dot\./);
        expect(r.message).toMatch(/Diner Regulars is a background group — a group has no tier, so the Show menu never hides it/);
    });

    it('bibleStatus (plain AND the app\'s look step) lists every card: picture yes/no + shown/hidden', async () => {
        useBibleViewStore.getState().setHiddenTiers(['supporting', 'background']);
        for (const args of [{}, { lookAtAll: 'yes' }]) {
            const r = await run('bibleStatus', args);
            expect(r.message).toMatch(/Maya \(character, principal\): has a picture, shown/);
            expect(r.message).toMatch(/Dot \(character, supporting\): no picture yet, hidden on the Story Bible page/);
            expect(r.message).toMatch(/Diner Regulars \(background group\): no picture yet, shown/);
            expect(r.message).toMatch(/Back Booth \(location\): no picture yet, shown/);
            const cards = (r.data as { cards: Array<{ id: string; shown: boolean; hasPicture: boolean }> }).cards;
            expect(cards.find((c) => c.id === 'regs')).toMatchObject({ shown: true, hasPicture: false });
        }
    });
});

describe('H-RT-3 resizeCoverageLine: a stale id is refused with the CURRENT line ids, nothing claimed', () => {
    const script = [
        { id: 'h1', type: 'scene-heading', text: 'INT. DINER' },
        { id: 'a1', type: 'action', text: 'Sal wipes the counter.' },
        { id: 'd1', type: 'dialogue', text: "We're closed." },
    ];
    it('a dead toLineId → says so + lists the live ids', () => {
        const e = resizeStaleError(script, { start: { lineId: 'a1' }, end: { lineId: 'a1' } }, 'spl-dd8ac48c-8a8', 'end', '1B')!;
        expect(e).toMatch(/"spl-dd8ac48c-8a8" is not a script line in this scene now/);
        expect(e).toMatch(/Nothing changed/);
        expect(e).toMatch(/a1 "Sal wipes the counter\."; d1 "We're closed\."/);
        expect(e).not.toMatch(/h1/); // a heading can't be a line's edge (Film Rule −1)
    });
    it('the line\'s OWN kept edge is stale ("script changed") → set both ends in one call (H-RT-18: never "move the other first")', () => {
        const e = resizeStaleError(script, { start: { lineId: 'spl-dd8ac48c-8a8' }, end: { lineId: 'a1' } }, 'd1', 'end', '1B')!;
        expect(e).toMatch(/Line 1B's start still points at script line spl-dd8ac48c-8a8/);
        expect(e).toMatch(/otherLineId/);
        expect(e).not.toMatch(/edge="start"/);
    });
    it('both live → no refusal', () => {
        expect(resizeStaleError(script, { start: { lineId: 'a1' }, end: { lineId: 'a1' } }, 'd1', 'end', '1B')).toBeNull();
    });
});

const snapOf = (clips: TimelineSnapshot['clips']): TimelineSnapshot => ({
    shots: [], timeline: { id: 't1', name: 'Cut' }, otherTimelines: [], tracks: [], clips, segments: [], pictures: [],
    drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 0,
});
const clip = (i: number, over: Partial<TimelineSnapshot['clips'][number]> = {}): TimelineSnapshot['clips'][number] => ({
    id: `clip-${i}`, trackId: 'v1', trackName: 'V1', kind: 'video', start: i, end: i + 1, duration: 1, name: `Shot ${i}`,
    assetId: null, sourceIn: 0, sourceOut: 1, speed: 1, muted: false, ...over,
});

describe('H-RT-7 readTimeline: EVERY clip id reaches the AD (never cut at ~18)', () => {
    it('40 clips → 40 compact lines in the message (the part the note cap never cuts)', async () => {
        const clips = Array.from({ length: 40 }, (_, i) => clip(i, i === 39 ? { id: 'clip-audio-last', trackName: 'A7', kind: 'audio', name: "Booth's closed." } : {}));
        registerMuybridgeReader(() => snapOf(clips));
        const r = await run('readTimeline', {});
        expect(r.message).toMatch(/Clips \(by time — every clip, 40\)/);
        expect(r.message).toContain("clip-audio-last · A7 · 39–40 s (1 s) · Booth's closed.");
        expect(clipLines(clips)).toHaveLength(40);
        registerMuybridgeReader(null);
    });
});

describe('H-RT-8 unlinkShot: read back by shot ID after the canvas commits — never a false "didn\'t take"', () => {
    it('the picture reader lags one render behind the cut → the tool waits and reports the cut', async () => {
        useSegments.setState({ segments: [{ id: 'seg-1', job: 'image-to-video', start: 0, duration: 5, trackId: 'v1', timelineId: 't1', status: 'idle', prompt: '' } as never] });
        let cut = false, readsAfterCut = 0;
        registerCanvasPictureReader(() => {
            if (cut && ++readsAfterCut > 2) return { more: [], keys: [], count: 0, dups: 0 };
            return { first: 'k', more: [], keys: ['k'], count: 1, dups: 0, firstNodeId: 'import-pic-1' };
        });
        registerCanvasDisconnector(async () => { cut = true; return { ok: true, message: 'cut' } as never; });
        const r = await run('unlinkShot', { segmentId: 'seg-1', what: 'picture' });
        expect(r.ok).toBe(true);
        expect((r.data as { cutFrom: string }).cutFrom).toBe('import-pic-1');
        expect(readsAfterCut).toBeGreaterThan(2);
        registerCanvasPictureReader(null); registerCanvasDisconnector(null);
    });
});

describe('H-RT-9 sendShotsToTimeline: a storyboard card on the canvas is found by its card id', () => {
    const pics = [{ id: 'shot-7', key: 'img:3b', rowId: 'sr-02fd1e5b-6c2' }];
    const rows = [{ id: 'sr-02fd1e5b-6c2', beatLabel: '3B' }];
    it('"shot-7" and its storyboard row id both resolve to its picture; unknown → null (loud refusal upstream)', () => {
        expect(storyboardCardToSend('shot-7', pics, rows)).toMatchObject({ key: 'img:3b', label: '3B' });
        expect(storyboardCardToSend('sr-02fd1e5b-6c2', pics, rows)).toMatchObject({ key: 'img:3b', label: '3B' });
        expect(storyboardCardToSend('shot-9', pics, rows)).toBeNull();
    });
});

describe('H-RT-12 a sound is found by its NAME over every track (the voice line on A7)', () => {
    it('"booth’s closed" (any case / curly quote) → the A7 clip → its media key', async () => {
        useProjectStore.setState({ project: { id: 'p1', name: 'Diner', bibleEntities: [], shotRows: [], scenes: [], binAssets: [] } as never });
        registerMuybridgeReader(() => snapOf([clip(1), clip(2, { id: 'clip-audio-a7', trackName: 'A7', kind: 'audio', name: "Booth's closed." })]));
        registerClipKeyReader(((id: string) => (id === 'clip-audio-a7' ? { mediaKey: 'edit-take-video:a7' } : null)) as never);
        expect(await mediaByName('booth’s closed')).toEqual([{ id: 'clip-audio-a7', where: 'A7 at 2 s' }]);
        expect(await mediaKeyOfId("Booth's closed.")).toBe('edit-take-video:a7');
        registerMuybridgeReader(null); registerClipKeyReader(null);
    });
});

describe('H-RT-15 Make box: "back to chat" keeps what was typed', () => {
    it('close → reopen the same mode = the words are still there; the other mode starts fresh', () => {
        const box = () => useMakeBox.getState();
        box().setMode('picture');
        box().patchPicture({ prompt: 'Maya at the window booth' });
        box().setMode(null);
        expect(box().mode).toBeNull();
        expect(box().picture.prompt).toBe('Maya at the window booth');
        box().setMode('picture');
        expect(box().picture.prompt).toBe('Maya at the window booth');
        box().setMode('video');
        expect(box().picture.prompt).toBe('');
        box().setMode(null);
    });
});
