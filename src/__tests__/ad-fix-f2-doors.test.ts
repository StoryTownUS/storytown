// @vitest-environment jsdom
/* AD-FIX F2 (Klotho diagnostic run, 2026-11-17) — the AD's missing doors. One action, two doors: each AD tool calls
   the SAME function the app's button calls. No paid calls anywhere in this file. */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const probe = vi.hoisted(() => ({ calls: 0, hang: true }));
vi.mock('@/lib/ai/comfyui-client', async (orig) => ({
    ...(await orig<typeof import('@/lib/ai/comfyui-client')>()),
    comfyReachableAt: () => { probe.calls++; return probe.hang ? new Promise<boolean>(() => undefined) : Promise.resolve(true); },
}));

vi.mock('@/lib/providerStore', async (orig) => ({
    ...(await orig<typeof import('@/lib/providerStore')>()),
    getProviderConfig: () => ({ comfyUrl: 'http://my-pc.tailnet.ts.net:8188', falKey: 'fal-x' }),
}));

import { useProjectStore } from '@/stores/project-store';
import { useSegments } from '@/stores/segment-store';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { createProject, createScene, createShotRow, type BibleEntity, type LineRead, type Project, type TechLine } from '@/lib/schema';
import type { Segment } from '@/lib/segments';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { asCalled } from '@/lib/assistant-director/ad-types';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { confirmChange } from '@/lib/assistant-director/ad-change-check';
import { approvalModeNow } from '@/lib/assistant-director/ad-approval-mode';
import { registerMuybridgeReader, registerSegmentAdder, type TimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';

const tool = (k: string) => getADTool(k)!;
const proj = () => useProjectStore.getState().project!;
const ent = (id: string, name: string, extra: Partial<BibleEntity> = {}): BibleEntity =>
    ({ id, type: 'character', name, description: '', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0, ...extra } as BibleEntity);
const tl = (id: string, kind: TechLine['kind'], text: string, speaker?: string, presence: TechLine['presence'] = {}): TechLine =>
    ({ id, kind, text, ...(speaker ? { speaker } : {}), sourceLineIds: [], presence });
const read = (id: string, at: number, seconds: number): LineRead =>
    ({ id, techLineId: 'tl-2', sceneId: 'sc1', speakerId: 'vo', lineText: 'This is KLOTHO', voiceId: 'Brian', mediaKey: `k:${id}`, words: 'This is KLOTHO', engine: 'Eleven v3 voice · fal', createdAt: at, seconds });

function seed(): Project {
    const p = createProject('F2');
    p.id = 'proj-f2';
    const sc = createScene('INT. HALL - NIGHT', 0); sc.id = 'sc1';
    sc.techLines = [
        tl('tl-1', 'action', 'The conductor raises the baton.', undefined, { cond: 'present' }),
        tl('tl-2', 'dialogue', 'This is KLOTHO', 'vo', { cond: 'present', vo: 'voice' }),
        tl('tl-3', 'action', 'A photo of Mara on the stand.', undefined, { cond: 'present', mara: 'photo' }),
        tl('tl-4', 'action', 'Everyone talks about Ezra.', undefined, { cond: 'present', ezra: 'named' as never }),
    ];
    p.scenes = [sc];
    p.bibleEntities = [ent('cond', 'Conductor'), ent('vo', 'Voice Over'), ent('mara', 'Mara'), ent('ezra', 'Ezra')];
    p.shotRows = [
        createShotRow('sc1', 0, 'The conductor raises the baton.', { id: 'sr-a', durationSeconds: 3 }),
        createShotRow('sc1', 1, 'The hall, wide.', { id: 'sr-b', durationSeconds: 4 }),
    ];
    p.lineReads = [read('r-one', 1, 1.2), read('r-two', 2, 1.3)];
    p.lineReadPick = { 'tl-2': 'r-one' };
    useProjectStore.setState({ project: p } as never);
    return p;
}
beforeEach(() => { seed(); useSegments.getState().setAll([]); });

describe('H3 — pick a take by its number', () => {
    it('take "2" / "take 2" selects the 2nd read of the NAMED line; read-back passes', async () => {
        const r = await tool('pickLineRead').run({ take: '2', words: 'This is KLOTHO', speaker: 'Voice Over' });
        expect(r.ok, r.message).toBe(true);
        expect(proj().lineReadPick!['tl-2']).toBe('r-two');
        expect(r.message).toMatch(/^Take 2 is now the selected read/);
        expect((await confirmChange('pickLineRead', {}, r)).ok).toBe(true);
        const back = await tool('pickLineRead').run({ take: 'take 1', words: 'This is KLOTHO' });
        expect(back.ok, back.message).toBe(true);
        expect(proj().lineReadPick!['tl-2']).toBe('r-one');
    });
    it('a take the line does not have → a plain refusal listing its takes (numbers, no ids); nothing picked', async () => {
        const r = await tool('pickLineRead').run({ take: '5', words: 'This is KLOTHO' });
        expect(r.ok).toBe(false);
        expect(r.message).toContain('has no take 5');
        expect(r.message).toContain('take 1 (Brian, 1.2 s) ✓ selected, take 2 (Brian, 1.3 s)');
        expect(r.message).not.toMatch(/r-one|r-two|tl-2/);
        expect(proj().lineReadPick!['tl-2']).toBe('r-one');
    });
    it('the words guard stays: a take number for words no line has is refused', async () => {
        const r = await tool('pickLineRead').run({ take: '2', words: 'Nobody says this here at all' });
        expect(r.ok).toBe(false);
        expect(proj().lineReadPick!['tl-2']).toBe('r-one');
    });
    it('listLineReads (free) says the takes in words — one line or a whole scene', async () => {
        const one = await tool('listLineReads').run({ words: 'This is KLOTHO' });
        expect(one.ok, one.message).toBe(true);
        expect(one.message).toContain('take 1 (Brian, 1.2 s) ✓ selected, take 2 (Brian, 1.3 s)');
        expect(one.message).not.toMatch(/r-one|r-two|tl-2/);
        const scene = await tool('listLineReads').run({ scene: 'sc1' });
        expect(scene.ok, scene.message).toBe(true);
        expect(scene.message).toContain('take 2 (Brian, 1.3 s)');
    });
});

describe('H9 — a Storyboard shot goes to Muybridge through the SAME placeNewShot as makeSegment pictureShotId', () => {
    let placed: Array<{ start: number; duration?: number; job?: string }> = [];
    beforeEach(() => {
        placed = [];
        const snap = { shots: [], timeline: { id: 'tl1', name: 'Film' }, otherTimelines: [], tracks: [{ id: 'V1', name: 'V1', kind: 'video', muted: false, locked: false }],
            clips: [], segments: [], pictures: [], drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 0 } as unknown as TimelineSnapshot;
        registerMuybridgeReader(() => snap);
        registerSegmentAdder((a) => {
            placed.push({ start: a.start, duration: a.duration, job: a.job });
            const seg = { id: `seg-${placed.length}`, timelineId: 'tl1', trackId: 'V1', start: a.start, duration: a.duration ?? 5, job: a.job ?? 'text-to-video', source: 'blank', prompt: a.prompt ?? '', status: 'idle', createdAt: placed.length } as unknown as Segment;
            useSegments.getState().add(seg);
            return { ok: true, segment: seg };
        });
    });
    it('by its code "1A": not on the board → placed as a linked shot with no picture yet; read-back passes', async () => {
        const r = await tool('sendShotsToTimeline').run({ shotIds: '1A' });
        expect(r.ok, r.message).toBe(true);
        expect(r.message).toContain("Shot 1A isn't on the Muybridge board yet — sent it now");
        expect(r.message).toContain('no picture yet');
        expect(r.message).not.toMatch(/no longer on the canvas|sr-a/);
        expect(placed).toHaveLength(1);
        expect(useSegments.getState().segments.map((s) => s.shotRowId)).toEqual(['sr-a']);
        const rb = await confirmChange('sendShotsToTimeline', { shotIds: '1A' }, r);
        expect(rb.ok, JSON.stringify(rb)).toBe(true);
    });
    it('`scene` = all its shots in board order, one after another; only the asked shots are added', async () => {
        const r = await tool('sendShotsToTimeline').run({ scene: 'sc1' });
        expect(r.ok, r.message).toBe(true);
        expect(useSegments.getState().segments.map((s) => s.shotRowId)).toEqual(['sr-a', 'sr-b']);
        expect(placed.map((p) => p.start)).toEqual([0, 3]);
        // a second send does not add them again
        const again = await tool('sendShotsToTimeline').run({ shotIds: 'sr-a' });
        // leftovers-fix C (owner 2026-11-26): every asked shot already there = a done job (ok no-op), not a failed step.
        expect(again.ok, again.message).toBe(true);
        expect(again.message).toMatch(/already on the timeline at 0:00–0:03 — nothing added/);
        expect(useSegments.getState().segments).toHaveLength(2);
    });
    it('a name that is no shot at all → a true refusal, nothing added', async () => {
        const r = await tool('sendShotsToTimeline').run({ shotIds: '1A, 9Z' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/no Muybridge shot or Storyboard shot "9Z"/);
        expect(placed).toHaveLength(0);
    });
});

describe('H1 — setApproval = the Approval chip\'s own setter', () => {
    beforeEach(() => useADSettingsStore.setState({ approvalByProject: {} } as never));
    it('stricter (Smart → Manual) runs at once, no card; read back from the store', async () => {
        expect(approvalModeNow()).toBe('smart');
        const out = await executeADTool({ tool: 'setApproval', args: { mode: 'Manual' } });
        expect(out.status).toBe('done');
        expect(useADSettingsStore.getState().approvalByProject['proj-f2']).toBe('manual');
        if (out.status === 'done') expect((await confirmChange('setApproval', { mode: 'Manual' }, out.result)).ok).toBe(true);
    });
    it('looser (→ Off) shows an ask card first; nothing changes until the yes', async () => {
        const out = await executeADTool({ tool: 'setApproval', args: { mode: 'Off' } });
        expect(out.status).toBe('needs-approval');
        if (out.status === 'needs-approval') expect(out.prompt).not.toMatch(/\$/);
        expect(approvalModeNow()).toBe('smart');
        const yes = await executeADTool({ tool: 'setApproval', args: { mode: 'Off' } }, { approved: true });
        expect(yes.status).toBe('done');
        expect(approvalModeNow()).toBe('off');
    });
});

describe('KR-5 — bibleStatus lookAtAll: only the boolean true is the paid look', () => {
    it('"yes" / "true" / "characters" stay the free list; true is the paid look', () => {
        for (const v of ['yes', 'true', 'characters']) expect(asCalled(tool('bibleStatus'), { lookAtAll: v }).classification).toBe('reversible');
        expect(asCalled(tool('bibleStatus'), { lookAtAll: true }).classification).toBe('costly');
    });
    it('a card still open when the next message is sent records a "dropped" decision row', async () => {
        const { setADRecordSink } = await import('@/lib/assistant-director/ad-recorder');
        const { dropPendingCard } = await import('@/lib/assistant-director/use-assistant-director');
        const rows: Array<{ kind: string; payload: Record<string, unknown> }> = [];
        setADRecordSink((e) => rows.push(e as never));
        useADConversationStore.getState().setPending({ call: { tool: 'bibleStatus', args: { lookAtAll: true } }, prompt: 'Look at every picture?' } as never);
        dropPendingCard();
        setADRecordSink(null);
        expect(useADConversationStore.getState().pending).toBeNull();
        expect(rows.find((r) => r.kind === 'approval')?.payload).toMatchObject({ tool: 'bibleStatus', decision: 'dropped' });
    });
});

describe('KR-6 — bibleStatus never asks a face of a voice-only / mentioned-only person', () => {
    it('Voice Over and Ezra need no picture; Mara (in a photo) and the Conductor do', async () => {
        const { cardsMissingPictures } = await import('@/lib/assistant-director/ad-bible-tools');
        expect(cardsMissingPictures().map((e) => e.name).sort()).toEqual(['Conductor', 'Mara']);
        const r = await tool('bibleStatus').run({});
        expect(r.message).toMatch(/^2 of 4 cards still need a picture: Conductor .*Mara/);
        expect(r.message.split('Cards:')[0]).not.toContain('Voice Over');
    });
    it('the entry read-back says the tier the Story Bible shows (never "unset") — none for a voice', async () => {
        const { readBibleEntry } = await import('@/lib/bible-actions');
        expect(readBibleEntry('Conductor')).toMatch(/tier Principal/);
        expect(readBibleEntry('Conductor')).not.toMatch(/unset/);
        expect(readBibleEntry('Voice Over')).toMatch(/no tier \(Voice only\)/);
    });
});

describe('KR-8 — a speech price never waits on the GPU', () => {
    beforeEach(async () => {
        probe.calls = 0; probe.hang = true;
        (await import('@/lib/studio-bridge/comfy-reachability'))._resetComfyReachabilityCacheForTests();
    });
    it('"Read the whole scene": its card is priced without asking the (unreachable) GPU at all', async () => {
        // the hand button's own plan (makeSceneReads → sceneReadsPlan → quoteSpeech per line)
        const R = await import('@/lib/line-reads-run');
        R.pickCharacterVoice('vo', 'Brian');
        const plan = await R.sceneReadsPlan('sc1');
        expect(plan.ready).toHaveLength(1);
        expect(plan.stops).toEqual([]);
        expect(probe.calls).toBe(0);
    });
    it('`gpu: false` (a fal speech) never probes ComfyUI', async () => {
        const { browserTruthContextNow } = await import('@/lib/studio-bridge/browser-truth');
        const ctx = await browserTruthContextNow(undefined, { gpu: false });
        expect(ctx.gpuReachable).toBe(false);
        expect(probe.calls).toBe(0);
    });
    it('a hanging GPU probe: answered in ≤ 2 s, ONE probe for many price checks (cached + shared)', async () => {
        vi.useFakeTimers();
        try {
            const { probeComfyReachableSoon } = await import('@/lib/studio-bridge/comfy-reachability');
            const many = Promise.all(Array.from({ length: 23 }, () => probeComfyReachableSoon('http://my-pc.tailnet.ts.net:8188')));
            await vi.advanceTimersByTimeAsync(2_000);
            expect(await many).toEqual(Array(23).fill(false));
            expect(probe.calls).toBe(1);
        } finally { vi.useRealTimers(); }
    });
});
