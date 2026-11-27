// @vitest-environment jsdom
/* t_a47c5f86 — the Story tab's BEATS + TREATMENT are the SAME editors on the SAME story-store actions.
   Mounted for real (SSR would read zustand's initial state, not the seeded doc). The store actions are
   swapped for spies that also run the real action, so "same action" is proven, not assumed. */
import React from 'react';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';

import { useProjectStore } from '@/stores/project-store';
import { useStoryStore, type StoryDocument } from '@/stores/story-store';
import BeatSheetEditor from '@/components/screenplay/BeatSheetEditor';
import TreatmentEditor from '@/components/screenplay/TreatmentEditor';
import { StoryPanelSection } from '@/components/screenplay/NavigatorPanel';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SEEDED: StoryDocument = {
    conceptId: 0,
    title: 'Klotho',
    beats: [
        { id: 'b1', text: 'Mara finds the thread.', linkedTreatmentIds: ['t1'], actLabel: 'Act 1' } as never,
        { id: 'b2', text: 'She pulls it and the town unravels.', linkedTreatmentIds: [] } as never,
    ],
    treatment: [
        { id: 't1', text: 'At dawn Mara walks the empty mill and sees a red thread.', linkedBeatIds: ['b1'] } as never,
    ],
    lastModifiedAt: 1,
};

type Calls = Record<string, unknown[][]>;
let calls: Calls;
let root: Root | null = null;

const ACTIONS = ['addBeat', 'addTreatmentSection', 'convertTreatmentToScene', 'deleteTreatmentSection', 'expandBeatsToTreatment', 'deleteBeat'] as const;
const REAL = Object.fromEntries(ACTIONS.map((n) => [n, useStoryStore.getState()[n]])) as Record<string, (...a: unknown[]) => unknown>;
function spyOn(name: typeof ACTIONS[number]) {
    const real = REAL[name];
    calls[name] = [];
    useStoryStore.setState({ [name]: (...a: unknown[]) => { calls[name].push(a); return real(...a); } } as never);
}

beforeEach(() => {
    useProjectStore.getState().newProject('blank');
    const pid = useProjectStore.getState().project!.id;
    useStoryStore.setState({ document: { ...structuredClone(SEEDED), projectId: pid }, isHydrated: true });
    calls = {};
    for (const n of ACTIONS) spyOn(n);
});
afterEach(() => { act(() => { root?.unmount(); }); root = null; document.body.innerHTML = ''; });

const mount = (el: React.ReactElement) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => { root!.render(el); });
    return host;
};
const click = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
const openMenu = (trigger: HTMLElement) => act(() => {
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
});
const menuItem = (label: string) => {
    const it = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((x) => x.textContent?.trim() === label);
    if (!it) throw new Error(`no menu item "${label}" in: ${[...document.querySelectorAll('[role="menuitem"]')].map((x) => x.textContent).join(' | ')}`);
    return it;
};
const selectItem = (el: HTMLElement) => act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
});

const panel = () => (
    <div>
        <StoryPanelSection label="Beats"><BeatSheetEditor conceptId={0} compact /></StoryPanelSection>
        <StoryPanelSection label="Treatment"><TreatmentEditor conceptId={0} compact /></StoryPanelSection>
    </div>
);

describe('Story tab BEATS + TREATMENT — same editors, same store actions', () => {
    it('shows the seeded beats and treatment, and the linked beat', () => {
        const host = mount(panel());
        const txt = [...host.querySelectorAll('textarea')].map((t) => t.value);
        expect(txt).toContain('Mara finds the thread.');
        expect(txt).toContain('She pulls it and the town unravels.');
        expect(txt).toContain('At dawn Mara walks the empty mill and sees a red thread.');
        expect(host.querySelector('.ws-beats-header')).toBeNull();
        expect(host.querySelector('.ws-treatment-header')).toBeNull();
        expect(host.querySelectorAll('[title="Beat actions"]').length).toBe(2);
        expect(host.querySelectorAll('[title="Section actions"]').length).toBe(1);
    });
    it('+ Add beat → useStoryStore.addBeat', () => {
        const host = mount(panel());
        click([...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === '+ Add beat')!);
        expect(calls.addBeat.length).toBe(1);
        expect(useStoryStore.getState().document!.beats.length).toBe(3);
    });
    it('+ Add section → useStoryStore.addTreatmentSection', () => {
        const host = mount(panel());
        click([...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === '+ Add section')!);
        expect(calls.addTreatmentSection.length).toBe(1);
        expect(useStoryStore.getState().document!.treatment.length).toBe(2);
    });
    it('section ⋯ → Convert to Scene → useStoryStore.convertTreatmentToScene(section id)', () => {
        const host = mount(panel());
        openMenu(host.querySelector<HTMLElement>('[title="Section actions"]')!);
        expect(document.querySelector('.st-ctx')).not.toBeNull();     // house menu look
        selectItem(menuItem('Convert to Scene'));
        expect(calls.convertTreatmentToScene).toEqual([['t1', 'INT. [LOCATION] - DAY']]);   // no known place → the writer fills it (H-RUN-16)
        expect(useStoryStore.getState().document!.treatment[0].linkedSceneHeading).toBe('INT. [LOCATION] - DAY');
    });
    it('section ⋯ → Add section / Delete; beat ⋯ → Expand to treatment', () => {
        const host = mount(panel());
        openMenu(host.querySelector<HTMLElement>('[title="Section actions"]')!);
        selectItem(menuItem('Add section'));
        expect(calls.addTreatmentSection.length).toBe(1);
        openMenu(host.querySelector<HTMLElement>('[title="Section actions"]')!);
        selectItem(menuItem('Delete'));
        expect(calls.deleteTreatmentSection).toEqual([['t1']]);
        openMenu(host.querySelectorAll<HTMLElement>('[title="Beat actions"]')[1]);
        selectItem(menuItem('Expand to treatment'));
        expect(calls.expandBeatsToTreatment).toEqual([[['b2']]]);
    });
    it('each section collapses (▾)', () => {
        const host = mount(panel());
        const toggles = host.querySelectorAll<HTMLButtonElement>('.spe-story-section > button');
        expect([...toggles].map((t) => t.textContent)).toEqual(['▾BEATS', '▾TREATMENT']);
        click(toggles[0]);
        expect(toggles[0].getAttribute('aria-expanded')).toBe('false');
        expect(host.querySelector('.ws-beats')).toBeNull();
        expect(host.querySelector('.ws-treatment')).not.toBeNull();
    });
});
