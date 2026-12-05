// @vitest-environment jsdom
/* Shot plan Step 7: the orange line's buttons, clicked (the actions themselves: shot-agrees-words.test.ts). */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import ShotAgreementLine from '@/components/coverage/ShotAgreementLine';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { emptySceneCoverage, setCameraMoveOp, type SceneCoverage } from '@/lib/coverage';
import type { Project } from '@/lib/schema';
import { HALL } from './coverage-fixture';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ''; });

const IDS = ['maya', 'sal', 'deke'];
const open = (aim: { x: number; y: number }, move = false) => {
    const base = {
        ...emptySceneCoverage('sc'), floorPlan: { ...HALL, actors: [] },
        actorPositions: { sal: { id: 'sal', name: 'Sal', x: 1, y: 1, facingDeg: 90 }, deke: { id: 'deke', name: 'Deke', x: 1.6, y: 1, facingDeg: 90 }, maya: { id: 'maya', name: 'Maya', x: 8, y: 1, facingDeg: 90 } },
        setups: [{ id: 'cam', label: '', x: move ? 5 : 1, y: move ? 14 : 4, aim, subjectIds: [], lineIds: ['s1'], order: 1 }],
        lines: [{ id: 'L', sceneId: 'sc', setupId: 'cam', status: 'approved', shotId: 'r', start: { lineId: 's1', sentenceIndex: 0 }, end: { lineId: 's1', sentenceIndex: 0 } }],
    } as unknown as SceneCoverage;
    const text = 'MAYA stares at SAL and DEKE.';
    const tl = { id: 't', kind: 'action', text, sourceLineIds: ['s1'], presence: Object.fromEntries(IDS.map((id) => [id, 'present'])) };
    useProjectStore.setState({ project: {
        id: 'p', scenes: [{ id: 'sc', heading: 'INT. DINER - DAY', order: 0, characterIds: IDS, techLines: [tl] }],
        coverage: { sc: move ? setCameraMoveOp(base, 'L', { end: { x: 1, y: 4, aim: { x: 1, y: 1 } }, path: 'straight' }) : base },
        shotRows: [{ id: 'r', sceneId: 'sc', order: 0, action: text, techLineIds: ['t'], techLineId: 't', sourceLineIds: ['s1'] }],
        bibleEntities: IDS.map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1), type: 'character' })),
    } as unknown as Project });
    useScreenplayStore.setState({ document: { id: 'd', title: 'M', lines: [{ id: 'h', type: 'scene-heading', text: 'INT. DINER - DAY' }, { id: 's1', type: 'action', text }] } as never });
    const box = document.body.appendChild(document.createElement('div'));
    root = createRoot(box);
    act(() => root!.render(<ShotAgreementLine shotId="r" />));
    return box;
};
const labels = (box: HTMLElement) => [...box.querySelectorAll('button')].map((b) => b.textContent);
const orange = (box: HTMLElement) => box.querySelector('[data-shot-agreement]');
/** Click a button by its words, then wait until this is true. */
const click = async (box: HTMLElement, label: string, then: () => void) => {
    const b = [...box.querySelectorAll('button')].find((x) => x.textContent === label);
    expect(b, label).toBeTruthy();
    await act(async () => { b!.click(); await import('@/components/coverage/shot-row-actions'); });
    await vi.waitFor(async () => { await act(async () => {}); then(); });
};

it('people missing: Reframe, Split and On purpose; Reframe clears the line', async () => {
    const box = open({ x: 1, y: 1 });
    expect(labels(box)).toEqual(['Reframe to hold everyone', 'Split into a new shot', 'On purpose']);
    await click(box, 'Reframe to hold everyone', () => expect(orange(box)).toBeNull());
});
it('nobody seen: an "Aim at" per person, no Split', async () => {
    const box = open({ x: 1, y: 9 });
    expect(labels(box)).toEqual(['Reframe to hold everyone', 'Aim at Maya', 'Aim at Sal', 'Aim at Deke', 'On purpose']);
    await click(box, 'Aim at Sal', () => expect(labels(box)).not.toContain('Aim at Sal'));
    expect(box.textContent).toMatch(/the camera sees .*Sal/);
});
it('a moving shot that ends on other people: Split at the move', async () => {
    const box = open({ x: 5, y: 1 }, true);
    expect(labels(box)).toEqual(['Split at the move']);
    await click(box, 'Split at the move', () => expect(useProjectStore.getState().project!.shotRows).toHaveLength(2));
    expect(box.textContent).toBe('');
});
it('On purpose: a small note with an Undo instead of the orange line', async () => {
    const box = open({ x: 1, y: 1 });
    await click(box, 'On purpose', () => expect(box.querySelector('[data-shot-on-purpose]')).not.toBeNull());
    expect(orange(box)).toBeNull();
    await click(box, 'Undo', () => expect(orange(box)).not.toBeNull());
});

it('Step 9: lengths that differ are said on the line, with numbers; "On purpose" quiets it', async () => {
    const box = open({ x: 1, y: 1 });
    act(() => useProjectStore.getState().updateShotRow('r', { durationSeconds: 4, previsTakes: [{ n: 1, lengthS: 6, width: 1280, height: 704, blockingKey: 'k' }] as never }));
    const line = () => box.querySelector('[data-shot-finding="lengths"]');
    expect(line()?.textContent).toContain('previs 6 s, shot 4 s');
    const b = [...line()!.querySelectorAll('button')].find((x) => x.textContent === 'On purpose')!;
    await act(async () => { b.click(); await import('@/components/coverage/shot-row-actions'); });
    await vi.waitFor(() => expect(line()).toBeNull());
    expect(box.querySelector('[data-shot-on-purpose="lengths"]')).toBeTruthy();
});
