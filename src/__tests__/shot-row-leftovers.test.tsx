// @vitest-environment jsdom
/* LOCK (owner 2026-12-04): shot-row leftovers.
   1. A shot with no script lines ("Add a camera": sourceLineIds = ['loose:…']) is never nagged: in a scene WITH a screenplay its
      row gets an optional "Attach to lines" (drawn in the margin like a line → the shot's line takes both ends, ONE Ctrl+Z);
      never "script changed" / "no lines" / "check this shot". No screenplay = nothing extra.
   4. The AD flips Coverage's "Script | Shot lines" with the SAME store setter the bottom-bar button calls, read back.
   5. Only the director marks "On purpose": the AD's call is a Mark · Not now card in EVERY approval mode; only the press marks it. */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.hoisted(() => {
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
        get length() { return m.size; },
    });
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({ saveProject: async () => {}, loadProject: async () => null, deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [] }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));
// The right side: only the marks Coverage hands each row are under test here (the row itself: shot-row-shotlist.test.tsx).
const seen = vi.hoisted(() => ({ marks: {} as Record<string, import('@/components/ShotListPanel').ShotRowMark> }));
vi.mock('@/components/ShotListPanel', () => ({ default: (p: { rowMarks?: typeof seen.marks }) => { seen.marks = p.rowMarks ?? {}; return null; } }));

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useEditorPrefsStore } from '@/stores/editor-prefs-store';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { createProject, createScene, createShotRow } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { CoverageWorkspace } from '@/components/coverage/CoveragePage';
import { attachShotToLines, isLooseShot, openSceneCoverage, readSceneCoverage } from '@/components/coverage/coverage-actions';
import { undoCoverage } from '@/lib/undo/coverage-undo';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { showInBlocking, markCoverageRuleOnPurpose } from '@/lib/assistant-director/ad-coverage-tools';
import { PLAN_READ_BACKS } from '@/lib/assistant-director/ad-read-backs-plan';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton.' },
    { id: 'c1', type: 'character', text: 'CONDUCTOR' },
    { id: 'd1', type: 'dialogue', text: 'Again.' },
    { id: 'a2', type: 'action', text: 'The orchestra plays.' },
];

let host: HTMLDivElement, root: Root;
const row = (id: string) => useProjectStore.getState().project!.shotRows.find((r) => r.id === id)!;
const lineOf = (shotId: string) => readSceneCoverage('s')!.lines.find((l) => l.shotId === shotId)!;

function setUp(loose = false) {
    const p = createProject('Hall');
    const s = createScene('INT. HALL - NIGHT', 0);
    s.id = 's';
    if (loose) { s.loose = true; s.heading = 'The hall'; }
    p.scenes = [s];
    p.shotRows = [
        createShotRow('s', 0, 'The baton', { id: 'shot-a', shotFraming: 'WS', sourceLineIds: [loose ? 'loose:s' : 'a1'] }),
        createShotRow('s', 1, 'Camera 1', { id: 'cam-1', shotFraming: 'MS', source: 'user', sourceLineIds: ['loose:s'], screenplaySyncStatus: 'needs_review' }),
    ];
    useProjectStore.setState({ project: p });
    useScreenplayStore.setState({ document: { version: 1, conceptId: 0, title: 'Hall', lines: loose ? [] : LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never, isHydrated: true });
    openSceneCoverage('s');
}
const show = () => act(async () => {
    root.render(<CoverageWorkspace initialSceneId="s" project={useProjectStore.getState().project} lines={useScreenplayStore.getState().document!.lines} isHydrated hoveredShotId={null} shotSpans={new Map()} />);
});

beforeEach(() => {
    vi.stubGlobal('CSS', { escape: (s: string) => s });
    Element.prototype.scrollTo = (() => {}) as never;
    useEditorPrefsStore.setState({ coverageScriptView: false, showBreakdown: false });
    seen.marks = {};
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

describe('1. a shot with no script lines', () => {
    it('scene WITH a screenplay: the optional Attach link, never "script changed" / "no lines" / "check this shot"', async () => {
        setUp();
        expect(isLooseShot(row('cam-1'))).toBe(true);
        await show();
        const m = seen.marks['cam-1'];
        expect(typeof m.attach).toBe('function');
        expect(m.noLines).toBeUndefined();
        expect(m.note ?? '').not.toMatch(/script changed|not on the script|check this shot/);
        expect(seen.marks['shot-a'].attach).toBeUndefined();   // a shot on the script has no link
    });
    it('scene with NO screenplay (loose): nothing extra', async () => {
        setUp(true);
        await show();
        for (const m of Object.values(seen.marks)) {
            expect(m.attach).toBeUndefined();
            expect(m.noLines).toBeUndefined();
            expect(m.note ?? '').not.toMatch(/script changed|not on the script|check this shot/);
        }
    });
    it('Attach to lines: drawn in the margin like a line → the shot\'s line takes both ends; ONE Ctrl+Z puts it back', async () => {
        setUp();
        await show();
        const order = LINES.map((l) => l.id);
        const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
            const i = order.indexOf((this as HTMLElement).dataset?.lineId ?? '');
            return { top: i * 20, bottom: i * 20 + 20, left: 0, right: 100, width: 100, height: 20, x: 0, y: i * 20 } as DOMRect;
        });
        const lane = host.querySelector('[data-coverage-pen-lane]')!;
        const ptr = (type: string, y: number) => lane.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientY: y }));
        await act(async () => { seen.marks['cam-1'].attach!(); });
        await act(async () => { ptr('pointerdown', 25); });   // a1
        await act(async () => { ptr('pointermove', 65); });   // d1
        await act(async () => { ptr('pointerup', 65); });
        spy.mockRestore();
        expect(host.querySelector('[data-coverage-size-menu], .cov-size-menu')).toBeNull();
        expect([lineOf('cam-1').start.lineId, lineOf('cam-1').end.lineId]).toEqual(['a1', 'd1']);
        expect(row('cam-1').sourceLineIds).toEqual(['a1', 'c1', 'd1']);
        expect(isLooseShot(row('cam-1'))).toBe(false);
        expect(undoCoverage().ok).toBe(true);
        expect(row('cam-1').sourceLineIds).toEqual(['loose:s']);
        expect(lineOf('cam-1').start.lineId).toBe('loose:s');
    });
    it('attachShotToLines (the button\'s action) = one step; the AD\'s resizeCoverageLine with otherLineId does the same', async () => {
        setUp();
        attachShotToLines('s', 'cam-1', 'a2', 'a1');   // either order
        expect(row('cam-1').sourceLineIds).toEqual(['a1', 'c1', 'd1', 'a2']);
        undoCoverage();
        expect(row('cam-1').sourceLineIds).toEqual(['loose:s']);
        const r = await executeADTool({ tool: 'resizeCoverageLine', args: { scene: 's', line: lineOf('cam-1').id, toLineId: 'd1', otherLineId: 'a1' } });
        expect(r.status).toBe('done');
        expect(row('cam-1').sourceLineIds).toEqual(['a1', 'c1', 'd1']);
    });
});

describe('4. the AD flips Script | Shot lines', () => {
    it('the same store setter; says which view; read back', async () => {
        const on = await showInBlocking.run({ layer: 'Script', show: true });
        expect(on).toMatchObject({ ok: true, data: { scriptView: true } });
        expect(on.message).toMatch(/shows the Script/);
        expect(useEditorPrefsStore.getState().coverageScriptView).toBe(true);
        expect((await PLAN_READ_BACKS.showInBlocking!({ layer: 'Script', show: true }, on, {} as never))!.ok).toBe(true);
        const off = await showInBlocking.run({ layer: 'shot lines', show: true });
        expect(off.message).toMatch(/shows the Shot lines/);
        expect(useEditorPrefsStore.getState().coverageScriptView).toBe(false);
        expect((await PLAN_READ_BACKS.showInBlocking!({ layer: 'Script', show: true }, on, {} as never))!.ok).toBe(false);   // store says otherwise
    });
});

describe('5. only the director marks "On purpose"', () => {
    const call = { tool: 'markCoverageRuleOnPurpose', args: { scene: 's', rule: 'shot size', setups: '1A', reason: 'Intentional framing choice' } };
    it.each(['smart', 'manual', 'off'] as const)('approval %s: a Mark · Not now card, nothing marked until pressed', async (mode) => {
        setUp();
        const pid = useProjectStore.getState().project!.id;
        useADSettingsStore.setState({ approvalByProject: { [pid]: mode } } as never);
        const before = JSON.stringify(useProjectStore.getState().project);
        const out = await executeADTool(call);
        expect(out.status).toBe('needs-approval');
        expect((out as { prompt: string }).prompt).toMatch(/Mark 1A's warning as on purpose\? Intentional framing choice$/);
        expect(JSON.stringify(useProjectStore.getState().project)).toBe(before);
    });
    it('run without the director\'s press marks nothing', async () => {
        setUp();
        const r = await markCoverageRuleOnPurpose.run(call.args);
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/Only the director/);
        expect(row('shot-a').agreementOnPurpose ?? []).toEqual([]);
    });
});
