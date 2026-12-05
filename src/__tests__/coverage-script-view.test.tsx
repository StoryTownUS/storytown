// @vitest-environment jsdom
/* LOCK (owner 2026-12-03): Coverage's "Script | Shot lines" switch. A read scene's left column swaps to the screenplay
   exactly as written, READ ONLY, in the same column; remembered per user; shots still light their words. */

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
// The right side is not under test (it runs the whole shot pipeline).
vi.mock('@/components/ShotListPanel', () => ({ default: () => null }));

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useEditorPrefsStore } from '@/stores/editor-prefs-store';
import { createProject, createScene, createShotRow, type TechLine } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { ResolvedSpan } from '@/lib/shot-script-link';
import { CoverageWorkspace } from '@/components/coverage/CoveragePage';
import { openSceneCoverage } from '@/components/coverage/coverage-actions';
import { useShotLinkStore } from '@/stores/shot-link-store';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton.' },
    { id: 'c1', type: 'character', text: 'CONDUCTOR' },
    { id: 'p1', type: 'parenthetical', text: '(softly)' },
    { id: 'd1', type: 'dialogue', text: 'Again.' },
    { id: 't1', type: 'transition', text: 'CUT TO:' },
];
const TECH: TechLine[] = [
    { id: 'tl-1', kind: 'action', text: 'The conductor raises the baton.', sourceLineIds: ['a1'], presence: {} },
    { id: 'tl-2', kind: 'dialogue', text: 'Again.', sourceLineIds: ['d1'], presence: {} },
];
const SPANS = new Map<string, ResolvedSpan[] | null>([['shot-a', [{ lineId: 'a1', start: 4, end: 13 }]]]);

let host: HTMLDivElement, root: Root;
const Page = ({ hovered }: { hovered: string | null }) => {
    const project = useProjectStore((s) => s.project);
    return <CoverageWorkspace initialSceneId="s" project={project} lines={LINES} isHydrated hoveredShotId={hovered} shotSpans={SPANS} />;
};
const show = (hovered: string | null = null) => act(async () => { root.render(<Page hovered={hovered} />); });
const $ = (q: string) => host.querySelector<HTMLElement>(q);
const left = () => $('[data-coverage-script]')!;
const toggle = () => $('[data-script-view-toggle]') as HTMLButtonElement;
const flip = () => act(async () => { toggle().click(); });
const lit = () => [...left().querySelectorAll('.spe-shot-words')].map((e) => e.textContent);

beforeEach(async () => {
    vi.stubGlobal('CSS', { escape: (s: string) => s });
    Element.prototype.scrollTo = (() => {}) as never;
    const p = createProject('Hall');
    const s = createScene('INT. HALL - NIGHT', 0);
    s.id = 's';
    s.techLines = TECH;
    p.scenes = [s];
    p.shotRows = [createShotRow('s', 0, 'The baton', { id: 'shot-a', shotFraming: 'WS', sourceLineIds: ['a1'], techLineIds: ['tl-1'], techLineId: 'tl-1', screenplaySyncStatus: 'needs_review' })];
    useProjectStore.setState({ project: p });
    useScreenplayStore.setState({ document: { version: 1, conceptId: 0, title: 'Hall', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never, isHydrated: true });
    openSceneCoverage('s');
    useEditorPrefsStore.setState({ coverageScriptView: false, showBreakdown: false });
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    await show();
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

describe('Coverage: Script | Shot lines', () => {
    it('flips both ways in the same column, sits right after Breakdown, and is remembered per user', async () => {
        expect(left().querySelector('[data-tech-script]')).toBeTruthy();
        expect(toggle().textContent).toBe('Shot lines');
        expect(toggle().title).toBe('Show the screenplay as written (read only)');
        expect(toggle().previousElementSibling?.textContent).toMatch(/^Breakdown/);
        await flip();
        expect(left().querySelector('[data-tech-script]')).toBeNull();
        expect(host.querySelectorAll('.spe-page')).toHaveLength(1);
        expect(toggle().textContent).toBe('Script');
        expect(toggle().title).toBe('Show the shot lines');
        expect(toggle().getAttribute('aria-pressed')).toBe('true');
        expect(JSON.parse(localStorage.getItem('storytown-editor-prefs')!).state.coverageScriptView).toBe(true);
        await flip();
        expect(left().querySelector('[data-tech-script]')).toBeTruthy();
    });

    it('no suggested/decided step (owner 2026-12-04): an old save\'s \'proposed\' line draws SOLID in Shot lines and in Script', async () => {
        const line = useProjectStore.getState().project!.coverage!.s.lines.find((l) => l.shotId === 'shot-a')!;
        await act(async () => { useProjectStore.getState().updateCoverageLine('s', line.id, { status: 'proposed' }); });
        await show();
        const tech = left().querySelector<HTMLElement>('[data-tech-shot="shot-a"]')!;
        expect(tech.querySelector('div')!.style.borderLeft).toMatch(/solid/);
        expect(tech.title).not.toMatch(/suggested|decided/);
        await flip();
        const bar = left().querySelector<HTMLElement>(`[data-coverage-line="${line.id}"] > div`)!;
        expect(bar.style.borderLeft).toMatch(/solid/);
        expect(host.innerHTML).not.toMatch(/dashed|decided|Approve all|suggested/);
    });

    it('the script as written: every line in its own look, no numbers or notes, nothing to edit with', async () => {
        expect(left().textContent).toContain('Check this shot');            // the shot lines do have notes
        await flip();
        const shown = [...left().querySelectorAll<HTMLElement>('[data-line-id]')];
        const words = (e: HTMLElement) => { const c = e.cloneNode(true) as HTMLElement; c.querySelectorAll('[data-coverage-line]').forEach((b) => b.remove()); return c.textContent; };
        expect(shown.map(words)).toEqual(LINES.map((l) => l.text));
        expect(shown.map((e) => e.className)).toEqual(LINES.map((l) => `spe-line spe-line--${l.type}`));
        expect(left().querySelector('.spe-tech-num, .spe-tech-who, [data-tech-unread], [data-tech-check]')).toBeNull();
        expect(left().querySelector('textarea, input, button, [contenteditable], [data-coverage-pen-lane], [data-coverage-line-start], [data-coverage-line-end], [data-coverage-pen-menu]')).toBeNull();
        // right-click: no Coverage menu opens
        await act(async () => { shown[1].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
        expect(document.querySelector('[role="menu"]')).toBeNull();
    });

    it('a hovered shot lights its words; clicking a line picks its shot and changes nothing', async () => {
        await flip();
        expect(lit()).toEqual([]);
        await show('shot-a');
        expect(lit()).toEqual(['conductor']);
        await show(null);
        const before = JSON.stringify(useProjectStore.getState().project);
        await act(async () => { left().querySelector<HTMLElement>('[data-line-id="a1"]')!.click(); });
        await act(async () => { left().dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })); });
        expect(lit()).toEqual(['conductor']);                               // stays lit = picked
        expect(JSON.stringify(useProjectStore.getState().project)).toBe(before);
    });

    it('switching keeps the place: the picked shot\'s line, else the line that was on top', async () => {
        let pos: Record<string, number> = { 'tl-1': -50, 'tl-2': 0, d1: 400, a1: 900 };
        const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
            const y = pos[(this as HTMLElement).dataset?.lineId ?? ''] ?? 0;
            return { top: y, bottom: y + 20, left: 0, right: 0, width: 0, height: 20, x: 0, y } as DOMRect;
        });
        const to = vi.spyOn(Element.prototype, 'scrollTo');
        try {
            await flip();                                                   // tl-2 was on top → its screenplay line d1
            expect(left().scrollTop).toBe(400);
            pos = { a1: 900, 'tl-1': 900 };
            await act(async () => { left().querySelector<HTMLElement>('[data-line-id="a1"]')!.click(); });
            await act(async () => { left().dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })); });
            to.mockClear();
            await flip();                                                   // shot-a picked → scrolled to its tech line
            expect(to).toHaveBeenCalledTimes(1);
        } finally { rect.mockRestore(); to.mockRestore(); }
    });

    it('Breakdown colours follow the Breakdown switch', async () => {
        const p = useProjectStore.getState().project!;
        const c = { id: 1, screenplayDoc: { breakdownMarks: [{ id: 'm', category: 'props', spans: [{ lineId: 'a1', start: 25, end: 30, quote: 'baton' }] }] } };
        await act(async () => { useProjectStore.setState({ project: { ...p, concepts: [c], selectedConceptId: 1 } as never }); });
        await flip();
        expect(left().querySelector('.spe-bd')).toBeNull();
        await act(async () => { useEditorPrefsStore.setState({ showBreakdown: true }); });
        expect(left().querySelector('.spe-bd--props')?.textContent).toBe('baton');
    });

    it('an unread scene already shows the script (its pen stays); the switch is off and says why, whatever was saved', async () => {
        for (const saved of [false, true]) {
            await act(async () => {
                useEditorPrefsStore.setState({ coverageScriptView: saved });
                useProjectStore.getState().updateScene('s', { techLines: undefined });
            });
            expect(left().querySelector('[data-tech-unread]')).toBeTruthy();
            expect(left().querySelector('[data-coverage-pen-lane]')).toBeTruthy();
            expect(toggle().textContent).toBe('Script');
            expect(toggle().disabled).toBe(true);
            expect(toggle().title).toContain('already shows the script');
        }
    });

    // owner 2026-12-04: the lined-script bars, read only — the SAME bars the editable page draws
    it('lined script: one bar per covered shot with its label, side by side, a master runs top to bottom, read only', async () => {
        const p = useProjectStore.getState().project!;
        const master = createShotRow('s', 1, 'The hall', { id: 'shot-m', shotFraming: 'WS', sourceLineIds: LINES.map((l) => l.id), techLineIds: ['tl-1', 'tl-2'], techLineId: 'tl-1', screenplaySyncStatus: 'needs_review' });
        await act(async () => { useProjectStore.setState({ project: { ...p, shotRows: [...p.shotRows, master], coverage: undefined } }); openSceneCoverage('s'); });
        await flip();
        const bars = [...left().querySelectorAll<HTMLElement>('[data-coverage-line]')];
        const byLine = new Map<string, HTMLElement[]>();
        for (const b of bars) byLine.set(b.dataset.coverageLine!, [...(byLine.get(b.dataset.coverageLine!) ?? []), b]);
        expect(byLine.size).toBe(2);                                        // one bar per covered shot
        const [masterId, shortId] = [...byLine.keys()].sort((x, y) => byLine.get(y)!.length - byLine.get(x)!.length);
        expect(byLine.get(masterId)!.map((b) => b.closest('[data-line-id]')!.getAttribute('data-line-id'))).toEqual(['a1', 'c1', 'p1', 'd1']);   // every line, no gap (heading / transition are not shot)
        expect(byLine.get(shortId)!.map((b) => b.closest('[data-line-id]')!.getAttribute('data-line-id'))).toEqual(['a1']);
        expect(byLine.get(masterId)![0].dataset.column).not.toBe(byLine.get(shortId)![0].dataset.column);
        expect(bars.filter((b) => b.querySelector('span')).map((b) => b.textContent).sort()).toEqual(['1A', '1B']);
        expect(left().querySelector('[data-coverage-pen-lane], [data-coverage-line-start], [data-coverage-line-end]')).toBeNull();
        // hover the short bar → its shot lights (shared store) and its words light; click → picks it, nothing changes
        const before = JSON.stringify(useProjectStore.getState().project);
        const short = byLine.get(shortId)![0];
        await act(async () => { short.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); });
        expect(useShotLinkStore.getState().hoveredShotId).toBe('shot-a');
        await act(async () => { short.click(); });
        expect(left().querySelector('[data-coverage-pen-menu]')).toBeNull();
        expect(JSON.stringify(useProjectStore.getState().project)).toBe(before);
        await act(async () => { left().dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })); });
        // readable (owner 2026-12-04): 3px solid in the shot's colour; a shot hovered on the right → 4px
        const width = (id: string) => left().querySelector<HTMLElement>(`[data-coverage-line="${id}"] > div`)!.style.borderLeft;
        expect(width(masterId)).toMatch(/^3px solid/);                    // not hovered, not picked
        await show('shot-m');
        expect(width(masterId)).toMatch(/^4px solid/);
    });

    // owner 2026-12-04: shots made from the script read (no margin line yet) get bars too; loose shots none
    it('lined script: shots with no margin line get a bar from their own script lines; shots with no script lines get none', async () => {
        const p = useProjectStore.getState().project!;
        const read = createShotRow('s', 1, 'Again', { id: 'shot-r', shotFraming: 'CU', sourceLineIds: ['c1', 'd1'], techLineIds: ['tl-2'], techLineId: 'tl-2' });
        const loose = createShotRow('s', 2, 'A camera', { id: 'shot-l', shotFraming: 'MS', sourceLineIds: ['loose:s'] });
        const bare = createShotRow('s', 3, 'Nothing', { id: 'shot-n', shotFraming: 'MS', sourceLineIds: [] });
        await act(async () => { useProjectStore.setState({ project: { ...p, shotRows: [...p.shotRows, read, loose, bare] } }); });
        expect(useProjectStore.getState().project!.coverage!.s.lines.some((l) => l.shotId === 'shot-r')).toBe(false);   // no margin line saved
        await flip();
        const barsOf = (shot: string) => [...left().querySelectorAll<HTMLElement>(`[data-coverage-bar-shot="${shot}"]`)];
        expect(barsOf('shot-r').map((b) => b.closest('[data-line-id]')!.getAttribute('data-line-id'))).toEqual(['d1']);   // edges snapped as a saved line's (Rule −1: the cue c1 is not shot)
        expect(barsOf('shot-r')[0].textContent).toBe('1B');
        expect(barsOf('shot-r')[0].querySelector('div')!.style.borderLeft).toMatch(/^3px solid/);
        expect(barsOf('shot-l')).toHaveLength(0);
        expect(barsOf('shot-n')).toHaveLength(0);
        expect(left().querySelector('[data-coverage-line-start], [data-coverage-line-end]')).toBeNull();
        // drawing the bar saved nothing; hover lights the shot; a click on its line picks it (its own line, made as a shot-list click does)
        const before = JSON.stringify(useProjectStore.getState().project);
        await act(async () => { barsOf('shot-r')[0].dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); });
        expect(useShotLinkStore.getState().hoveredShotId).toBe('shot-r');
        expect(JSON.stringify(useProjectStore.getState().project)).toBe(before);
        await act(async () => { left().querySelector<HTMLElement>('[data-line-id="d1"]')!.click(); });   // its words pick it, like its bar
        expect(useProjectStore.getState().project!.coverage!.s.lines.find((l) => l.shotId === 'shot-r')).toBeTruthy();
        expect(barsOf('shot-r').map((b) => b.dataset.coverageLine)).toEqual(['cline-shot-r']);   // same place, now its real line                           // same bar, now its real line
    });

    it('one screenplay renderer on the Coverage page', () => {
        const src = readFileSync('src/components/coverage/CoveragePage.tsx', 'utf8');
        expect(src.match(/spe-line--\$\{line\.type\}/g)).toHaveLength(1);
    });
});
