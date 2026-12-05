// @vitest-environment jsdom
/**
 * LOCK (owner 2026-12-02, xray-app-events = X-Ray step 2b): the X-Ray shows the app's own records next to the AD numbers.
 *  1. every app_events row lands in exactly one bucket (a part, or "no part"), from the row's part / its section;
 *  2. the top line counts what the page uses: never 0 while a part has numbers, and a failed read is said, never 0;
 *  3. a failed AI call / error row lists time, person, project, text, and opens its Run map turn;
 *  4. owner-only, read on the server.
 * Supabase and fetch are faked: no network, no real data.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { NextRequest } from 'next/server';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const OWNER = '11111111-1111-4111-8111-111111111111', GUEST = '22222222-2222-4222-8222-222222222222', OFF = '33333333-3333-4333-8333-333333333333';
const PROJECT = '44444444-4444-4444-8444-444444444444', SESSION = '55555555-5555-4555-8555-555555555555';
const h = vi.hoisted(() => ({ owner: null as string | null, tables: {} as Record<string, Record<string, unknown>[]>, fail: {} as Record<string, string>, reads: [] as string[] }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ Authorization: 'Bearer t' }) }));
vi.mock('@/lib/observability/owner', () => ({
    ownerRequestUserId: async () => h.owner,
    notFoundResponse: () => new Response('Not Found', { status: 404 }),
    ownerServiceClient: () => ({ sb: { from: (t: string) => {
        h.reads.push(t);
        const out = () => ({ data: h.fail[t] ? null : h.tables[t] ?? [], error: h.fail[t] ? { message: h.fail[t] } : null });
        const c = { select: () => c, gte: () => c, order: () => c, in: () => c, range: async () => out(), then: (ok: (v: unknown) => unknown) => Promise.resolve(out()).then(ok) };
        return c;
    } } }),
}));
vi.mock('@xyflow/react', () => ({
    ReactFlow: () => null, Background: () => null, Controls: () => null, MiniMap: () => null, Handle: () => null, BaseEdge: () => null,
    BackgroundVariant: { Dots: 'dots' }, Position: { Left: 'left', Right: 'right' }, getBezierPath: () => ['', 0, 0],
}));

import { SECTIONS } from '@/lib/app-events/shape';
import { appUse, partOfRow, TROUBLE_MAX, type AppEventReadRow, type AppUse } from '@/lib/observability/app-events-read';
import { adTurnCounts, type RunTurnLine } from '@/lib/observability/run-map';
import { GET } from '@/app/api/observability/app-events/route';
import { rangeLine, XRayTab } from '@/components/xray/XRayTab';

let n = 0;
const row = (o: Partial<AppEventReadRow>): AppEventReadRow => ({
    id: `r${++n}`, user_id: OWNER, session_id: 'b1', ad_session_id: null, ad_turn: null, project_id: PROJECT, page: 'muybridge', kind: 'page',
    name: 'Opened Muybridge', part: 'muybridge', level: 'ok', client_at: `2026-12-02T10:00:${String(n % 60).padStart(2, '0')}.000Z`, error: null, more: null, ...o,
});
const rows = (): AppEventReadRow[] => {
    n = 0;
    return [
        row({}), row({ session_id: 'b2', user_id: GUEST }),
        row({ kind: 'ai-call', name: 'text to image · Flux · fal', part: 'ai-hub' }),
        row({ kind: 'ai-call', name: 'text to image · Flux · fal', part: 'ai-hub', level: 'error', error: 'out of credits', ad_session_id: SESSION, ad_turn: 4 }),
        row({ kind: 'error', name: 'Could not save', part: null, level: 'error', user_id: GUEST }),
        row({ kind: 'error', name: 'A private line', part: null, level: 'error', user_id: OFF }),
    ];
};
const ctx = { ownerId: OWNER, projectNames: new Map([[PROJECT, 'My film']]), showWords: (id: string) => id !== OFF };
const line = (o: Partial<RunTurnLine>): RunTurnLine => ({ sessionId: 's', turn: 1, at: '2026-12-02T10:00:00Z', words: 'hi', level: 'ok', ended: true, ...o });

beforeEach(() => { h.owner = OWNER; h.fail = {}; h.reads = []; h.tables = { app_events: rows() as unknown as Record<string, unknown>[], projects: [{ id: PROJECT, title: 'My film' }], user_tiers: [], guest_passes: [{ user_id: GUEST }] }; vi.spyOn(console, 'error').mockImplementation(() => {}); });

describe('1 · counts per part', () => {
    it('pages, AI calls, failures, errors; errors with no part stay in their own line', () => {
        const u = appUse(rows(), ctx);
        expect(u).toMatchObject({ sessions: 2, events: 6 });
        const part = (id: string) => u.parts.find((p) => p.part === id)!;
        expect(part('muybridge')).toMatchObject({ pages: 2, aiCalls: 0, aiFailed: 0, errors: 0 });
        expect(part('ai-hub')).toMatchObject({ pages: 0, aiCalls: 2, aiFailed: 1, errors: 0 });
        expect(part('ai-hub').trouble).toEqual([expect.objectContaining({ who: 'You', project: 'My film', text: 'text to image · Flux · fal: out of credits', turn: { sessionId: SESSION, turn: 4 } })]);
        expect(u.noPart).toMatchObject({ errors: 2 });
        expect(u.noPart!.trouble.map((t) => t.text)).toEqual(['words hidden: research off', 'Could not save']); // newest first
        expect([...u.parts, u.noPart!].reduce((k, p) => k + p.pages + p.aiCalls + p.errors + p.other, 0)).toBe(u.events); // nothing lost
    });
    it('a page row: its part, else its section; an unknown part is never dropped', () => {
        for (const s of SECTIONS) expect(partOfRow({ kind: 'page', name: s.name, page: s.page, part: null }), s.path).toBe(s.part);
        expect(partOfRow({ kind: 'page', name: 'x', page: 'visualize', part: null })).toBeNull(); // three parts: not guessed
        expect(appUse([row({ kind: 'ai-call', part: 'gone' })], ctx).noPart).toMatchObject({ aiCalls: 1 });
    });
    it('shot warnings: their own counts and lines, never "other"; fixed is said', () => {
        const act1 = (level: string, o: Partial<AppEventReadRow> = {}) => row({ kind: 'action', part: 'storyboard', level, name: 'Shot 1B: The words name Witch, Leo; the camera sees Leo.', ...o });
        n = 0;
        const u = appUse([act1('warning'), act1('ok'), act1('question', { name: 'Shot 1B: went ahead with a warning: w' }), act1('warning', { user_id: OFF })], ctx);
        const p = u.parts[0];
        expect(p).toMatchObject({ part: 'storyboard', shotWarnings: 2, shotFixed: 1, shotWentAhead: 1, other: 0, errors: 0 });
        expect(p.trouble.map((t) => [t.kind, t.project, t.text])).toEqual([
            ['action', 'My film', 'words hidden: research off'],
            ['action', 'My film', 'Shot 1B: went ahead with a warning: w'],
            ['action', 'My film', 'Shot 1B: The words name Witch, Leo; the camera sees Leo. · fixed'],
            ['action', 'My film', 'Shot 1B: The words name Witch, Leo; the camera sees Leo.'],
        ]);
    });
    it('a said camera move (A2) is a note: counted as "Camera moves said", never a shot warning or trouble (owner 2026-12-03)', () => {
        const a2 = row({ kind: 'action', part: 'storyboard', level: 'warning', check: 'A2', name: 'Shot 1A: Starts on 5, ends on Sal and Deke.' });
        const p = appUse([a2], ctx).parts.find((x) => x.part === 'storyboard')!;
        expect(p).toMatchObject({ shotWarnings: 0, shotFixed: 0, shotWentAhead: 0, movesSaid: 1 });
        expect(p.trouble).toEqual([]);
    });
    it('the list stops at the cap, the count does not', () => {
        const u = appUse(Array.from({ length: TROUBLE_MAX + 7 }, () => row({ kind: 'error', part: null, level: 'error' })), ctx);
        expect(u.noPart!.errors).toBe(TROUBLE_MAX + 7);
        expect(u.noPart!.trouble).toHaveLength(TROUBLE_MAX);
    });
});

describe('2 · the top line', () => {
    it('matches the numbers; not read = said, never 0', () => {
        const t = adTurnCounts([line({}), line({ turn: 2 }), line({ sessionId: 's2' })]);
        expect(rangeLine(7, t, appUse(rows(), ctx))).toBe('Last 7 days: 3 AD turns in 2 AD sessions · 6 app records in 2 app sessions');
        expect(rangeLine(1, 'failed', 'loading')).toBe('Last 24 hours: the AD record could not be read · counting app records…');
        expect(rangeLine(30, 'failed', 'failed')).not.toMatch(/\b0\b/);
    });
});

describe('4 · the route', () => {
    const get = (qs = 'days=7') => GET(new NextRequest(`http://localhost/api/observability/app-events?${qs}`));
    it('not the owner → the plain 404, nothing read', async () => {
        h.owner = null;
        expect((await get()).status).toBe(404);
        expect(h.reads).toEqual([]);
    });
    it('a wrong range is refused', async () => { expect((await get('days=3')).status).toBe(400); });
    it('the owner gets counts; no user id leaves', async () => {
        const res = await get();
        const text = await res.text();
        expect(res.status).toBe(200);
        expect(JSON.parse(text).use).toMatchObject({ events: 6, sessions: 2, notes: [] });
        for (const id of [OWNER, GUEST, OFF]) expect(text).not.toContain(id);
        expect(text).toContain('Could not save'); // a guest is recorded: shown
        expect(text).not.toContain('A private line'); // research switched off: hidden
    });
    it('a failed read says why; a failed extra keeps the numbers and is noted', async () => {
        h.fail = { app_events: 'permission denied for table app_events' };
        const res = await get();
        expect(res.status).toBe(502);
        expect((await res.json()).error).toContain('permission denied');
        h.fail = { projects: 'boom', guest_passes: 'bang' };
        const ok = (await (await get()).json()).use as AppUse;
        expect(ok.events).toBe(6);
        expect(ok.notes.join(' ')).toMatch(/project names could not be read: boom.*guest list could not be read \(bang\)/);
    });
});

describe('3 · the X-Ray tab', () => {
    let host: HTMLDivElement, root: Root;
    const sys = (id: string, name: string) => ({ id, name, whatItDoes: '', kind: 'app', status: 'yellow', statusReason: '', paths: [], files: [{ path: 'a', lines: 1 }], lines: 0, filesRan: 0,
        entryPoints: [], callers: [], callees: [], lastEvents: [], knip: { unreachableFiles: 0, unreachableLines: 0, unusedExports: 0 } });
    const data = { systems: [sys('ai-hub', 'AI hub'), sys('assistant-director', 'AD'), sys('muybridge', 'Muybridge canvas')], edges: [], coverageSessions: [], traces: [], problems: [], generatedAt: null };
    const turns = adTurnCounts([line({}), line({ turn: 2, level: 'error' })]);
    let appAnswer: () => Response, asked: string[];
    const open = async (focus: string, onOpenTurn?: (s: string, t: number) => void) => {
        host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
        await act(async () => { root.render(<XRayTab days={7} focus={focus} onOpenTurn={onOpenTurn} />); });
        for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    };
    const q = (sel: string) => host.querySelector(sel) as HTMLElement | null;
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
    beforeEach(() => {
        asked = [];
        appAnswer = () => json({ ok: true, use: { ...appUse(rows(), ctx), notes: [] } });
        vi.stubGlobal('fetch', vi.fn(async (url: string) => {
            asked.push(url);
            return url.includes('/app-events') ? appAnswer() : url.includes('/run-map') ? json({ ok: true, parts: [], turns, note: null }) : json({ ok: true, tab: { ready: true, data, source: 'snapshot' } });
        }));
    });
    afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

    it('a part shows its line; the failed AI call lists its row and opens the Run map turn', async () => {
        const onOpenTurn = vi.fn();
        await open('ai-hub', onOpenTurn);
        const panel = q('[data-xray-app-panel="ai-hub"]')!;
        expect(panel.textContent).toContain('Pages opened 0 · AI calls 2 (1 failed) · Errors 0');
        expect(panel.querySelector('[data-testid="xray-app-rows"]')).toBeNull();
        await act(async () => { (panel.querySelector('[data-xray-app-open="ai-call"]') as HTMLElement).click(); });
        const list = panel.querySelector('[data-testid="xray-app-rows"]')!;
        expect(list.textContent).toMatch(/2026.* · You · My film/);
        await act(async () => { list.querySelector('button')!.click(); });
        expect(onOpenTurn).toHaveBeenCalledWith(SESSION, 4);
        expect(q('[data-testid="xray-app-nopart"]')!.textContent).toContain('Errors (no part): 2');
    });
    it('a part with shot warnings says them and lists them', async () => {
        h.tables.app_events = [];
        appAnswer = () => json({ ok: true, use: { ...appUse(['warning', 'ok'].map((level) => row({ kind: 'action', part: 'muybridge', level, name: 'Shot 1B: w' })), ctx), notes: [] } });
        await open('muybridge', vi.fn());
        const panel = q('[data-xray-app-panel="muybridge"]')!;
        expect(panel.textContent).toContain('Errors 0 · Shot warnings 1 (1 fixed, 0 went ahead)');
        await act(async () => { (panel.querySelector('[data-xray-app-open="action"]') as HTMLElement).click(); });
        expect(panel.querySelector('[data-testid="xray-app-rows"]')!.textContent).toMatch(/You · My film.*Shot 1B: w · fixed.*Shot 1B: w/);
    });
    it('the top line is never 0 while a part has numbers, and the AD part is never "not used"', async () => {
        await open('assistant-director', vi.fn());
        const top = q('[data-xray-range]')!.textContent!;
        expect(top).toContain('2 AD turns in 1 AD session · 6 app records in 2 app sessions');
        expect(top).not.toMatch(/\b0\b/);
        expect(host.textContent).not.toContain('0 recorded sessions');
        expect(q('[data-xray-ad-panel="assistant-director"]')!.textContent).toContain('The AD ran 2 turns · 1 failed');
    });
    it('no rows → the plain words', async () => {
        appAnswer = () => json({ ok: true, use: { sessions: 0, events: 0, parts: [], noPart: null, notes: [] } });
        await open('muybridge', vi.fn());
        expect(q('[data-testid="xray-app-empty"]')!.textContent).toBe('No app records in this range yet (recording started Dec 2)');
    });
    it('a failed read says so and shows no app numbers (never 0)', async () => {
        appAnswer = () => json({ ok: false, error: 'the cloud said no' }, 502);
        await open('ai-hub', vi.fn());
        expect(q('[data-testid="xray-app-error"]')!.textContent).toContain('the cloud said no');
        expect(q('[data-xray-app-panel]')).toBeNull();
        expect(q('[data-xray-range]')!.textContent).toContain('the app records could not be read');
    });
    it('an X-Ray-only viewer never asks for people\'s data', async () => {
        await open('ai-hub');
        expect(asked.filter((u) => /run-map|app-events/.test(u))).toEqual([]);
        expect(q('[data-xray-range]')).toBeNull();
    });
});

it('the browser files take only types from the server reader', () => {
    for (const f of ['XRayTab', 'XRayMap', 'AppRecords']) {
        const src = fs.readFileSync(`src/components/xray/${f}.tsx`, 'utf8');
        for (const l of src.split('\n').filter((x) => /app-events-read|observability\/run-map'/.test(x) && x.startsWith('import'))) expect(l, f).toMatch(/^import type/);
    }
});
