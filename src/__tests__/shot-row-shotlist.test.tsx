// @vitest-environment jsdom
/* Owner 2026-12-03: a shot row reads like a professional shot list: one line of what we see, one camera line
   (Size · Angle · Movement · Lens), one people line, at most one warning line. Display only: nothing stored changes. */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ShotListPanel, { type ShotRowMark } from '@/components/ShotListPanel';
import ShotAgreementLine from '@/components/coverage/ShotAgreementLine';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { emptySceneCoverage, setCameraMoveOp, type SceneCoverage } from '@/lib/coverage';
import { cameraLine } from '@/lib/coverage/camera-card';
import { withLineLinks } from '@/lib/coverage/shot-truth';
import { isCoverageTitle } from '@/lib/coverage/reconnect';
import { peopleLineSource, rowName, rowWords, shotPeopleLine, type ShotCast } from '@/lib/shot-bible-context';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Project, ShotRow } from '@/lib/schema';
import { HALL } from './coverage-fixture';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ''; });

const HEAD = 'INT. DINER - DAY';
const person = (id: string, x: number) => [id, { id, name: id, x, y: 1, facingDeg: 90 }];
interface Shot { people: string[]; text: string; at?: Record<string, number>; row?: Partial<ShotRow>; mark?: Partial<ShotRowMark>; move?: boolean; type?: string }
function row({ people, text, at = {}, row: patch = {}, mark, move, type = 'action' }: Shot) {
    const ids = people.map((n) => n.toLowerCase());
    const lines = [{ id: 'h', type: 'scene-heading', text: HEAD }, { id: 's1', type, text }];
    const base = {
        ...emptySceneCoverage('sc'), floorPlan: { ...HALL, actors: [] },
        actorPositions: Object.fromEntries(ids.map((id, i) => person(id, at[id] ?? 1 + i * 0.5))),
        setups: [{ id: 'cam', label: '', x: move ? 5 : 1, y: move ? 14 : 4, aim: { x: 1, y: 1 }, subjectIds: [], lineIds: ['s1'], order: 1 }],
        lines: [{ id: 'L', sceneId: 'sc', setupId: 'cam', status: 'approved', shotId: 'r', start: { lineId: 's1', sentenceIndex: 0 }, end: { lineId: 's1', sentenceIndex: 0 } }],
    } as unknown as SceneCoverage;
    const project = {
        id: 'p', scenes: [{ id: 'sc', heading: HEAD, order: 0, characterIds: ids, techLines: [{ id: 't', kind: 'action', text, sourceLineIds: ['s1'], presence: Object.fromEntries(ids.map((id) => [id, 'present'])) }] }],
        coverage: { sc: move ? setCameraMoveOp(base, 'L', { end: { x: 1, y: 4, aim: { x: 1, y: 1 } }, path: 'straight', term: 'dolly-left' }) : base },
        shotRows: [{ id: 'r', sceneId: 'sc', order: 0, action: text, techLineIds: ['t'], techLineId: 't', sourceLineIds: ['s1'], source: 'user', ...patch }],
        bibleEntities: people.map((name) => ({ id: name.toLowerCase(), name, type: 'character' })),
    } as unknown as Project;
    useProjectStore.setState({ project });
    useScreenplayStore.setState({ document: { id: 'd', title: 'M', lines } as never });
    const box = document.body.appendChild(document.createElement('div'));
    root = createRoot(box);
    act(() => root!.render(<ShotListPanel sceneGraph={[]} screenplayLines={lines as never} isOpen onToggle={() => {}} embedded isActive={false}
        rowMarks={mark ? { r: { color: '#fff', label: '1A', ...mark } } : undefined} />));
    return { box, project, before: JSON.stringify(project) };
}
const all = (box: HTMLElement, name: string) => [...box.querySelectorAll(`[data-shot-${name}]`)].map((e) => e.textContent);

const MAYA: Shot = {
    people: ['Sal', 'Maya', 'DEKE', 'WALT', 'JUNE'], text: 'SAL works the grill behind the counter.', at: { walt: -30, june: 30 },
    row: { action: 'Wide on Maya and Sal and DEKE and WALT and JUNE', shotFraming: 'EWS', focalLength: '18mm' },
    mark: { why: 'Extreme Wide: shows the room and everyone in it.', note: 'check this shot' },
};

/** The words name WALT, the camera does not see him: the orange line. */
const WARNS: Shot = { ...MAYA, text: 'SAL stares at WALT.' };

describe('the row', () => {
    it.each([['Coverage', MAYA.mark], ['every other list', undefined]])('Maya 1A, %s: one description, one camera line, one people line', (_n, mark) => {
        const { box, before } = row({ ...MAYA, mark });
        expect(all(box, 'desc')).toEqual(['Sal works the grill behind the counter.']);
        expect(all(box, 'camera')).toEqual(['Extreme Wide · Eye level · Static · 18mm']);
        expect(all(box, 'people')).toEqual(['In frame: Sal, Maya, Deke']);
        for (const gone of ['why', 'on', 'in-frame', 'in-shot', 'off-frame']) expect(box.querySelector(`[data-shot-${gone}]`)).toBeNull();
        expect(box.querySelector('[data-shot-row]')!.textContent).not.toMatch(/\b(SAL|MAYA|DEKE|WALT|JUNE)\b/);
        expect(JSON.stringify(useProjectStore.getState().project)).toBe(before);   // display only
    });
    it('the size words are the hover; "check this shot" is a tag on the description line', () => {
        const { box } = row(MAYA);
        expect(box.querySelector('[data-shot-camera]')!.getAttribute('title')).toContain('Extreme Wide: shows the room and everyone in it.');
        expect(box.querySelector('[data-shot-row]')!.textContent).not.toContain('shows the room');
        expect(box.querySelector('.shot-tl-desc [data-shot-note]')!.textContent).toBe('check this shot');
    });
    it('Leo 1B: words, not names; the crew\'s move word', () => {
        const { box } = row({ people: ['LEO', 'WITCH'], text: 'The WITCH leans over LEO.', move: true,
            row: { action: 'Close-Up on LEO and WITCH', shotFraming: 'CU', movement: 'dolly', focalLength: '50mm' } });
        expect(all(box, 'desc')).toEqual(['The Witch leans over Leo.']);
        expect(all(box, 'camera')).toEqual(['Close-Up · Eye level · Dolly left · 50mm']);
        expect(all(box, 'people')).toHaveLength(1);
        expect(box.querySelector('[data-shot-row]')!.textContent).not.toMatch(/LEO|WITCH/);
    });
    it('a hand-written description wins and keeps its ✎; an old auto title has none', () => {
        const hand = row({ ...MAYA, mark: undefined, row: { action: 'Sal flips the last burger.' } }).box;
        expect(all(hand, 'desc')).toEqual(['Sal flips the last burger.']);
        expect(hand.querySelector('.shot-tl-desc')!.textContent).toBe('✎Sal flips the last burger.');   // on the description line
        act(() => root!.unmount());
        expect(row({ ...MAYA, mark: undefined }).box.textContent).not.toContain('✎');
    });
    it('double-click on an old auto title edits the words, and leaving it alone saves nothing', () => {
        const { box, before } = row(MAYA);
        act(() => { box.querySelector('.shot-tl-right')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
        const t = box.querySelector('textarea')!;
        expect(t.value).toBe(MAYA.text);
        act(() => { t.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
        expect(JSON.stringify(useProjectStore.getState().project)).toBe(before);
    });
    it('one warning line; "+N more" opens the rest, the jump too', () => {
        const { box } = row({ ...WARNS, mark: { jumpNote: 'DEKE jumps from 1B' } });
        expect(all(box, 'agreement')).toHaveLength(1);
        expect(all(box, 'agreement')[0]).not.toMatch(/WALT|SAL/);
        expect(all(box, 'jump')).toEqual([]);
        const btn = box.querySelector('[data-shot-more]') as HTMLButtonElement;
        expect(btn.textContent).toMatch(/^\+\d+ more$/);
        act(() => btn.click());
        expect(all(box, 'jump')).toEqual(['Deke jumps from 1B']);
        expect(box.querySelector('[data-shot-more]')!.textContent).toBe('Less');
        expect([...box.querySelectorAll('[data-shot-agreement] button')].map((b) => b.textContent)).toContain('On purpose');
    });
    it('a jump alone is never silent', () => {
        useProjectStore.setState({ project: { id: 'p', scenes: [], shotRows: [{ id: 'r', sceneId: 'x' }], bibleEntities: [] } as never });
        const box = document.body.appendChild(document.createElement('div'));
        root = createRoot(box);
        act(() => root!.render(<ShotAgreementLine shotId="r" oneLine jump="Sal jumps from 1B" />));
        expect(box.textContent).toBe('Sal jumps from 1B');
    });
    it('"On purpose" is one line with its Undo', async () => {
        const { box } = row(WARNS);
        const b = [...box.querySelectorAll('[data-shot-agreement] button')].find((x) => x.textContent === 'On purpose') as HTMLButtonElement;
        await act(async () => { b.click(); await import('@/components/coverage/shot-row-actions'); });
        await vi.waitFor(() => expect(all(box, 'on-purpose')).toHaveLength(1));
        expect(all(box, 'on-purpose')).toHaveLength(1);
        expect(box.querySelector('[data-shot-on-purpose]')!.textContent).toContain('Undo');
    });
});

describe('owner 2026-12-04 leftovers', () => {
    it('a shot with no script lines + a screenplay: its words (else a dim "Not on the script") and the optional Attach link', () => {
        const attach = vi.fn();
        const { box } = row({ ...MAYA, row: { ...MAYA.row, action: '' }, mark: { attach } });
        expect(all(box, 'desc')).toEqual(['Not on the script']);
        const link = box.querySelector('[data-shot-attach]') as HTMLButtonElement;
        expect(link.textContent).toBe('Attach to lines');
        act(() => link.click());
        expect(attach).toHaveBeenCalledTimes(1);
        act(() => root!.unmount());
        const own = row({ ...MAYA, row: { ...MAYA.row, action: 'Camera 1' }, mark: { attach } }).box;
        expect(all(own, 'desc')).toEqual(['Camera 1']);
        expect(own.querySelector('[data-shot-attach]')).toBeTruthy();
    });
    it('no Attach given (no screenplay, or on the script) = nothing extra', () => {
        const { box } = row({ ...MAYA, row: { ...MAYA.row, action: '' }, mark: {} });
        expect(box.querySelector('[data-shot-attach]')).toBeNull();
        expect(box.textContent).not.toContain('Not on the script');
    });
    it('the people line is "In frame:", its source the hover', () => {
        const { box } = row(MAYA);
        expect(all(box, 'people')[0]).toMatch(/^In frame: /);
        expect(box.querySelector('[data-shot-people]')!.getAttribute('title')).toBeTruthy();
    });
    it('"check this shot" wraps under the words on a narrow panel (never cut with …)', () => {
        const css = readFileSync(path.resolve(__dirname, '../components/ShotListPanel.css'), 'utf8');
        const rule = (sel: string) => css.split('\n').find((l) => l.startsWith(`${sel} {`)) ?? '';
        expect(rule('.shot-tl-desc')).toMatch(/flex-wrap: wrap/);
        expect(rule('.shot-tl-note.shot-tl-tag')).not.toMatch(/ellipsis|nowrap|max-width/);
    });
});

describe('the parts', () => {
    const E = ['SAL', 'Walt', 'Leo', 'WITCH', 'Cat'].map((name) => ({ id: name.toLowerCase(), name, type: 'character' })) as never;
    const cast = (p: Partial<ShotCast>) => ({ byCamera: true, onLines: true, all: [], inFrame: ['sal', 'walt', 'leo', 'cat'], firstFrame: ['sal', 'walt', 'leo'], inShot: ['sal', 'walt', 'leo', 'witch', 'cat'],
        edge: ['walt'], comesIn: ['witch'], goesOut: ['leo'], offFrame: [], ...p }) as ShotCast;
    it('people: each once, with edge / leaves / comes in / added; off frame only when the words name them', () => {
        expect(shotPeopleLine(cast({}), E, '')).toBe('In frame: Sal, Walt (edge), Leo (leaves), Witch (comes in), Cat (added)');
        const gone = cast({ inShot: ['sal'], firstFrame: ['sal'], inFrame: ['sal'], comesIn: [], goesOut: [], offFrame: ['witch', 'leo'] });
        expect(shotPeopleLine(gone, E, 'The witch waits.')).toBe('In frame: Sal · Not in frame: Witch');
        expect(shotPeopleLine(gone, E, 'He waits.')).toBe('In frame: Sal');
        // owner 2026-12-04: "In frame:" everywhere; where the names come from is the hover
        expect(shotPeopleLine(cast({ byCamera: false, inFrame: [], inShot: [], firstFrame: [] }), E, '')).toBe('In frame: nobody');
        expect([peopleLineSource({ byCamera: true }), peopleLineSource({ byCamera: false })]).toEqual(['Who the camera sees', 'From the script — no camera placed yet']);
    });
    it('names', () => {
        expect(['DEKE', 'Maya', "O'BRIEN", 'MR. J.R. COLE', 'McCoy', 'THE WITCH'].map(rowName)).toEqual(['Deke', 'Maya', "O'Brien", 'Mr. J.R. Cole', 'McCoy', 'The Witch']);
        expect(rowWords("@SAL's BIG grill, SALT.", E)).toBe("@Sal's BIG grill, SALT.");
    });
    it('camera: nothing picked is not made up', () => {
        expect(cameraLine({ shotFraming: 'WS', cameraAngle: 'low', movement: 'push-in', focalLength: '35mm' })).toBe('Wide · Low · Push in · 35mm');
        expect(cameraLine({})).toBe('No size yet · Eye level · Static');
    });
    it('only Coverage\'s own title is an auto title', () => {
        const is = (action: string, source: ShotRow['source'] = 'user') => isCoverageTitle({ action, source }, E);
        expect([is('Wide on SAL and Walt'), is('Wide'), is('Wide on Old Name', 'auto')]).toEqual([true, true, true]);
        expect([is('Wide on the counter'), is('Wide on SAL as he cooks'), is('SAL cooks'), is('')]).toEqual([false, false, false, false]);
    });
    it('a row made from its line follows the script; a hand-written one never moves', () => {
        const cov = { ...emptySceneCoverage('sc'), lines: [{ id: 'L', sceneId: 'sc', setupId: 'c', status: 'approved', shotId: 'r', start: { lineId: 's1', sentenceIndex: 0 }, end: { lineId: 's1', sentenceIndex: 0 } }] } as unknown as SceneCoverage;
        const lines = [{ id: 's1', type: 'action', text: 'Sal sleeps.' }] as never;
        const of = (action: string) => withLineLinks(cov, [{ id: 'r', sceneId: 'sc', order: 0, action, sourceLineIds: ['s1'], scriptSpans: [{ lineId: 's1', start: 0, end: 10, quote: 'Sal cooks.' }] } as never], lines).shotRows[0].action;
        expect([of('Sal cooks.'), of('My own words.')]).toEqual(['Sal sleeps.', 'My own words.']);
    });
    it('a new Coverage shot saves its line\'s words; off the script it falls back to the size word', () => {
        const add = (lineId: string) => {
            useProjectStore.setState({ project: { id: 'p', scenes: [{ id: 'sc', heading: HEAD, order: 0, characterIds: [] }], shotRows: [], bibleEntities: [], selectedConceptId: 'c',
                concepts: [{ id: 'c', screenplayDoc: { lines: [{ id: 's1', type: 'action', text: 'Sal cooks.' }] } }],
                coverage: { sc: { ...emptySceneCoverage('sc'), setups: [{ id: 'cam', label: '', x: 1, y: 1, aim: { x: 2, y: 2 }, subjectIds: [], lineIds: [lineId], order: 1 }] } } } as never });
            useProjectStore.getState().addCoverageLine('sc', { id: 'L', sceneId: 'sc', setupId: 'cam', status: 'proposed', size: 'WS', start: { lineId, sentenceIndex: 0 }, end: { lineId, sentenceIndex: 0 } } as never);
            return useProjectStore.getState().project!.shotRows.map((r) => r.action);
        };
        expect([add('s1'), add('gone')]).toEqual([['Sal cooks.'], ['Wide']]);
    });
});
