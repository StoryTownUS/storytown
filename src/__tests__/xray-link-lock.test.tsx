// @vitest-environment jsdom
/**
 * LOCK (owner 2026-12-01, xray-link = X-Ray step 1): the three /observability views tell ONE story —
 * AD tab (what went wrong) → Run map (each turn step by step) → X-Ray (which part of the app ran / failed).
 *  1. every AD tool maps to an X-Ray part (generated into run-map-tool-code.json by run-map-code-gen.ts
 *     buildToolPartMap — a new tool with no part fails here; regenerate: RUN_MAP_WRITE=1 npx vitest run
 *     src/__tests__/run-map-record-lock.test.ts);
 *  2. the X-Ray's numbers per part (partUsage) equal the Run map's own counts for the same turns (buildTurnSteps /
 *     listTurnLines — one truth; an approval question is 'asked', never 'failed');
 *  3. Run map "Ran in: <part>" → X-Ray at that part; an X-Ray failure reason → Run map at that turn.
 * Stubbed only: no network, no real data.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import type { ReactElement } from 'react';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ Authorization: 'Bearer t' }) }));
vi.mock('@/vendor/langfuse/trace-graph-view/components/TraceGraphView', () => ({ TraceGraphView: () => null }));
// React Flow needs a real layout engine; the X-Ray's own boxes are checked through the side panel instead.
vi.mock('@xyflow/react', () => ({
    ReactFlow: () => null, Background: () => null, Controls: () => null, MiniMap: () => null, Handle: () => null, BaseEdge: () => null,
    BackgroundVariant: { Dots: 'dots' }, Position: { Left: 'left', Right: 'right' }, getBezierPath: () => ['', 0, 0],
}));

import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { adTurnCounts, buildTurnSteps, listTurnLines, partUsage, toolPart, turnEvents, type RunTurn, type RunTurnLine, type RunTurnListRow } from '@/lib/observability/run-map';
import { isProblemLevel } from '@/lib/observability/run-map-graph';
import { RunMapView } from '@/app/observability/RunMapView';
import XRayMap from '@/components/xray/XRayMap';
import type { XRayData } from '@/lib/xray/xray-data';

const ROOT = process.cwd();
const systems = JSON.parse(fs.readFileSync(path.join(ROOT, 'xray/systems.json'), 'utf8')).systems as { id: string; name: string }[];

describe('1 · every AD tool runs in a named X-Ray part', () => {
    it('each tool → a part in xray/systems.json, with its plain name and a real app file', () => {
        const code = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/lib/observability/run-map-tool-code.json'), 'utf8')) as Record<string, { partFile: string }>;
        const missing: string[] = [];
        for (const t of AD_TOOLS) {
            const p = toolPart(t.key);
            const sys = p && systems.find((x) => x.id === p.id);
            if (!p || !sys) { missing.push(t.key); continue; }
            expect(p.name, t.key).toBe(sys.name);
            expect(fs.existsSync(path.join(ROOT, code[t.key].partFile)), `${t.key} → ${code[t.key].partFile}`).toBe(true);
        }
        expect(missing, 'AD tools with no X-Ray part — regenerate run-map-tool-code.json (RUN_MAP_WRITE=1)').toEqual([]);
    });
    it('a tool step carries its part (the Run map shows "Ran in")', () => {
        const [step] = buildTurnSteps([{ id: 'e1', session_id: 's', seq: 2, kind: 'tool-step', payload: { tool: 'addDraftShot', ok: true }, client_at: '2026-12-01T10:00:00Z' }], []);
        expect(step.part).toEqual(toolPart('addDraftShot'));
        expect(step.part?.name).toBe('Muybridge canvas');
    });
});

// A fixture of two sessions: ok, failed (twice the same way), an approval question, an untouched part, a research-off person.
const S1 = 'sess-1', S2 = 'sess-2';
let seq = 0;
const ev = (session: string, user: string, kind: string, payload: Record<string, unknown>, at: string): RunTurnListRow =>
    ({ id: `e${++seq}`, user_id: user, session_id: session, seq, kind, payload, client_at: `2026-12-01T10:${at}.000Z` });
const fixture = (): RunTurnListRow[] => {
    seq = 0;
    return [
        ev(S1, 'owner', 'director-message', { text: 'make a shot card', turnId: 'a' }, '00:00'),
        ev(S1, 'owner', 'tool-step', { tool: 'addDraftShot', ok: true, turnId: 'a' }, '00:01'),
        ev(S1, 'owner', 'tool-step', { tool: 'addCardToTimeline', ok: false, status: 'error', message: 'Muybridge is closed', turnId: 'a' }, '00:02'),
        ev(S1, 'owner', 'director-message', { text: 'again', turnId: 'b' }, '01:00'),
        ev(S1, 'owner', 'tool-step', { tool: 'addCardToTimeline', ok: false, status: 'error', message: 'Muybridge is closed', turnId: 'b' }, '01:01'),
        ev(S1, 'owner', 'tool-step', { tool: 'addCardToTimeline', status: 'needs-approval', question: 'Cover the clip?', turnId: 'b' }, '01:02'),
        ev(S2, 'guest', 'director-message', { text: 'private words', turnId: 'c' }, '02:00'),
        ev(S2, 'guest', 'tool-step', { tool: 'makeBiblePicture', ok: false, status: 'error', message: 'secret name', errorKind: 'network', turnId: 'c' }, '02:01'),
    ];
};

describe('2 · one truth: the X-Ray numbers = the Run map counts for the same turns', () => {
    it('used / failed / asked per part equal the tool steps buildTurnSteps draws; asked = listTurnLines asked', () => {
        const events = fixture();
        const ctx = { ownerId: 'owner', research: new Map<string, boolean>() };
        const parts = partUsage(events, ctx);
        // The Run map's own steps, turn by turn.
        const steps = events.filter((e) => e.kind === 'director-message')
            .flatMap((m) => buildTurnSteps(turnEvents(events.filter((e) => e.session_id === m.session_id), m.seq)!.events, []))
            .filter((s) => s.type === 'tool');
        for (const p of parts) {
            const mine = steps.filter((s) => s.part?.id === p.part);
            expect(p.used, p.part).toBe(mine.length);
            expect(p.failed, p.part).toBe(mine.filter((s) => s.level === 'error').length);
            expect(p.asked, p.part).toBe(mine.filter((s) => s.level === 'question').length);
        }
        const askedOnRunMap = listTurnLines(events, ctx).reduce((n, t) => n + (t.asked ?? 0), 0);
        expect(parts.reduce((n, p) => n + p.asked, 0)).toBe(askedOnRunMap);
        expect(parts.reduce((n, p) => n + p.used, 0)).toBe(5);

        const muy = parts.find((p) => p.part === 'muybridge')!;
        expect(muy).toMatchObject({ name: 'Muybridge canvas', used: 4, failed: 2, asked: 1 }); // the question is never a failure
        expect(muy.reasons).toEqual([{ reason: 'Muybridge is closed', count: 2, sessionId: S1, turn: 4 }]); // newest turn
        const bible = parts.find((p) => p.part === toolPart('makeBiblePicture')!.id)!;
        expect(bible.reasons[0].reason).toBe('reason: network'); // research off → the words stay hidden
        expect(parts.some((p) => p.part === 'academy')).toBe(false); // never touched → not in the list
    });
    it('X-1: the AD part = the Run map turns (same list, same "failed", same "asked you to approve")', () => {
        const lines = listTurnLines(fixture(), { ownerId: 'owner', research: new Map() });
        const t = adTurnCounts(lines);
        expect(t).toMatchObject({ turns: lines.length, failed: lines.filter((l) => isProblemLevel(l.level)).length, asked: lines.reduce((n, l) => n + (l.asked ?? 0), 0) });
        expect(t).toMatchObject({ turns: 3, sessions: 2, failed: 3, askedTurns: 1, asked: 1 });
        expect(t.failedTurns.map((l) => l.turn)).toEqual([7, 4, 1]); // newest first
    });
});

/* ── 3 · the links between the tabs ── */
let host: HTMLDivElement;
let root: Root;
const flush = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function mount(el: ReactElement) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root.render(el); });
    await flush();
}
const q = (sel: string) => host.querySelector(sel) as HTMLElement | null;
afterEach(() => { act(() => root?.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

describe('3 · Run map ⇄ X-Ray', () => {
    it('a tool step says "Ran in: Muybridge canvas"; the click opens that part', async () => {
        const turns: RunTurnLine[] = [{ sessionId: S1, turn: 1, at: new Date().toISOString(), words: 'make a shot card', level: 'ok', ended: true }];
        const run: RunTurn = { sessionId: S1, turn: 1, turnId: 'a', code: { repo: null, sha: null, note: null },
            steps: buildTurnSteps([{ id: 't1', session_id: S1, seq: 2, kind: 'tool-step', payload: { tool: 'addDraftShot', label: 'Add a draft shot card', ok: true }, client_at: new Date().toISOString() }], []) };
        vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
        vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(
            new URL(url, 'http://x').searchParams.get('session') ? { ok: true, ...run } : { ok: true, turns, note: null }), { status: 200 })));
        const onOpenPart = vi.fn();
        await mount(<RunMapView days={7} onOpenPart={onOpenPart} />);
        const bar = q('[data-testid="rm-bar-row"]')!;
        await act(async () => { bar.click(); });
        const ranIn = q('[data-testid="rm-ran-in"]')!;
        expect(ranIn.textContent).toBe('Muybridge canvas');
        expect(ranIn.closest('div')!.textContent).toBe('Ran inMuybridge canvas'); // plain words, never the tool key
        await act(async () => { ranIn.click(); });
        expect(onOpenPart).toHaveBeenCalledWith('muybridge');
    });

    it('X-Ray: a focused part shows the AD numbers + failure reasons → the Run map turn; untouched parts say so', async () => {
        const sys = (id: string, name: string) => ({ id, name, whatItDoes: '', kind: 'internal', status: 'yellow', statusReason: '', paths: [], files: [], lines: 0, filesRan: 0,
            entryPoints: [], callers: [], callees: [], lastEvents: [], knip: { unreachableFiles: 0, unreachableLines: 0, unusedExports: 0 } });
        const data = { systems: [sys('muybridge', 'Muybridge canvas'), sys('academy', 'Academy'), sys('assistant-director', 'Assistant Director (AD) & AI chats')], edges: [], coverageSessions: [], traces: [], problems: [], generatedAt: null } as unknown as XRayData;
        const parts = partUsage(fixture(), { ownerId: 'owner', research: new Map() });
        const onOpenTurn = vi.fn();
        const turns = adTurnCounts(listTurnLines(fixture(), { ownerId: 'owner', research: new Map() }));
        const ad = { byPart: new Map(parts.map((p) => [p.part, p])), turns, onOpenTurn };
        await mount(<XRayMap data={data} embedded ad={ad} focusId="muybridge" />);
        const panel = q('[data-xray-ad-panel="muybridge"]')!;
        expect(panel.textContent).toContain('AD used it 4 times · 2 failed · 1 asked you to approve');
        const reason = [...panel.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Muybridge is closed'))!;
        expect(reason.className).toContain('text-[#f3a3a3]');
        await act(async () => { reason.click(); });
        expect(onOpenTurn).toHaveBeenCalledWith(S1, 4);

        act(() => root.unmount());
        await mount(<XRayMap data={data} embedded ad={ad} focusId="academy" />);
        expect(q('[data-xray-ad-panel="academy"]')!.textContent).toContain('Not used by the AD in this range');

        act(() => root.unmount());
        await mount(<XRayMap data={data} embedded ad={ad} focusId="assistant-director" />);
        const adPart = q('[data-xray-ad-panel="assistant-director"]')!;
        expect(adPart.textContent).toContain('The AD ran 3 turns · 3 failed · 1 asked you to approve');
        expect(adPart.textContent).not.toContain('Not used by the AD');
        await act(async () => { [...adPart.querySelectorAll('button')].find((b) => b.textContent === 'again')!.click(); });
        expect(onOpenTurn).toHaveBeenLastCalledWith(S1, 4);
    });

    it('the Run map opens the turn an X-Ray reason points at', async () => {
        const now = Date.now();
        const turns: RunTurnLine[] = [
            { sessionId: S1, turn: 1, at: new Date(now).toISOString(), words: 'newest', level: 'ok', ended: true },
            { sessionId: S1, turn: 4, at: new Date(now - 60_000).toISOString(), words: 'the failed one', level: 'error', ended: true },
        ];
        const asked: string[] = [];
        vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
        vi.stubGlobal('fetch', vi.fn(async (url: string) => {
            const u = new URL(url, 'http://x').searchParams;
            if (u.get('session')) asked.push(u.get('turn')!);
            return new Response(JSON.stringify(u.get('session') ? { ok: true, sessionId: S1, turn: Number(u.get('turn')), turnId: null, code: { repo: null, sha: null, note: null }, steps: [] } : { ok: true, turns, note: null }), { status: 200 });
        }));
        await mount(<RunMapView days={7} openAt={{ sessionId: S1, turn: 4 }} />);
        expect(asked.at(-1)).toBe('4');
        expect(q('.rm-turn--on')?.textContent).toContain('the failed one');
        expect(q('[data-testid="rm-not-in-range"]')).toBeNull();

        act(() => root.unmount());
        await mount(<RunMapView days={7} openAt={{ sessionId: S1, turn: 99 }} />);
        expect(q('[data-testid="rm-not-in-range"]')?.textContent).toContain('not in this range'); // never another turn without a word
    });
});

describe('4 · the doors stay owner-only and plain', () => {
    it('the X-Ray numbers come from the owner-only run-map route; an X-Ray-only viewer never asks', () => {
        const route = fs.readFileSync(path.join(ROOT, 'src/app/api/observability/run-map/route.ts'), 'utf8');
        expect(route.indexOf('isOwnerRequest(req)')).toBeLessThan(route.indexOf('listPartUsage('));
        const tab = fs.readFileSync(path.join(ROOT, 'src/components/xray/XRayTab.tsx'), 'utf8');
        expect(tab).toMatch(/if \(!withAD\) return;/);
        const client = fs.readFileSync(path.join(ROOT, 'src/app/observability/ObservabilityClient.tsx'), 'utf8');
        expect(client).toMatch(/<TabsContent value="xray"><XRayTab \/><\/TabsContent>/); // the X-Ray-only page: no AD numbers
    });
});
