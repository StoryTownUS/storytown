// @vitest-environment jsdom
/* ad-card-target-3 LOCK (live 2026-12-10 ~15:30, "Leo test (throwaway)", Brain Gemini 3.6 Flash, Approval Smart, $0 —
   transcript ~/StoryTown/research/change-cards-mockup/ad-loop-3-transcript.txt). Parts 1+2 passed their scripted locks; live:
     a. addToolCard (Reimagine on Shot 1A) → "⚠ Not asked for: 2 canvas cards changed";
     b. setToolCard → "Which card for 'Set a tool card's engine and settings'?" [storyboard 1F, Shot 1A, Shot A's Alpha Gen,
        Edit-video, Performance-reimagine] — the card the AD had JUST added;
     c. clicking Performance-reimagine → the pick ran, the brain sent the same step again → the same card (loop);
     d. typing "Performance-reimagine — the Reimagine card you just added." → the same card, now 2 options.
   Why part 2's lock passed: its director words named only SHOT cards. Live they named "Edit Video" — a TOOL card already on
   Shot 1A — so groundTarget's "another named tool card beats the AD's own" fired; and "Performance-reimagine" is ALSO the
   name of Shot 1C's card (a tie), so the typed answer named a rival too.
   1. The AD's own card (made or picked here) is grounded for every tool, whatever the words: id / "Performance-reimagine" /
      "the Reimagine card" → add → set → make, ZERO choice cards (the transcript's real ad-action shapes, scripted brain).
   2. A choice-card button click (the overlay's real button) runs the pending call with that exact id, and the pick
      grounds the brain's repeat of the same step. A typed name matching a listed option does the same.
   3. The cards a new cable re-feeds (sourceVideoUrl / sourceImageUrl) are a view cache, never "Not asked for".
   No network, nothing paid. */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

const { ROWS, setRuns, made } = vi.hoisted(() => ({
    ROWS: [] as Array<{ id: string; name: string; kind: string }>,
    setRuns: [] as string[],
    made: [] as string[],
}));
vi.mock('@/lib/assistant-director/ad-lookup', async (orig) => {
    const real = await orig<typeof import('@/lib/assistant-director/ad-lookup')>();
    return { ...real, liveWorld: async (needs?: ReadonlySet<import('@/lib/assistant-director/ad-lookup').LookupKind>) => ({ ...(await real.liveWorld(needs)), canvas: ROWS.map((r) => ({ ...r, state: '', into: [], out: [] })) }) };
});
vi.mock('@/lib/assistant-director/ad-tools', async (orig) => {
    const real = await orig<typeof import('@/lib/assistant-director/ad-tools')>();
    // The live result shape (ad-muybridge-tools addChangeCard): data.cardId = the new card's id.
    const add = { ...real.getADTool('addToolCard')!, precheck: undefined, run: async (args: Record<string, unknown>) => {
        const cardId = `reframe-new-${made.length + 1}`;
        made.push(cardId);
        ROWS.push({ id: cardId, name: 'Performance-reimagine', kind: 'tool:performance-reimagine' });
        return { ok: true, message: `Added a Performance Reimagination card (card ${cardId}) wired to clip ${String(args.clipId)}.`, data: { cardId, kind: 'change', card: 'Performance Reimagination', clipId: args.clipId, reused: false } };
    } };
    const set = { ...real.getADTool('setToolCard')!, precheck: undefined, run: async (args: Record<string, unknown>) => {
        setRuns.push(String(args.cardId));
        return { ok: true, message: `Set card ${String(args.cardId)} — not run, nothing charged.`, data: { cardId: args.cardId } };
    } };
    return { ...real, getADTool: (k: string) => (k === 'addToolCard' ? add : k === 'setToolCard' ? set : real.getADTool(k)) };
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
import { executeADTool, type ADExecuteOutcome } from '@/lib/assistant-director/ad-executor';
import { runADLoop, type ADLoopIO } from '@/lib/assistant-director/ad-loop';
import { groundTarget, namedChoice, type LookupWorld } from '@/lib/assistant-director/ad-lookup';
import { withoutViewCache } from '@/lib/assistant-director/ad-world';
import { beginADRun, endADRun, adStopRequested } from '@/lib/assistant-director/ad-stop';
import { beginADMove } from '@/lib/undo/ad-step-undo';
import { AssistantDirectorOverlay } from '@/components/assistant-director/AssistantDirectorOverlay';
import { registerMuybridgeReader, registerTimelineEditDoor, registerCanvasPositionsReader, registerCanvasCardDoors, type TimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const exec = vi.mocked(executeADTool);
// The director's message, word for word from the transcript.
const ASK = 'New test for Axon (director approved real fal runs, a few dollars). Shot 1A clip on V1; do NOT switch its timeline take. Add three NEW Change it cards to that clip, smallest size each offers, 5 s: (1) Reimagine = LTX-2.3 22B Video to Video (fal.ai), prompt "same performance, inside a spaceship cabin"; (2) Day to Night = LTX 2.3 Quality Day to Night (fal.ai), prompt "same shot at night, moonlight through the window"; (3) Edit Video = LTX 2.5 Shot Edit (fal.ai), prompt "the posters on the wall become framed paintings" — no guide frames. Use my prompts word for word. Then makeToolCard with all three cardIds behind ONE Go-ahead card. After approval report each new take with its take number and real size, or the exact error.';
const TYPED = 'Performance-reimagine — the Reimagine card you just added.';
const LABEL = "Set a tool card's engine and settings";
// Gemini's reply shape in the live run: one lead line + ONE ad-action block (ad-protocol readADAction).
const reply = (lead: string, tool: string, args: Record<string, unknown>) => `${lead}\n\n\`\`\`ad-action\n${JSON.stringify({ tool, args })}\n\`\`\``;
const tracks = [{ id: 'V1', name: 'V1', kind: 'video', locked: false, muted: false, subtitle: false }];
const CODES = ['a', 'c'];
const clips = CODES.map((k, i) => ({ id: `v-${k}`, trackId: 'V1', trackName: 'V1', kind: 'video', start: i * 5, end: i * 5 + 5, duration: 5, speed: 1, locked: false, maxDuration: null, linkedClipIds: [] }));

/** The live canvas the choice card listed: the shot, a storyboard picture, Shot A's matte, 1A's Edit-video, 1C's Reimagine. */
const LIVE_ROWS = [
    { id: 'segment-seg-a', name: 'Shot 1A', kind: 'shot' },
    { id: 'segment-seg-c', name: 'Shot 1C', kind: 'shot' },
    { id: 'shot-1', name: 'storyboard 1F "You\'re not my babysitter!" (card shot-1)', kind: 'picture' },
    { id: 'matte-1', name: "Shot A's Alpha Gen (VEED Video Background Removal, v1)", kind: 'tool:matte' },
    { id: 'reframe-ev', name: 'Edit-video', kind: 'tool:edit-video' },
    { id: 'reframe-1c', name: 'Performance-reimagine', kind: 'tool:performance-reimagine' },
];

function setUp() {
    ROWS.length = 0; setRuns.length = 0; made.length = 0;
    ROWS.push(...LIVE_ROWS);
    const p = createProject('Leo test (throwaway)');
    const sc = createScene('INT. BEDROOM - NIGHT', 0); sc.id = 'sc1';
    p.scenes = [sc];
    p.shotRows = CODES.map((k, i) => createShotRow('sc1', i, `Beat ${k}.`, { id: `sr-${k}` }));
    useProjectStore.setState({ project: p } as never);
    useADSettingsStore.getState().setApprovalMode(String(p.id), 'smart');
    useSegments.getState().setAll(CODES.map((k, i) => ({ id: `seg-${k}`, timelineId: 'tl1', trackId: 'V1', start: i * 5, duration: 5,
        job: 'text-to-video', prompt: 'x', shotRowId: `sr-${k}`, clipId: `v-${k}`, source: {}, status: 'done', createdAt: i } as unknown as Segment)));
    useSegments.setState({ selectedIds: [] } as never);
    const view = { clips, tracks, inPoint: null, outPoint: null, playhead: 0, canUndo: false, canRedo: false, clipboard: [], timeline: { id: 'tl1', name: 'Timeline' }, timelines: [{ id: 'tl1', name: 'Timeline' }] };
    registerMuybridgeReader(() => ({ shots: [], timeline: { id: 'tl1', name: 'Timeline' }, otherTimelines: [], tracks, clips,
        segments: useSegments.getState().segments.map((s) => ({ id: s.id, trackId: s.trackId, start: s.start, end: s.start + s.duration, job: s.job, status: s.status, clipId: (s as unknown as { clipId: string }).clipId })),
        pictures: [], drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 10 } as unknown as TimelineSnapshot));
    registerTimelineEditDoor({ read: () => view } as never);
    registerCanvasPositionsReader((() => ROWS.map((r) => ({ id: r.id, x: 0, y: 0 }))) as never);
    registerCanvasCardDoors({ read: (id: string) => (ROWS.some((r) => r.id === id) ? { id, data: {} } : null) } as never);
    useADConversationStore.setState({ turns: [{ role: 'user', content: ASK }], jobProjectId: null, shotFocus: null, pending: null, busy: false } as never);
}
afterEach(() => { registerTimelineEditDoor(null); registerMuybridgeReader(null as never); registerCanvasPositionsReader(null); registerCanvasCardDoors(null); exec.mockClear(); });

describe('1 — the transcript replayed: add → set (by name, by "the Reimagine card", by id) → make, zero choice cards', () => {
    beforeEach(() => { setUp(); endADRun(); beginADRun(); beginADMove(); });
    it('the AD\'s own card is never asked about; ONE money card at the end', async () => {
        const set = { engine: 'fal-ltx-2-3-22b-v2v|ltx-2.3-22b-v2v', prompt: 'same performance, inside a spaceship cabin' };
        const replies = [
            reply('Adding the Reimagine card for Shot 1A.', 'addToolCard', { kind: 'change', row: 'Reimagine', clipId: 'v-a' }),
            reply('Setting LTX-2.3 22B and the spaceship cabin prompt on the Reimagine card.', 'setToolCard', { cardId: 'Performance-reimagine', ...set }),
            reply('Setting LTX-2.3 22B and the spaceship cabin prompt on the Reimagine card.', 'setToolCard', { cardId: 'the Reimagine card', ...set }),
            reply('Setting LTX-2.3 22B and the cabin prompt on the Reimagine card.', 'setToolCard', { cardId: 'reframe-new-1', ...set }),
            reply('Bringing up the Go-ahead card.', 'makeToolCard', { cardIds: 'reframe-new-1' }),
        ];
        let asked = 0;
        const cards: Array<Extract<ADExecuteOutcome, { status: 'needs-approval' }>> = [];
        const store = useADConversationStore.getState;
        const io: ADLoopIO = {
            askModel: async () => { const r = replies[asked++]; if (r === undefined) throw new Error(`asked more than scripted (${asked})`); return r; },
            addTurn: (t) => store().addTurn(t), getTurns: () => store().turns,
            onApproval: (o) => { cards.push(o); }, shouldStop: adStopRequested, wait: async () => {},
        };
        const stop = await runADLoop(io);
        const all = store().turns.map((t) => `${t.content} ${t.step ?? ''}`).join('\n');
        expect(stop, all).toBe('needs-approval');
        expect(made).toEqual(['reframe-new-1']);
        expect(store().turns.some((t) => t.madeCards?.includes('reframe-new-1')), 'the add step keeps the card id').toBe(true);
        expect(setRuns, all).toEqual(['reframe-new-1', 'reframe-new-1', 'reframe-new-1']);
        expect(all).not.toMatch(/Which card|Do you want|Not asked for/);
        expect(cards, JSON.stringify(cards.map((c) => c.prompt))).toHaveLength(1);
        expect(cards[0].tool).toBe('makeToolCard');
        expect(cards[0].confirmsTarget).toBeUndefined();
    });
    it('groundTarget: the director naming another TOOL card ("Edit Video") never beats the AD\'s own card', () => {
        ROWS.push({ id: 'reframe-new-1', name: 'Performance-reimagine', kind: 'tool:performance-reimagine' });
        const world = { project: useProjectStore.getState().project, segments: [], timeline: null, canvas: ROWS.map((r) => ({ ...r, state: '', into: [], out: [] })) } as unknown as LookupWorld;
        const t = { id: 'reframe-new-1', plainName: 'Performance-reimagine' };
        for (const latest of [ASK, TYPED]) {
            expect(groundTarget('canvas-card', t, world, { latest, recent: '', recentAD: '', onScreen: [], madeHere: ['reframe-new-1'] }, LABEL), latest).toEqual({ grounded: 'made-here' });
        }
        // not the AD's own → still the choice card (the rule is ONLY for its own cards)
        expect(groundTarget('canvas-card', t, world, { latest: ASK, recent: '', recentAD: '', onScreen: [] }, LABEL)?.grounded).toBe('asked');
    });
});

describe('2 — the choice card releases with the exact id: a real button click, a typed name', () => {
    let root: Root | null = null;
    beforeEach(() => { setUp(); globalThis.fetch = vi.fn(async () => new Response('{}', { status: 404 })) as unknown as typeof fetch; });
    afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ''; });
    const CHOICES = [
        { label: 'storyboard 1F "You\'re not my babysitter!"', value: 'shot-1' }, { label: 'Shot 1A', value: 'segment-seg-a' },
        { label: "Shot A's Alpha Gen (VEED Video Background Removal, v1)", value: 'matte-1' }, { label: 'Edit-video', value: 'reframe-ev' },
        { label: 'Performance-reimagine', value: 'reframe-new-1' },
    ];
    const card = () => ({ call: { tool: 'setToolCard', args: { cardId: 'reframe-new-1', prompt: 'same performance, inside a spaceship cabin' } },
        prompt: `Which card for “${LABEL}”?`, confirmsTarget: true as const, choices: CHOICES, choiceFor: { param: 'cardId', word: 'reframe-new-1' } });

    it('clicking the Performance-reimagine button (the overlay\'s .ad-btn-primary) runs setToolCard on that id; the brain\'s repeat is grounded', async () => {
        ROWS.push({ id: 'reframe-new-1', name: 'Performance-reimagine', kind: 'tool:performance-reimagine' });
        useADConversationStore.setState({ overlayOpen: true, overlayMode: 'converse', streaming: '', pending: card() } as never);
        const host = document.createElement('div'); document.body.appendChild(host);
        root = createRoot(host);
        await act(async () => { root!.render(<AssistantDirectorOverlay />); });
        const btn = [...document.querySelectorAll('[data-choice-card] .ad-btn-primary')].find((b) => b.textContent === 'Performance-reimagine') as HTMLButtonElement;
        expect(btn, 'the choice card is on screen with its button').toBeTruthy();
        expect(btn.disabled, 'the button is live while the card waits').toBe(false);
        await act(async () => { btn.click(); await new Promise((r) => setTimeout(r, 20)); });
        expect(exec.mock.calls[0]).toEqual([{ tool: 'setToolCard', args: expect.objectContaining({ cardId: 'reframe-new-1' }) }, { mustAsk: true }]);
        expect(setRuns).toEqual(['reframe-new-1']);
        expect(useADConversationStore.getState().turns.some((t) => t.picked?.includes('reframe-new-1')), 'the pick is kept for the job').toBe(true);
        // The live loop: the brain sends the SAME step again by name → now grounded (picked), it runs — no new card.
        const again = await executeADTool({ tool: 'setToolCard', args: { cardId: 'Performance-reimagine', prompt: 'x' } }, { fromModel: true });
        expect(again.status, JSON.stringify(again)).toBe('done');
        expect(setRuns).toEqual(['reframe-new-1', 'reframe-new-1']);
    });

    it('typing the transcript\'s answer picks that ONE option', () => {
        expect(namedChoice(TYPED, CHOICES)).toBe('reframe-new-1');
        expect(namedChoice(TYPED, [{ label: 'Performance-reimagine', value: 'reframe-1c' }, { label: 'Performance-reimagine', value: 'reframe-new-1' }]),
            'two tied names = not an answer (no guess)').toBeNull();
    });
});

describe('3 — a new cable re-feeds the shot\'s other Change it cards: not "Not asked for"', () => {
    it('sourceVideoUrl / sourceImageUrl are a view cache in the before/after look', () => {
        expect(withoutViewCache({ toolKey: 'edit-video', sourceVideoUrl: 'blob:x', sourceImageUrl: 'blob:y', toolParams: { prompt: 'p' } }))
            .toEqual({ toolKey: 'edit-video', toolParams: { prompt: 'p' } });
    });
});
