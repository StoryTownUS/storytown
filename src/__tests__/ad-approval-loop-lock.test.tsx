// @vitest-environment jsdom
/* ad-approval-loop LOCK (Axon live run 2026-12-09, "Leo test (throwaway)", Brain Gemini 3.6 Flash, Approval Smart, $0):
   "Set up seven Change it cards" → six "I'll …" lines, then `Do you want "Add a tool card to a clip" for the video clip on
   V1 (0 s–5 s)` as PLAIN TEXT (no buttons); "Yes — add all seven…" → the SAME line again; nothing added.
   1. The target check's ONE yes/no question is the Go-ahead card (needs-approval, confirmsTarget) — its yes re-runs the call
      through every gate (mustAsk), so a paid step still meets its price card.
   2. A tool that only ADDS beside its target (`addsOnly`, addToolCard) is not held on a brain-picked target in Smart.
   3. A typed yes under the card IS its Go ahead (runs once); "yes, but…" is not.
   4. One "I'll …" plan line per real result; the same plan line never twice.
   Everything stubbed: no network, no paid call. */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

const { fakeAdd } = vi.hoisted(() => ({ fakeAdd: vi.fn(async (args: Record<string, unknown>) => ({ ok: true, message: `Added a Restyle card wired to ${String(args.clipId)}.` })) }));
vi.mock('@/lib/assistant-director/ad-tools', async (orig) => {
    const real = await orig<typeof import('@/lib/assistant-director/ad-tools')>();
    const add = { ...real.getADTool('addToolCard')!, run: fakeAdd, precheck: undefined };
    return { ...real, getADTool: (k: string) => (k === 'addToolCard' ? add : real.getADTool(k)) };
});
vi.mock('@/lib/assistant-director/ad-executor', async (orig) => {
    const real = await orig<typeof import('@/lib/assistant-director/ad-executor')>();
    return { ...real, executeADTool: vi.fn(real.executeADTool) };
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/assistant-director/ad-recorder', async (orig) => ({ ...(await orig<typeof import('@/lib/assistant-director/ad-recorder')>()), recordAD: vi.fn(() => null) }));

import { useProjectStore } from '@/stores/project-store';
import { useSegments } from '@/stores/segment-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { createProject, createScene, createShotRow } from '@/lib/schema';
import type { Segment } from '@/lib/segments';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { isGoAheadReply, isPlanLine, planLines } from '@/lib/assistant-director/ad-loop';
import { useAssistantDirector } from '@/lib/assistant-director/use-assistant-director';
import { registerMuybridgeReader, registerTimelineEditDoor, registerCanvasCardDoors, type TimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const exec = vi.mocked(executeADTool);
const YES = 'Yes — add all seven cards without asking again; adding a card is free.';
const CODES = ['a', 'b', 'c'];
const tracks = [{ id: 'V1', name: 'V1', kind: 'video', locked: false, muted: false, subtitle: false }];
const clips = CODES.map((k, i) => ({ id: `v-${k}`, trackId: 'V1', trackName: 'V1', kind: 'video', start: i * 5, end: i * 5 + 5, duration: 5, speed: 1, locked: false, maxDuration: null, linkedClipIds: [] }));

function setUp(mode: 'smart' | 'manual') {
    const p = createProject('Leo test (throwaway)');
    const sc = createScene('INT. HALL - NIGHT', 0); sc.id = 'sc1';
    p.scenes = [sc];
    p.shotRows = CODES.map((k, i) => createShotRow('sc1', i, `Beat ${k}.`, { id: `sr-${k}` }));
    useProjectStore.setState({ project: p } as never);
    useADSettingsStore.getState().setApprovalMode(String(p.id), mode);
    useSegments.getState().setAll(CODES.map((k, i) => ({ id: `seg-${k}`, timelineId: 'tl1', trackId: 'V1', start: i * 5, duration: 5,
        job: 'text-to-video', prompt: 'x', shotRowId: `sr-${k}`, clipId: `v-${k}`, source: {}, status: 'done', createdAt: i } as unknown as Segment)));
    useSegments.setState({ selectedIds: [] } as never);
    const view = { clips, tracks, inPoint: null, outPoint: null, playhead: 0, canUndo: false, canRedo: false, clipboard: [], timeline: { id: 'tl1', name: 'Timeline' }, timelines: [{ id: 'tl1', name: 'Timeline' }] };
    registerMuybridgeReader(() => ({ shots: [], timeline: { id: 'tl1', name: 'Timeline' }, otherTimelines: [], tracks, clips,
        segments: useSegments.getState().segments.map((s) => ({ id: s.id, trackId: s.trackId, start: s.start, end: s.start + s.duration, job: s.job, status: s.status, clipId: (s as unknown as { clipId: string }).clipId })),
        pictures: [], drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 15 } as unknown as TimelineSnapshot));
    registerTimelineEditDoor({ read: () => view } as never);
    registerCanvasCardDoors(null);
    useADConversationStore.setState({ turns: [{ role: 'user', content: 'Set up seven Change it cards, then show ONE Go-ahead card.' },
        { role: 'assistant', content: 'Adding the Restyle card…' }, { role: 'user', content: YES }], jobProjectId: null, shotFocus: null, pending: null } as never);
}
afterEach(() => { registerTimelineEditDoor(null); registerMuybridgeReader(null as never); exec.mockClear(); fakeAdd.mockClear(); });

describe('1 + 2 — the target question is a card; a free add never asks in Smart', () => {
    it('addToolCard carries addsOnly (the ONE place the rule lives)', () => {
        expect(getADTool('addToolCard')?.addsOnly).toBe(true);
        expect(getADTool('makeToolCard')?.addsOnly).toBeUndefined();
        expect(getADTool('moveClips')?.addsOnly).toBeUndefined();
    });
    it('Smart + addToolCard on a clip the director never named → runs, no ask, no "Do you want"', async () => {
        setUp('smart');
        const out = await executeADTool({ tool: 'addToolCard', args: { kind: 'change', row: 'Restyle', clipId: 'Shot 1A' } }, { fromModel: true });
        expect(out.status, JSON.stringify(out)).not.toBe('needs-approval');
        expect(JSON.stringify(out)).not.toMatch(/Do you want/);
        expect(fakeAdd, JSON.stringify(out)).toHaveBeenCalledTimes(1);
    });
    it('Manual + the same call → the Go-ahead card (confirmsTarget), nothing added', async () => {
        setUp('manual');
        const out = await executeADTool({ tool: 'addToolCard', args: { kind: 'change', row: 'Restyle', clipId: 'Shot 1A' } }, { fromModel: true });
        expect(out.status).toBe('needs-approval');
        if (out.status === 'needs-approval') {
            expect(out.confirmsTarget).toBe(true);
            expect(out.prompt).toMatch(/^Do you want “Add a tool card to a clip” for .*1A.*\?$/);
        }
        expect(fakeAdd).not.toHaveBeenCalled();
    });
    it('Smart + a CHANGE on a guessed shot (moveClips) → the card, never an error the brain re-says as prose', async () => {
        setUp('smart');
        const out = await executeADTool({ tool: 'moveClips', args: { clipId: 'Shot 1B', time: 11 } }, { fromModel: true });
        expect(out.status).toBe('needs-approval');
        if (out.status === 'needs-approval') { expect(out.confirmsTarget).toBe(true); expect(out.prompt).toMatch(/^Do you want “.+” for .*1B.*\?$/); }
        expect(out.lookup?.[0]).toMatchObject({ grounded: 'asked' });
    });
});

async function mountChat() {
    const current: { ad?: ReturnType<typeof useAssistantDirector> } = {};
    const Probe = () => { current.ad = useAssistantDirector(); return null; };
    const root = createRoot(document.createElement('div'));
    await act(async () => { root.render(<Probe />); });
    return { get ad() { return current.ad!; } };
}
const shown = () => useADConversationStore.getState().turns.filter((t) => !t.hidden && t.role === 'assistant').map((t) => t.content).join('\n');

describe('3 — a typed yes releases the card on screen', () => {
    beforeEach(() => { setUp('smart'); useADConversationStore.setState({ turns: [], busy: false } as never); });
    it('Smart + makeToolCard (paid) card up → "yes" → that call runs ONCE (approved), no second "Do you want"', async () => {
        const chat = await mountChat();
        const call = { tool: 'makeToolCard', args: { cardId: 'card-restyle' } };
        useADConversationStore.getState().setPending({ call, prompt: 'Run the Restyle card on Shot 1A with Luma Ray 3 — about $0.40. Go ahead?' });
        exec.mockImplementationOnce(async () => ({ status: 'done', result: { ok: true, message: 'Made take 2 on Shot 1A.' } }));
        exec.mockImplementation(async () => { throw new Error('the brain was not expected'); });
        await act(async () => { await chat.ad.send('yes'); });
        expect(exec.mock.calls[0]).toEqual([call, { approved: true, card: expect.stringMatching(/Restyle/) }]);
        expect(useADConversationStore.getState().pending).toBeNull();
        expect(shown()).not.toMatch(/Do you want/);
        exec.mockReset(); exec.mockImplementation((await vi.importActual<typeof import('@/lib/assistant-director/ad-executor')>('@/lib/assistant-director/ad-executor')).executeADTool);
    });
    it('the target card\'s yes re-runs through every gate (mustAsk) — never pre-approved money', async () => {
        const chat = await mountChat();
        const call = { tool: 'makeToolCard', args: { cardId: 'card-restyle' } };
        useADConversationStore.getState().setPending({ call, prompt: 'Do you want “Make a tool card” for the Restyle card?', confirmsTarget: true });
        const PAY = { status: 'needs-approval' as const, tool: 'makeToolCard', args: call.args, prompt: 'Run the Restyle card — about $0.40. Go ahead?' };
        exec.mockImplementationOnce(async () => PAY);
        await act(async () => { await chat.ad.send('Go ahead'); });
        expect(exec.mock.calls[0]).toEqual([call, { mustAsk: true }]);
        expect(useADConversationStore.getState().pending?.prompt).toBe(PAY.prompt); // the price card, waiting for the click
        exec.mockReset(); exec.mockImplementation((await vi.importActual<typeof import('@/lib/assistant-director/ad-executor')>('@/lib/assistant-director/ad-executor')).executeADTool);
    });
    it('isGoAheadReply: a plain yes is the go; a yes that changes the ask is not', () => {
        for (const w of ['yes', 'Yes.', 'go ahead', 'ok do it', YES]) expect(isGoAheadReply(w), w).toBe(true);
        for (const w of ['yes, but use Matte instead', 'ok not that one', 'yes? how much', 'no', 'make the clip blue']) expect(isGoAheadReply(w), w).toBe(false);
    });
});

describe('4 — one plan line per real result', () => {
    it('six "I\'ll …" lines with no result → one shown; a repeat never; a result opens the next', () => {
        const p = planLines();
        expect(isPlanLine("I'll lay out the plan for the seven cards.")).toBe(true);
        expect(isPlanLine('Added the Restyle card on Shot 1A.')).toBe(false);
        expect(p.show("I'll lay out the plan for the seven cards.")).toBe(true);
        expect(p.show('I will inspect the tool cards.')).toBe(false);
        expect(p.show('Let me check the clip first.')).toBe(false);
        expect(p.show('Added the Restyle card on Shot 1A.')).toBe(true); // a real line always shows
        p.gotResult();
        expect(p.show("I'll lay out the plan for the seven cards.")).toBe(false); // the same intention, again
        expect(p.show("I'll add the Relight card next.")).toBe(true);
    });
});
