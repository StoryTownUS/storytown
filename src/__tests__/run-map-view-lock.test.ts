/**
 * LOCK (owner 2026-11-25, run-map-2) — the owner's RUN MAP draws one AD turn with Langfuse's proven open code
 * (copied, MIT, never from ee/), and our adapter (lib/observability/run-map-graph.ts) maps a turn to boxes with
 * the right levels and parent links, in plain words (no page / rule ids), with code links pinned to repo + sha.
 * The route stays owner-only (the plain 404 for anyone else, nothing read).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const h = vi.hoisted(() => ({
    users: {} as Record<string, { id: string; email: string }>,
    tables: {} as Record<string, Record<string, unknown>[]>,
    reads: [] as string[],
}));
vi.mock('@supabase/supabase-js', () => ({
    createClient: () => ({
        auth: { getUser: async (token: string) => (h.users[token] ? { data: { user: h.users[token] }, error: null } : { data: { user: null }, error: { message: 'invalid JWT' } }) },
        from: (table: string) => {
            let rows = [...(h.tables[table] ?? [])];
            const chain = {
                select: () => chain, gte: () => chain, order: () => chain,
                eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return chain; },
                in: (c: string, vs: unknown[]) => { rows = rows.filter((r) => vs.includes(r[c])); return chain; },
                range: async (a: number, b: number) => { h.reads.push(table); return { data: rows.slice(a, b + 1), error: null }; },
                then: (ok: (v: unknown) => unknown) => { h.reads.push(table); return Promise.resolve({ data: rows, error: null }).then(ok); },
            };
            return chain;
        },
    }),
}));

import { NextRequest } from 'next/server';
import { GET } from '@/app/api/observability/run-map/route';
import { buildTurnSteps, listTurnLines, TURN_WORDS_HIDDEN, type RunEventRow, type RunTurnListRow } from '@/lib/observability/run-map';
import { RULE_WORDS, codeUrl, plainName, toAgentGraphData, toObservations, toTimelineRoots } from '@/lib/observability/run-map-graph';
import { HONESTY_RULE_IDS } from '@/lib/assistant-director/ad-metrics';
import { buildExpandedGraph } from '@/vendor/langfuse/trace-graph-view/buildExpandedGraph';
import { buildGraphFromStepData } from '@/vendor/langfuse/trace-graph-view/buildGraphCanvasData';
import { buildStepData } from '@/vendor/langfuse/trace-graph-view/buildStepData';
import { MAP_DIRECTION, READABLE_SCALE, fitTransform } from '@/vendor/langfuse/trace-graph-view/components/ElkGraphRenderer';
import { glowFor } from '@/vendor/langfuse/trace-graph-view/components/GraphNode';
import { LEVEL_GLOW, NO_TIME, boxFacts, brainTimeMissing, turnStats } from '@/app/observability/RunMapView';
import { STATUS_COLORS } from '@/components/xray/xray-colors';
import { STATUS_COLORS as XRAY_MAP_COLORS } from '@/components/xray/XRayMap';

const S = 'a1a1a1a1-2222-4333-8444-555555555555';
const T = 'turn-1';
const ev = (seq: number, kind: string, payload: Record<string, unknown>, at: string): RunEventRow =>
    ({ id: `e${seq}`, session_id: S, seq, kind, payload: { turnId: T, ...payload }, client_at: at });
/** brain → tool → caught → brain → tool (failed) → passed → reply */
const FIXTURE: RunEventRow[] = [
    ev(1, 'director-message', { text: 'Make shot 1A move' }, '2026-11-25T10:00:00.000Z'),
    ev(2, 'ad-reply', { jobId: 'J', stepIndex: 0, ms: 3000, text: 'Reading the cards.', skillsAttached: ['muybridge-timeline', 'sound'] }, '2026-11-25T10:00:03.000Z'),
    ev(3, 'tool-step', { jobId: 'J', stepIndex: 0, tool: 'readToolCards', label: 'Read the tool cards', ok: true, ms: 500 }, '2026-11-25T10:00:03.600Z'),
    ev(4, 'honesty-catch', { jobId: 'J', stepIndex: 0, kind: 'no-work-claim', reason: 'said it moved the shot, no tool ran' }, '2026-11-25T10:00:03.700Z'),
    ev(5, 'ad-reply', { jobId: 'J', stepIndex: 1, ms: 2000, text: 'Moving it now.' }, '2026-11-25T10:00:06.000Z'),
    ev(6, 'tool-step', { jobId: 'J', stepIndex: 1, tool: 'moveShot', ok: false, message: 'Shot 1A is locked.', ms: 300 }, '2026-11-25T10:00:06.400Z'),
    ev(7, 'honesty-pass', { jobId: 'J', stepIndex: 1, line: 'Honesty check · passed' }, '2026-11-25T10:00:06.500Z'),
];
const CALLS = [{ id: 'c1', created_at: '', session_id: S, job_id: 'J', step_index: 0, cost: 0.002, usage: { provider: 'gemini', model: 'gemini-3.6-flash', inputTokens: 100, outputTokens: 20 } }];

describe('run map adapter — one turn → boxes', () => {
    const steps = buildTurnSteps(FIXTURE, CALLS);
    const obs = toObservations(steps);
    const by = (id: string) => obs.find((o) => o.id === id)!;

    it('maps each step to its Langfuse type + level, with parent links to the brain call that asked', () => {
        expect(obs.map((o) => [o.id, o.type, o.level, o.parentObservationId])).toEqual([
            ['e1', 'AGENT', 'DEFAULT', null],
            ['e2', 'GENERATION', 'DEFAULT', 'e1'],
            ['e2:pages', 'SPAN', 'DEFAULT', 'e2'],
            ['e3', 'TOOL', 'DEFAULT', 'e2'],
            ['e4', 'GUARDRAIL', 'WARNING', 'e2'],
            ['e5', 'GENERATION', 'DEFAULT', 'e1'],
            ['e6', 'TOOL', 'ERROR', 'e5'],
            ['e7', 'GUARDRAIL', 'DEFAULT', 'e5'],
            ['e5:reply', 'AGENT', 'DEFAULT', 'e1'],
        ]);
        expect(by('e6').statusMessage).toBe('Shot 1A is locked.');
    });

    it('checks stay visible as boxes in BOTH map views (never filtered out as EVENTs)', () => {
        const data = toAgentGraphData(obs);
        const expanded = buildExpandedGraph(data);
        for (const id of ['e4', 'e7']) expect(expanded.graph.nodes.some((n) => n.id === id)).toBe(true);
        expect(expanded.graph.nodes.find((n) => n.id === 'e6')?.level).toBe('ERROR');
        const grouped = buildGraphFromStepData(buildStepData(data));
        expect(grouped.graph.nodes.some((n) => n.label.startsWith('Honesty check · caught'))).toBe(true);
        expect(grouped.graph.nodes.find((n) => n.label === 'Move shot')?.level).toBe('ERROR');
    });

    it('box names are plain words: no page ids, no rule ids, no tool keys, no seconds/cost (stable for grouping)', () => {
        const names = obs.map((o) => o.name);
        expect(by('e2:pages').name).toBe('Pages: Muybridge timeline, Sound');
        expect(by('e4').name).toBe(`Honesty check · caught: ${RULE_WORDS['no-work-claim']}`);
        expect(by('e6').name).toBe('Move shot');
        expect(by('e2').name).not.toMatch(/ · /);
        for (const n of names) expect(n).not.toMatch(/muybridge-timeline|no-work-claim|moveShot|readToolCards|\$/);
        for (const id of HONESTY_RULE_IDS) expect(RULE_WORDS[id]).toMatch(/^[^-]*\S/);
        for (const n of Object.values(RULE_WORDS)) expect(n).not.toMatch(/^[a-z]+(-[a-z]+)+$/);
    });

    it('the timeline tree nests each step under its parent', () => {
        const roots = toTimelineRoots(obs);
        expect(roots.map((r) => r.id)).toEqual(['e1']);
        expect(roots[0].children.map((c) => c.id)).toEqual(['e2', 'e5', 'e5:reply']);
        expect(roots[0].children[1].children.map((c) => [c.id, c.level])).toEqual([['e6', 'ERROR'], ['e7', 'DEFAULT']]);
    });

    it('the code link is GitHub pinned to repo + sha (+ line)', () => {
        const at = { file: 'src/lib/assistant-director/ad-honesty.ts', symbol: 'checkReply', line: 42 };
        expect(codeUrl({ repo: 'owner/story-town', sha: 'abc123', note: null }, at))
            .toBe('https://github.com/owner/story-town/blob/abc123/src/lib/assistant-director/ad-honesty.ts#L42');
        expect(codeUrl({ repo: null, sha: 'abc123', note: 'x' }, at)).toBeNull();
        expect(plainName(steps[0])).toBe('You: Make shot 1A move');
    });
});

describe('run map turns list', () => {
    const OWNER = '11111111-2222-4333-8444-555555555555';
    const OTHER = '99999999-2222-4333-8444-555555555555';
    const rows: RunTurnListRow[] = [
        ...FIXTURE.map((e) => ({ ...e, user_id: OWNER })),
        { id: 'o1', session_id: 'b2', seq: 1, kind: 'director-message', payload: { text: 'secret plan', turnId: 'x' }, client_at: '2026-11-25T11:00:00.000Z', user_id: OTHER },
    ];
    it('newest first; the level is the worst step; words only for the owner + research-on people', () => {
        const lines = listTurnLines(rows, { ownerId: OWNER, research: new Map([[OTHER, false]]) });
        expect(lines.map((l) => [l.words, l.level, l.ended])).toEqual([[TURN_WORDS_HIDDEN, 'ok', false], ['Make shot 1A move', 'error', true]]);
    });
});

describe('GET /api/observability/run-map — owner only', () => {
    beforeEach(() => {
        process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-SECRET';
        h.users = { 'owner-token': { id: 'o', email: 'owner@example.com' }, 'other-token': { id: 'x', email: 'someone@example.com' } };
        h.tables = { ad_session_events: [], ad_model_calls: [], user_tiers: [] };
        h.reads = [];
    });
    const req = (token: string | null, qs: string) => new NextRequest(`http://localhost/api/observability/run-map?${qs}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
    it('anyone but the owner gets the plain 404 and nothing is read (list and one turn)', async () => {
        for (const token of [null, 'nope', 'other-token']) {
            for (const qs of ['days=7', `session=${S}&turn=1`]) expect((await GET(req(token, qs))).status).toBe(404);
        }
        expect(h.reads).toEqual([]);
    });
    it('the owner gets the turns list', async () => {
        const res = await GET(req('owner-token', 'days=7'));
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ ok: true, turns: [] });
    });
});

describe('copied Langfuse code carries its MIT header and never comes from ee/', () => {
    const ROOT = process.cwd();
    const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = path.join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
    const files = [...walk(path.join(ROOT, 'src/vendor/langfuse')), ...walk(path.join(ROOT, 'src/__tests__/langfuse'))].filter((f) => /\.(ts|tsx)$/.test(f));
    it('every copied file names its Langfuse source path + commit + the MIT copyright', () => {
        expect(files.length).toBeGreaterThanOrEqual(30);
        for (const f of files) {
            const head = readFileSync(f, 'utf8').split('\n').slice(0, 6).join('\n');
            expect(head, f).toMatch(/Copied from Langfuse — https:\/\/github\.com\/langfuse\/langfuse\/blob\/9f1f9a6[0-9a-f]*\/web\/src\//);
            expect(head, f).toContain('Copyright (c) 2023-2026 ClickHouse, Inc. — MIT');
            expect(head, f).not.toMatch(/\/ee\//);
        }
        expect(readFileSync(path.join(ROOT, 'src/vendor/langfuse/LICENSE'), 'utf8')).toContain('MIT Expat');
    });
    it('Langfuse, elkjs (and d3) are thanked on /credits', () => {
        const credits = readFileSync(path.join(ROOT, 'src/lib/credits.ts'), 'utf8');
        expect(credits).toMatch(/Langfuse[\s\S]{0,400}MIT/);
        expect(credits).toMatch(/elkjs[\s\S]{0,400}EPL-2\.0/);
    });
});

describe('run-map-3 — the map stays readable on a 15" laptop (owner GO 2026-11-25)', () => {
    const PANES = [{ width: 852, height: 340 }, { width: 1308, height: 340 }]; // the map pane at 1440×900 and 1896×943
    const chain = (n: number, dir: 'DOWN' | 'RIGHT') => {
        const nodes = Array.from({ length: n }, (_, i) => ({ id: `n${i}`, width: 160, height: 34, x: dir === 'RIGHT' ? i * 212 : 0, y: dir === 'DOWN' ? i * 86 : 0 }));
        const last = nodes[n - 1];
        return { nodes, width: last.x + last.width, height: last.y + last.height };
    };
    it('the fit never goes below the readable scale (labels ≥ 12 px); a long map starts at the "You" box', () => {
        for (const size of PANES) for (const n of [1, 3, 6, 12, 40]) for (const dir of ['DOWN', 'RIGHT'] as const) {
            const fit = fitTransform(chain(n, dir), size, dir)!;
            expect(fit.k, `${n} ${dir} ${size.width}`).toBeGreaterThanOrEqual(READABLE_SCALE);
            if (fit.overflow) { // the first box is on screen
                expect(Math.min(fit.x, fit.y)).toBeGreaterThanOrEqual(0);
                expect(fit.x + 160 * fit.k).toBeLessThanOrEqual(size.width);
                expect(fit.y + 34 * fit.k).toBeLessThanOrEqual(size.height);
            }
        }
        expect(READABLE_SCALE * 12).toBeGreaterThanOrEqual(12); // box labels are text-xs (12 px) at scale 1
        // "Fit all" (the toolbar) may go smaller — the owner's choice
        expect(fitTransform(chain(40, 'DOWN'), PANES[0], 'DOWN', true)!.k).toBeLessThan(READABLE_SCALE);
    });
    it('run-map-5: every map lays out left→right (owner: "build it left to right") — a 3-step and a 12-step turn alike, one row', () => {
        expect(MAP_DIRECTION).toBe('RIGHT'); // one constant: no per-turn choice by step count
        for (const n of [3, 12]) {
            const fit = fitTransform(chain(n, MAP_DIRECTION), PANES[0], MAP_DIRECTION)!;
            expect(fit.k, `${n}`).toBeGreaterThanOrEqual(READABLE_SCALE);
            if (n === 12) { expect(fit.overflow).toBe(true); expect(fit.x).toBeLessThanOrEqual(24); } // opens on Start, at the left
        }
        const layoutSrc = readFileSync(path.join(process.cwd(), 'src/vendor/langfuse/trace-graph-view/layout/elkLayout.ts'), 'utf8');
        expect(layoutSrc).toMatch(/const WRAP_RIGHT_CHAINS = false;/); // no wrapped rows jumping back left
    });
    it('a brain box with no recorded ms says "time not recorded", never 0 ms', () => {
        const brain = (details: unknown) => ({ id: 'b', parentId: null, type: 'brain' as const, name: 'The brain thinks', start: '', end: '', level: 'ok' as const, message: null, details, code: null });
        expect(NO_TIME).toBe('time not recorded');
        expect(brainTimeMissing(brain({ ms: null }))).toBe(true);
        expect(brainTimeMissing(brain({}))).toBe(true);
        expect(brainTimeMissing(brain({ ms: 2400 }))).toBe(false);
        expect(brainTimeMissing({ ...brain({}), type: 'tool' })).toBe(false);
        const old = buildTurnSteps([ev(1, 'director-message', { text: 'hi' }, '2026-11-01T10:00:00.000Z'), ev(2, 'ad-reply', { text: 'ok' }, '2026-11-01T10:00:03.000Z')], []);
        expect(brainTimeMissing(old.find((s) => s.type === 'brain')!)).toBe(true);
    });
});

describe('run-map-4 — the Run map wears X-Ray\'s look (owner 2026-11-25: "look at our X-Ray version… even the colors")', () => {
    const ROOT = process.cwd();
    const read = (f: string) => readFileSync(path.join(ROOT, f), 'utf8');
    const renderer = read('src/vendor/langfuse/trace-graph-view/components/ElkGraphRenderer.tsx');
    const css = read('src/app/observability/observability.css');

    it('the wheel ZOOMS (Langfuse\'s d3-zoom default, no wheel filter / own wheel handler); drag pans; the hint says so', () => {
        expect(renderer).not.toMatch(/addEventListener\(\s*["']wheel["']/);
        expect(renderer).not.toMatch(/event\.type === "wheel"/);
        expect(renderer).toContain('Drag to move · wheel zooms · ⤢ fit all');
        expect(renderer).not.toMatch(/Ctrl \+ scroll zooms/);
    });

    it('no white frame: the tab panel (focusable) never draws a focus ring around the whole Run map', () => {
        expect(css).toMatch(/\.obs-scroll \[role="tabpanel"\]:focus-visible \{ outline: none; box-shadow: none; \}/);
        const block = css.slice(css.indexOf('.obs-runmap {'));
        expect(block).not.toMatch(/\.obs-runmap \{[^}]*outline/);
    });

    it('boxes + bars use X-Ray\'s STATUS_COLORS — ONE shared file both import, never a copy', () => {
        expect(XRAY_MAP_COLORS).toBe(STATUS_COLORS);
        expect(glowFor('e1', 'TOOL', 'DEFAULT')).toBe(STATUS_COLORS.green.color);
        expect(glowFor('e1', 'GUARDRAIL', 'WARNING')).toBe(STATUS_COLORS.yellow.color);
        expect(glowFor('e1', 'TOOL', 'ERROR')).toBe('var(--st-err)'); // the app's danger red
        expect(glowFor('__start__', 'SPAN', 'DEFAULT')).toBe(STATUS_COLORS.gray.color);
        expect(glowFor('e1', 'AGENT', 'DEFAULT')).toBe(STATUS_COLORS.blue.color);
        expect(LEVEL_GLOW).toEqual({ ok: STATUS_COLORS.green.color, question: STATUS_COLORS.gray.color, warning: STATUS_COLORS.yellow.color, error: 'var(--st-err)' });
        for (const f of ['src/vendor/langfuse/trace-graph-view/components/GraphNode.tsx', 'src/app/observability/RunMapView.tsx', 'src/components/xray/XRayMap.tsx']) {
            const src = read(f);
            for (const { color } of Object.values(STATUS_COLORS)) expect(src, f).not.toContain(color);
        }
        expect(read('src/vendor/langfuse/trace-graph-view/components/GraphNode.tsx')).toMatch(/xray\.module\.css[\s\S]*xray-colors/);
    });

    it('edges are X-Ray\'s curved beams (its getBezierPath), not orthogonal polylines', () => {
        expect(renderer).toMatch(/getBezierPath\(/);
        expect(renderer).not.toMatch(/`\$\{i === 0 \? "M" : "L"\}/);
    });

    it('each box has its quiet fact line; the header tiles count steps · time · cost · checks', () => {
        const steps = buildTurnSteps(FIXTURE, CALLS);
        const by = (id: string) => boxFacts(steps.find((s) => s.id === id)!);
        expect(by('e1')).toEqual({ title: 'You', fact: 'Make shot 1A move' });
        expect(by('e2').fact).toBe('3.0 s · $0.0020');
        expect(by('e2:pages')).toEqual({ title: 'Pages', fact: 'Muybridge timeline, Sound' });
        expect(by('e4')).toEqual({ title: 'Honesty check · caught', fact: RULE_WORDS['no-work-claim'] });
        expect(by('e6').fact).toBe('Shot 1A is locked.');
        expect(turnStats(steps)).toMatchObject({ steps: steps.length, cost: 0.002, passed: 1, caught: 1 });
    });
});
