// @vitest-environment jsdom
/* ad-approval-loop-2 LOCK (Axon live run 2026-12-09 ~21:40, "Leo test (throwaway)", Brain Gemini 3.6 Flash, Approval Smart, $0):
   addToolCard ran, then `Do you want "Set a tool card's engine and settings" for Restyle too?` as plain text (no buttons);
   "Yes — the Restyle card you just added to Shot 1A. Set it…" → the SAME line again. Cause: groundTarget asked "named
   ANOTHER one" BEFORE it looked at the cards the AD made itself — naming Shot 1A (the card's own shot) beat the AD's card.
   1. A card the AD made in this conversation is grounded for EVERY card tool, no question, whatever else is named.
   2. A grounding question that needs the director = the choice card (one button per candidate id); a typed answer naming
      one releases it with that id.
   3. One director message → addToolCard ×7 → setToolCard ×7 → makeToolCard {cardIds ×7} behind ONE Go-ahead card;
      zero "Do you want"; the yes runs each card once.
   Scripted brain, real loop / executor / target check / money gate; the card runs are faked. No network, nothing paid. */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { ROWS, made, setRuns, fakeMake } = vi.hoisted(() => ({
    ROWS: [] as Array<{ id: string; name: string }>,
    made: [] as string[],
    setRuns: [] as string[],
    fakeMake: vi.fn(async (args: Record<string, unknown>) => ({ ok: true, message: `Made card ${String(args.cardId)}.`, data: { cardId: args.cardId } })),
}));
vi.mock('@/lib/assistant-director/ad-lookup', async (orig) => {
    const real = await orig<typeof import('@/lib/assistant-director/ad-lookup')>();
    // The canvas as the lookup reads it: the seven shot cards + every card the (faked) addToolCard put on it.
    return { ...real, liveWorld: async (needs?: ReadonlySet<import('@/lib/assistant-director/ad-lookup').LookupKind>) => ({ ...(await real.liveWorld(needs)), canvas: ROWS.map((r) => ({ ...r, kind: r.id.startsWith('shot-') ? 'shot' : 'tool:change', state: '', into: [], out: [] })) }) };
});
vi.mock('@/lib/assistant-director/ad-tools', async (orig) => {
    const real = await orig<typeof import('@/lib/assistant-director/ad-tools')>();
    const add = { ...real.getADTool('addToolCard')!, precheck: undefined, run: async (args: Record<string, unknown>) => {
        const cardId = `card-${made.length + 1}`;
        made.push(cardId);
        ROWS.push({ id: cardId, name: 'Restyle (Kling 3.0 Omni Edit Standard)' }); // seven tied names: no word tells them apart
        return { ok: true, message: `Added a Restyle card (card ${cardId}) wired to clip ${String(args.clipId)}.`, data: { cardId, kind: 'change', clipId: args.clipId } };
    } };
    const set = { ...real.getADTool('setToolCard')!, precheck: undefined, run: async (args: Record<string, unknown>) => {
        setRuns.push(String(args.cardId));
        return { ok: true, message: `Set card ${String(args.cardId)} — not run, nothing charged.`, data: { cardId: args.cardId } };
    } };
    const mk = real.getADTool('makeToolCard')!;
    const batchRun = mk.run;
    // The REAL batch loop (ONE yes → each card's own run); only a single card's run is faked.
    mk.run = (args, ctx) => (Array.isArray(args.cardIds) || typeof args.cardIds === 'string' ? batchRun(args, ctx) : fakeMake(args));
    return { ...real, getADTool: (k: string) => (k === 'addToolCard' ? add : k === 'setToolCard' ? set : real.getADTool(k)) };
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
import { withChoice } from '@/lib/assistant-director/ad-target-check';
import { beginADRun, endADRun, adStopRequested } from '@/lib/assistant-director/ad-stop';
import { beginADMove } from '@/lib/undo/ad-step-undo';
import { registerMuybridgeReader, registerTimelineEditDoor, registerCanvasPositionsReader, registerCanvasCardDoors, type TimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';

const CODES = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
const ASK = 'Put a Restyle card on each of Shots 1A to 1G, set each to Kling 3.0 Omni Edit Standard, then make all seven — show me ONE Go-ahead card first.';
const block = (tool: string, args: Record<string, unknown>) => '```ad-action\n' + JSON.stringify({ tool, args }) + '\n```';
const tracks = [{ id: 'V1', name: 'V1', kind: 'video', locked: false, muted: false, subtitle: false }];
const clips = CODES.map((k, i) => ({ id: `v-${k}`, trackId: 'V1', trackName: 'V1', kind: 'video', start: i * 5, end: i * 5 + 5, duration: 5, speed: 1, locked: false, maxDuration: null, linkedClipIds: [] }));

function setUp() {
    ROWS.length = 0; made.length = 0; setRuns.length = 0; fakeMake.mockClear();
    const p = createProject('Leo test (throwaway)');
    const sc = createScene('INT. HALL - NIGHT', 0); sc.id = 'sc1';
    p.scenes = [sc];
    p.shotRows = CODES.map((k, i) => createShotRow('sc1', i, `Beat ${k}.`, { id: `sr-${k}` }));
    useProjectStore.setState({ project: p } as never);
    useADSettingsStore.getState().setApprovalMode(String(p.id), 'smart');
    useSegments.getState().setAll(CODES.map((k, i) => ({ id: `seg-${k}`, timelineId: 'tl1', trackId: 'V1', start: i * 5, duration: 5,
        job: 'text-to-video', prompt: 'x', shotRowId: `sr-${k}`, clipId: `v-${k}`, source: {}, status: 'done', createdAt: i } as unknown as Segment)));
    useSegments.setState({ selectedIds: [] } as never);
    ROWS.push(...CODES.map((k) => ({ id: `shot-node-${k}`, name: `Shot 1${k.toUpperCase()}` })));
    const view = { clips, tracks, inPoint: null, outPoint: null, playhead: 0, canUndo: false, canRedo: false, clipboard: [], timeline: { id: 'tl1', name: 'Timeline' }, timelines: [{ id: 'tl1', name: 'Timeline' }] };
    registerMuybridgeReader(() => ({ shots: [], timeline: { id: 'tl1', name: 'Timeline' }, otherTimelines: [], tracks, clips,
        segments: useSegments.getState().segments.map((s) => ({ id: s.id, trackId: s.trackId, start: s.start, end: s.start + s.duration, job: s.job, status: s.status, clipId: (s as unknown as { clipId: string }).clipId })),
        pictures: [], drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 35 } as unknown as TimelineSnapshot));
    registerTimelineEditDoor({ read: () => view } as never);
    // The canvas's own readers, over the same rows: the add / set read-backs find each card by id.
    registerCanvasPositionsReader((() => ROWS.map((r) => ({ id: r.id, x: 0, y: 0 }))) as never);
    registerCanvasCardDoors({ read: (id: string) => (ROWS.some((r) => r.id === id) ? { id, data: {} } : null) } as never);
    useADConversationStore.setState({ turns: [{ role: 'user', content: ASK }], jobProjectId: null, shotFocus: null, pending: null } as never);
}
afterEach(() => { registerTimelineEditDoor(null); registerMuybridgeReader(null as never); registerCanvasPositionsReader(null); registerCanvasCardDoors(null); });

describe('3 — one message → 7 adds, 7 sets, 7 makes behind ONE Go-ahead card', () => {
    beforeEach(() => { setUp(); endADRun(); beginADRun(); beginADMove(); });
    it('zero "Do you want"; one card; the yes runs each card once', async () => {
        const ids = CODES.map((_, i) => `card-${i + 1}`);
        const replies = [
            ...CODES.map((k) => block('addToolCard', { kind: 'change', row: 'Restyle', clipId: `v-${k}` })),
            ...ids.map((id) => block('setToolCard', { cardId: id, engine: 'Kling 3.0 Omni Edit Standard' })),
            block('makeToolCard', { cardIds: ids.join(',') }),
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
        expect(made).toEqual(ids);
        expect(setRuns, all).toEqual(ids);
        expect(all).not.toMatch(/Do you want/);
        expect(cards).toHaveLength(1);
        expect(cards[0].tool).toBe('makeToolCard');
        expect(cards[0].confirmsTarget).toBeUndefined(); // the money card, not a target question
        expect(cards[0].prompt).toMatch(/these 7 cards/);
        expect(cards[0].prompt.match(/^\d\. .+: no clear price yet$/gm)).toHaveLength(7); // a line per card (ids said as plain names)
        expect(fakeMake).not.toHaveBeenCalled(); // nothing ran before the yes
        // The yes = approvePending's own call (the typed-yes → approvePending link: ad-approval-loop-lock 3).
        const out = await executeADTool({ tool: cards[0].tool, args: cards[0].args }, { approved: true, card: cards[0].prompt });
        expect(out.status, JSON.stringify(out)).toBe('done');
        expect(fakeMake.mock.calls.map((c) => c[0].cardId)).toEqual(ids);
    });
});

describe('1 — a card the AD made is grounded for every card tool', () => {
    beforeEach(() => { setUp(); });
    const world = () => ({ project: useProjectStore.getState().project, segments: [], timeline: null, canvas: ROWS.map((r) => ({ ...r, kind: r.id.startsWith('shot-') ? 'shot' : 'tool:change', state: '', into: [], out: [] })) }) as unknown as LookupWorld;
    it('the live words ("…the Restyle card you just added to Shot 1A") name Shot 1A — the AD\'s own card still runs, no question', () => {
        ROWS.push({ id: 'card-1', name: 'Restyle (Kling 3.0 Omni Edit Standard)' }, { id: 'card-2', name: 'Restyle (Kling 3.0 Omni Edit Standard)' });
        const g = groundTarget('canvas-card', { id: 'card-1', plainName: 'Restyle (Kling 3.0 Omni Edit Standard)' }, world(),
            { latest: 'Yes — the Restyle card you just added to Shot 1A. Set it to Kling.', recent: '', recentAD: '', onScreen: [], madeHere: ['card-1'] }, "Set a tool card's engine and settings");
        expect(g).toEqual({ grounded: 'made-here' });
    });
    it('not made here + the director named another → the choice card: buttons by id, never "… too?" prose', () => {
        ROWS.push({ id: 'card-9', name: 'Restyle (Kling 3.0 Omni Edit Standard)' });
        const g = groundTarget('canvas-card', { id: 'card-9', plainName: 'Restyle (Kling 3.0 Omni Edit Standard)' }, world(),
            { latest: 'Set Shot 1A to Kling.', recent: '', recentAD: '', onScreen: [] }, "Set a tool card's engine and settings")!;
        expect(g.grounded).toBe('asked');
        expect(g.question).toBe('Which card for “Set a tool card\'s engine and settings”?');
        expect(g.choices?.map((c) => c.id)).toEqual(['shot-node-a', 'card-9']);
    });
});

describe('2 — the choice card: a pick or a typed name releases it with that id', () => {
    const choices = [{ label: 'Shot 1A', value: 'shot-node-a' }, { label: 'Shot 1B', value: 'shot-node-b' }];
    it('namedChoice: one named → its id; none or a bare yes → null', () => {
        expect(namedChoice('the 1B one please', choices)).toBe('shot-node-b');
        expect(namedChoice('yes', choices)).toBeNull();
        expect(namedChoice('Shot 1A and Shot 1B', choices)).toBeNull();
    });
    it('withChoice swaps the brain\'s word for the picked id (one param or one word of a list)', () => {
        expect(withChoice({ cardId: 'Restyle' }, { param: 'cardId', word: 'Restyle' }, 'card-3')).toEqual({ cardId: 'card-3' });
        expect(withChoice({ cardIds: 'card-1,Restyle' }, { param: 'cardIds', word: 'Restyle' }, 'card-3')).toEqual({ cardIds: 'card-1,card-3' });
        expect(withChoice({ clipIds: ['v-a', 'x'] }, { param: 'clipIds', word: 'x' }, 'v-b')).toEqual({ clipIds: ['v-a', 'v-b'] });
    });
    it('the executor raises "Which …?" as a needs-approval card with the candidates as choices', async () => {
        setUp();
        ROWS.push({ id: 'card-8', name: 'Restyle (Kling 3.0 Omni Edit Standard)' }, { id: 'card-9', name: 'Restyle (Kling 3.0 Omni Edit Standard)' });
        useADConversationStore.setState({ turns: [{ role: 'user', content: 'Set Shot 1A to Kling.' }] } as never);
        const out = await executeADTool({ tool: 'setToolCard', args: { cardId: 'card-9', engine: 'Kling' } }, { fromModel: true });
        expect(out.status, JSON.stringify(out)).toBe('needs-approval');
        if (out.status === 'needs-approval') {
            expect(out.confirmsTarget).toBe(true);
            expect(out.choices?.map((c) => c.value)).toEqual(['shot-node-a', 'card-9']);
            expect(out.choiceFor).toEqual({ param: 'cardId', word: 'card-9' });
        }
        expect(setRuns).toEqual([]);
    });
});
